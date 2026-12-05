import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CERTIFICATION_AUDITOR,
  CERTIFICATION_READER,
} from '../certification/certification.test-support.js';
import {
  CERTIFICATION_OWNER,
  fictionalPdf,
  json,
  openCoverageWorld,
  rows,
  text,
  type CoverageWorld,
} from './audit-agent-coverage.test-support.js';

/**
 * The agent's draft list (`get_draft_reviews`) shows a member only the drafts
 * of the families whose native authority it holds, exactly as the human
 * channel does (agent audit assistance PRD §5): a hidden family's drafts and
 * reviews are absent, indistinguishable from a Case without them.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000002301';
const OWNER = CERTIFICATION_OWNER;
const AUDITOR = CERTIFICATION_AUDITOR;
const READER = CERTIFICATION_READER;

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: draft list under family authority',
  { timeout: 120_000 },
  () => {
    let world: CoverageWorld;
    let caseId = '';
    let ownerSelection = '';
    let auditorSelection = '';
    let readerSelection = '';
    let applicationDraft = '';
    let reportDraft = '';

    /** The draft ids the agent channel lists to one member, in order. */
    async function agentDrafts(selectionId: string, subject: string) {
      return rows(
        (
          await json(
            await world.agent(`/selections/${selectionId}/drafts`, {
              subject,
            }),
            200,
          )
        ).drafts,
      );
    }

    /** The draft ids the human channel lists to one member. */
    async function humanDraftIds(subject: string) {
      return rows(
        (
          await json(
            await world.human(`/cases/${caseId}/drafts`, { subject }),
            200,
          )
        ).drafts,
      ).map((draft) => text(draft.draftId));
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_draft_list',
        workspaceId: WORKSPACE_ID,
      });
      // Both members read the dossier; neither gains a family authority here.
      for (const subject of [AUDITOR, READER])
        for (const path of [
          '/company-document-registrar-assignments',
          '/company-document-content-reader-assignments',
          '/company-received-audit-source-access-assignments',
        ])
          await world.fixture.grant(subject, path);
      caseId = await world.fixture.approvedTeamCase();
      const planAttachment = await world.attachPdf({
        caseId,
        role: 'plan',
        title: 'Fictional Stage audit plan',
        bytes: await fictionalPdf([
          ['FICTIONAL STAGE AUDIT PLAN - no official value'],
        ]),
      });
      await world.attachPdf({
        caseId,
        role: 'report',
        title: 'Fictional audit report',
        bytes: await fictionalPdf([
          [
            'FICTIONAL AUDIT REPORT - no official value',
            'Stage 1 report issued on 2026-10-03.',
          ],
        ]),
      });
      ownerSelection = await world.select(caseId);
      await world.readAll(ownerSelection);
      const reportPiece = text(
        rows((await world.pieces(ownerSelection)).pieces).find(
          (entry) => entry.documentTitle === 'Fictional audit report',
        )?.pieceId,
      );
      auditorSelection = await world.select(caseId, { subject: AUDITOR });
      readerSelection = await world.select(caseId, { subject: READER });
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
      // The programme manager drafts the application; only the team leader,
      // who holds `certification.audit.record`, drafts the Stage 1 report.
      applicationDraft = (
        await world.drafted(
          await world.submit({
            selectionId: ownerSelection,
            family: 'certification-application',
            fields: [{ key: 'declaredLegalName', status: 'to_complete' }],
          }),
        )
      ).draftId;
      reportDraft = (
        await world.drafted(
          await world.submit({
            selectionId: auditorSelection,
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
                    quote: 'Stage 1 report issued on 2026-10-03.',
                  },
                ],
              },
            ],
          }),
        )
      ).draftId;
      await json(
        await world.human(`/drafts/${reportDraft}/reviews`, {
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
    }, 240_000);

    afterAll(async () => {
      await world?.close();
    });

    it('lists to the programme manager only the application draft', async () => {
      const drafts = await agentDrafts(ownerSelection, OWNER);
      expect(drafts.map((draft) => draft.draftId)).toEqual([applicationDraft]);
      expect(drafts[0]).toMatchObject({ family: 'certification-application' });
      expect(await humanDraftIds(OWNER)).toEqual([applicationDraft]);
    });

    it('lists to the team leader only the Stage 1 report draft, with its review', async () => {
      const drafts = await agentDrafts(auditorSelection, AUDITOR);
      expect(drafts.map((draft) => draft.draftId)).toEqual([reportDraft]);
      expect(rows(drafts[0]?.fields)).toEqual([
        {
          key: 'reportDate',
          status: 'proposed',
          proposedValue: '2026-10-03',
          outcome: 'accepted',
          codes: [],
          review: {
            decision: 'accept',
            replacementValue: null,
            reasonCode: null,
            scope: 'case_exception',
          },
        },
      ]);
      expect(await humanDraftIds(AUDITOR)).toEqual([reportDraft]);
    });

    it('answers a reader without any family authority as a Case without drafts', async () => {
      expect(
        await json(
          await world.agent(`/selections/${readerSelection}/drafts`, {
            subject: READER,
          }),
          200,
        ),
      ).toEqual({ drafts: [] });
      expect(await humanDraftIds(READER)).toEqual([]);
    });
  },
);
