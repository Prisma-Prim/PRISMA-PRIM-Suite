import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CERTIFICATION_AUDITOR } from '../certification/certification.test-support.js';
import {
  CERTIFICATION_OWNER,
  fictionalPdf,
  json,
  openCoverageWorld,
  record,
  rows,
  text,
  type CoverageWorld,
} from './audit-agent-coverage.test-support.js';

/**
 * A stored human-channel receipt is returned only to a member who could still
 * make the request (agent audit assistance PRD §5): replaying a review, a rule
 * proposal or a rule decision after the family's native authority was revoked
 * gets the refusal a fresh request gets, and once the authority is granted
 * again the same key replays the same receipt without writing anything new.
 * The member keeps another family's authority throughout, so the refusals
 * come from the revoked family alone. Fictional data only.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000004101';
const OWNER = CERTIFICATION_OWNER;
const AUDITOR = CERTIFICATION_AUDITOR;
const REPORT_LINE = 'Stage 1 report issued on 2026-10-03.';
const AUDITOR_ASSIGNMENT = '/company-certification-auditor-assignments';

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: human receipt replay under live family authority',
  { timeout: 120_000 },
  () => {
    let world: CoverageWorld;
    let caseId = '';
    let draftId = '';
    const keys = {
      review: `review-${randomUUID()}`,
      propose: `propose-${randomUUID()}`,
      decide: `decide-${randomUUID()}`,
    };
    const reviewBody = {
      expectedRevision: 1,
      fieldKey: 'reportDate',
      decision: 'correct',
      replacementValue: '2026-10-04',
      reasonCode: 'wrong_source',
      scope: 'case_exception',
    };
    let proposeBody: Record<string, unknown> = {};
    let decideBody: Record<string, unknown> = {};
    const receipts: Record<string, Record<string, unknown>> = {};

    function review(body: Record<string, unknown>, key: string) {
      return world.human(`/drafts/${draftId}/reviews`, {
        subject: AUDITOR,
        method: 'POST',
        body,
        key,
      });
    }

    function propose(key: string) {
      return world.human('/improvement/rules', {
        subject: AUDITOR,
        method: 'POST',
        body: proposeBody,
        key,
      });
    }

    function decide(body: Record<string, unknown>, key: string) {
      return world.human('/improvement/rules/decisions', {
        subject: AUDITOR,
        method: 'POST',
        body,
        key,
      });
    }

    /** What the human channel has written in the Company. */
    async function written() {
      const result = await world.fixture.databasePool.query<{
        events: number;
        reviews: number;
        rules: number;
        decisions: number;
        revision: number;
      }>(
        `SELECT
           (SELECT count(*)::int FROM audit_assistance_events) AS events,
           (SELECT count(*)::int FROM audit_draft_field_reviews) AS reviews,
           (SELECT count(*)::int FROM audit_improvement_rules) AS rules,
           (SELECT count(*)::int FROM audit_improvement_rule_decisions) AS decisions,
           (SELECT revision FROM audit_form_drafts WHERE id = $1) AS revision`,
        [draftId],
      );
      return result.rows[0];
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_human_replay',
        workspaceId: WORKSPACE_ID,
      });
      for (const path of [
        '/company-document-registrar-assignments',
        '/company-document-content-reader-assignments',
        '/company-received-audit-source-access-assignments',
        // Another family's authority, kept when the report authority goes.
        '/company-certification-programme-manager-assignments',
      ])
        await world.fixture.grant(AUDITOR, path);
      caseId = await world.fixture.approvedTeamCase();
      const planAttachment = await world.attachPdf({
        caseId,
        role: 'plan',
        title: 'Fictional Stage audit plan',
        bytes: await fictionalPdf([
          ['FICTIONAL STAGE AUDIT PLAN - no official value'],
        ]),
      });
      const reportAttachment = await world.attachPdf({
        caseId,
        role: 'report',
        title: 'Fictional audit report',
        bytes: await fictionalPdf([
          ['FICTIONAL AUDIT REPORT - no official value', REPORT_LINE],
        ]),
      });
      const ownerSelection = await world.select(caseId);
      await world.readAll(ownerSelection);
      const reportPiece = text(
        rows((await world.pieces(ownerSelection)).pieces).find(
          (entry) => entry.documentTitle === 'Fictional audit report',
        )?.pieceId,
      );
      await world.native(OWNER, caseId, '/stages/stage-1/plan', {
        startDate: '2026-10-01',
        endDate: '2026-10-02',
        onSiteDays: '1',
        remoteDays: '0',
        objectives: 'Evaluate the documented system (fictional).',
        scope: 'Production of pasteurised milk and yoghurt',
        planAttachmentId: planAttachment,
        sentToClientOn: '2026-09-24',
        deviationNote: null,
      });
      await world.native(AUDITOR, caseId, '/stages/stage-1/report', {
        reportDate: '2026-10-02',
        documentReviewCompleted: true,
        conclusion: 'ready',
        conclusionNote: 'Ready for Stage 2 (fictional).',
        reportAttachmentId: reportAttachment,
        participantListAttachmentId: null,
        certificationBodyApproval: null,
      });
      const selectionId = await world.select(caseId, { subject: AUDITOR });
      draftId = (
        await world.drafted(
          await world.submit({
            selectionId,
            subject: AUDITOR,
            family: 'stage-1-report',
            fields: [
              {
                key: 'reportDate',
                status: 'proposed',
                value: '2026-10-03',
                citations: [
                  {
                    pieceId: reportPiece,
                    locator: 'page:1',
                    quote: REPORT_LINE,
                  },
                ],
              },
            ],
          }),
        )
      ).draftId;
      receipts.review = await json(await review(reviewBody, keys.review), 201);
      proposeBody = {
        kind: 'agent_guidance',
        family: 'stage-1-report',
        fieldKey: 'reportDate',
        parameters: { preferPieceCategories: ['case:report'] },
        instruction:
          'Fictional guidance: take the report date from the report.',
        sourceReviewIds: [text(receipts.review.reviewId)],
      };
      receipts.propose = await json(await propose(keys.propose), 201);
      decideBody = {
        decision: 'confirm',
        ruleIds: [text(receipts.propose.ruleId)],
      };
      receipts.decide = await json(await decide(decideBody, keys.decide), 201);
    }, 240_000);

    afterAll(async () => {
      await world?.close();
    });

    it('refuses every replay after the family grant is revoked, as fresh requests are refused', async () => {
      const revoked = await world.fixture.call(
        OWNER,
        `${AUDITOR_ASSIGNMENT}/${world.fixture.membership(AUDITOR)}/${world.fixture.companyId}`,
        { method: 'DELETE', company: null },
      );
      expect(revoked.status).toBe(200);
      const before = await written();

      const status = async (response: Response) => {
        await response.body?.cancel();
        return response.status;
      };
      // Fresh requests are refused...
      const fresh = {
        review: await status(
          await review(
            { ...reviewBody, expectedRevision: before?.revision },
            `fresh-${randomUUID()}`,
          ),
        ),
        propose: await status(await propose(`fresh-${randomUUID()}`)),
        decide: await status(
          await decide(
            { ...decideBody, decision: 'disable' },
            `fresh-${randomUUID()}`,
          ),
        ),
      };
      expect(fresh).toEqual({ review: 404, propose: 403, decide: 404 });
      // ...and so are the replays of the stored receipts, with the same answer.
      const replays = {
        review: await status(await review(reviewBody, keys.review)),
        propose: await status(await propose(keys.propose)),
        decide: await status(await decide(decideBody, keys.decide)),
      };
      expect(replays).toEqual(fresh);
      expect(await written()).toEqual(before);
    });

    it('replays the same receipts once the family grant is restored', async () => {
      const before = await written();
      await world.fixture.grant(AUDITOR, AUDITOR_ASSIGNMENT);
      expect(await json(await review(reviewBody, keys.review), 201)).toEqual(
        receipts.review,
      );
      expect(await json(await propose(keys.propose), 201)).toEqual(
        receipts.propose,
      );
      expect(await json(await decide(decideBody, keys.decide), 201)).toEqual(
        receipts.decide,
      );
      expect(record(await written())).toEqual(record(before));
    });
  },
);
