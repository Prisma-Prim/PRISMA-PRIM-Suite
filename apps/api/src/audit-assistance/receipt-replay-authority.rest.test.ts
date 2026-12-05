import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CERTIFICATION_AUDITOR } from '../certification/certification.test-support.js';
import {
  CERTIFICATION_OWNER,
  code,
  fictionalPdf,
  json,
  openCoverageWorld,
  rows,
  text,
  type CoverageWorld,
} from './audit-agent-coverage.test-support.js';

/**
 * A stored receipt is returned only to a member who could still make the
 * request (agent audit assistance PRD §§5, 9): replaying a draft submission
 * or an apply after the family's native authority was revoked gets the
 * refusal a fresh request gets, and once the authority is granted again the
 * same key replays the same receipt without writing anything new.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000003701';
const OWNER = CERTIFICATION_OWNER;
const AUDITOR = CERTIFICATION_AUDITOR;
const REPORT_LINE = 'Stage 1 report issued on 2026-10-03.';
const AUDITOR_ASSIGNMENT = '/company-certification-auditor-assignments';

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: receipt replay under live family authority',
  { timeout: 120_000 },
  () => {
    let world: CoverageWorld;
    let caseId = '';
    let selectionId = '';
    const submitKey = `submit-${randomUUID()}`;
    const applyKey = `apply-${randomUUID()}`;
    let submitBody: Record<string, unknown> = {};
    let draftId = '';
    let submitted: Record<string, unknown> = {};
    let applied: Record<string, unknown> = {};

    function submitDraft(body: Record<string, unknown>, key: string) {
      return world.agent(`/selections/${selectionId}/drafts`, {
        subject: AUDITOR,
        method: 'POST',
        body,
        key,
      });
    }

    function applyDraft(key: string) {
      return world.human(`/drafts/${draftId}/apply`, {
        subject: AUDITOR,
        method: 'POST',
        body: { expectedRevision: 2 },
        key,
      });
    }

    /** What the agent channel and apply have written for the Case. */
    async function written() {
      const result = await world.fixture.databasePool.query<{
        drafts: number;
        reports: number;
        revision: number;
      }>(
        `SELECT
           (SELECT count(*)::int FROM audit_form_drafts WHERE case_id = $1) AS drafts,
           (SELECT count(*)::int FROM certification_step_versions
              WHERE case_id = $1 AND step = 'stage_1_report') AS reports,
           (SELECT revision FROM certification_cases WHERE id = $1) AS revision`,
        [caseId],
      );
      return result.rows[0];
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_replay_authority',
        workspaceId: WORKSPACE_ID,
      });
      for (const path of [
        '/company-document-registrar-assignments',
        '/company-document-content-reader-assignments',
        '/company-received-audit-source-access-assignments',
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
      // The first record is native; the draft then proposes a later date.
      await world.native(AUDITOR, caseId, '/stages/stage-1/report', {
        reportDate: '2026-10-02',
        documentReviewCompleted: true,
        conclusion: 'ready',
        conclusionNote: 'Ready for Stage 2 (fictional).',
        reportAttachmentId: reportAttachment,
        participantListAttachmentId: null,
        certificationBodyApproval: null,
      });
      selectionId = await world.select(caseId, { subject: AUDITOR });
      const model = await world.formModel(selectionId, 'stage-1-report', {
        subject: AUDITOR,
      });
      submitBody = {
        family: 'stage-1-report',
        modelVersion: model.modelVersion,
        caseRevision: model.caseRevision,
        readingSnapshotHash: model.readingSnapshotHash,
        fields: [
          {
            key: 'reportDate',
            status: 'proposed',
            value: '2026-10-03',
            citations: [
              { pieceId: reportPiece, locator: 'page:1', quote: REPORT_LINE },
            ],
          },
        ],
      };
      submitted = await json(await submitDraft(submitBody, submitKey), 201);
      draftId = text(submitted.draftId);
      await json(
        await world.human(`/drafts/${draftId}/reviews`, {
          subject: AUDITOR,
          method: 'POST',
          body: {
            expectedRevision: 1,
            fieldKey: 'reportDate',
            decision: 'accept',
            scope: 'case_exception',
          },
        }),
        201,
      );
      applied = await json(await applyDraft(applyKey), 201);
    }, 240_000);

    afterAll(async () => {
      await world?.close();
    });

    it('refuses both replays after the family grant is revoked, as fresh requests are refused', async () => {
      const before = await written();
      const revoked = await world.fixture.call(
        OWNER,
        `${AUDITOR_ASSIGNMENT}/${world.fixture.membership(AUDITOR)}/${world.fixture.companyId}`,
        { method: 'DELETE', company: null },
      );
      expect(revoked.status).toBe(200);

      // A fresh draft and a fresh apply are refused...
      expect(
        await code(
          await submitDraft(
            {
              ...submitBody,
              caseRevision: await world.caseRevision(caseId),
            },
            `fresh-${randomUUID()}`,
          ),
          409,
        ),
      ).toBe('not_draftable');
      expect((await applyDraft(`fresh-${randomUUID()}`)).status).toBe(404);
      // ...and so are the replays of the stored receipts.
      const replays = {
        submit: await submitDraft(submitBody, submitKey),
        apply: await applyDraft(applyKey),
      };
      expect({
        submit: replays.submit.status,
        apply: replays.apply.status,
      }).toEqual({ submit: 409, apply: 404 });
      expect(
        await code(replays.submit, 409),
        'the refusal a fresh draft gets',
      ).toBe('not_draftable');
      expect(await written()).toEqual(before);
    });

    it('replays the same receipts once the family grant is restored', async () => {
      const before = await written();
      await world.fixture.grant(AUDITOR, AUDITOR_ASSIGNMENT);
      expect(await json(await submitDraft(submitBody, submitKey), 201)).toEqual(
        submitted,
      );
      expect(await json(await applyDraft(applyKey), 201)).toEqual(applied);
      expect(await written()).toEqual(before);
    });
  },
);
