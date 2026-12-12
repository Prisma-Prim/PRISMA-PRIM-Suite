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
 * Applying reviewed values that already equal the native record writes
 * nothing (agent audit assistance PRD §9): for a Stage report, it must not
 * clear the certification body approval nor advance the Case.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000003301';
const OWNER = CERTIFICATION_OWNER;
const AUDITOR = CERTIFICATION_AUDITOR;
const REPORT_LINE = 'Stage 1 report issued on 2026-10-02.';
const APPROVAL = {
  actedBy: 'Fictional Certification Director',
  actedByFunction: 'Certification director',
  actedOn: '2026-10-05',
  formAttachmentId: null,
};

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: apply of an unchanged Stage report',
  { timeout: 120_000 },
  () => {
    let world: CoverageWorld;
    let caseId = '';
    let auditorSelection = '';
    let reportPiece = '';

    async function count(query: string) {
      const result = await world.fixture.databasePool.query<{ total: number }>(
        query,
        [caseId],
      );
      return result.rows[0]?.total ?? 0;
    }

    async function written() {
      return {
        caseRevision: await count(
          'SELECT revision AS total FROM certification_cases WHERE id = $1',
        ),
        reportVersions: await count(
          `SELECT count(*)::int AS total FROM certification_step_versions
            WHERE case_id = $1 AND step = 'stage_1_report'`,
        ),
        events: await count(
          'SELECT count(*)::int AS total FROM certification_events WHERE case_id = $1',
        ),
      };
    }

    async function reportStep() {
      const model = await world.formModel(auditorSelection, 'stage-1-report', {
        subject: AUDITOR,
      });
      return {
        state: record(model.nativeStep).state,
        approval: record(model.nativeValues).certificationBodyApproval,
      };
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_unchanged_report',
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
      reportPiece = text(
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
        certificationBodyApproval: APPROVAL,
      });
      auditorSelection = await world.select(caseId, { subject: AUDITOR });
    }, 240_000);

    afterAll(async () => {
      await world?.close();
    });

    it('answers nothing_to_apply and keeps the approval', async () => {
      const { draftId } = await world.drafted(
        await world.submit({
          selectionId: auditorSelection,
          subject: AUDITOR,
          family: 'stage-1-report',
          fields: [
            {
              key: 'reportDate',
              status: 'proposed',
              value: '2026-10-02',
              citations: [
                { pieceId: reportPiece, locator: 'page:1', quote: REPORT_LINE },
              ],
            },
          ],
        }),
      );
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
      const before = await written();
      const step = await reportStep();
      expect(step.state).toBe('validated');

      expect(
        await json(
          await world.human(`/drafts/${draftId}/apply`, {
            subject: AUDITOR,
            method: 'POST',
            body: { expectedRevision: 2 },
          }),
          409,
        ),
      ).toMatchObject({ code: 'nothing_to_apply' });
      expect(await written()).toEqual(before);
      expect(await reportStep()).toEqual(step);
    });
  },
);
