import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CERTIFICATION_AUDITOR } from '../certification/certification.test-support.js';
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
 * A citation whose quote or locator is blank points at nothing, yet every
 * passage holds a space, so `passage.includes(quote)` would accept it. The
 * agent channel refuses such a draft as invalid input before storing it, so
 * the Case's register of agent proposals keeps loading for every reviewer.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000002601';
const AUDITOR = CERTIFICATION_AUDITOR;

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: blank citations',
  { timeout: 120_000 },
  () => {
    let world: CoverageWorld;
    let caseId = '';
    let selectionId = '';
    let reportPiece = '';

    /** A Stage 1 report draft whose second citation carries the override. */
    function submitted(citation: { locator?: string; quote?: string }) {
      const grounded = {
        pieceId: reportPiece,
        locator: 'page:1',
        quote: 'Stage 1 report issued on 2026-10-03.',
      };
      return world.submit({
        selectionId,
        subject: AUDITOR,
        family: 'stage-1-report',
        fields: [
          {
            key: 'reportDate',
            status: 'proposed',
            value: '2026-10-03',
            citations: [grounded, { ...grounded, ...citation }],
          },
        ],
      });
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_blank_citation',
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
      const ownerSelection = await world.select(caseId);
      await world.readAll(ownerSelection);
      reportPiece = text(
        rows((await world.pieces(ownerSelection)).pieces).find(
          (entry) => entry.documentTitle === 'Fictional audit report',
        )?.pieceId,
      );
      // A recorded Stage 1 plan makes the Stage 1 report draftable.
      await world.native(CERTIFICATION_OWNER, caseId, '/stages/stage-1/plan', {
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
      selectionId = await world.select(caseId, { subject: AUDITOR });
    }, 240_000);

    afterAll(async () => {
      await world?.close();
    });

    it.each([
      ['quote', { quote: ' ' }],
      ['quote', { quote: '\t' }],
      ['quote', { quote: '\n' }],
      ['locator', { locator: ' ' }],
    ])(
      'refuses a blank %s as invalid input and stores nothing',
      async (member, citation) => {
        expect(await json(await submitted(citation), 400)).toEqual({
          code: 'invalid_draft',
          message: `Blank citation ${member} at fields[0].citations[1].${member}.`,
        });
        for (const subject of [CERTIFICATION_OWNER, AUDITOR])
          expect(
            await json(
              await world.human(`/cases/${caseId}/drafts`, { subject }),
              200,
            ),
          ).toMatchObject({ drafts: [] });
      },
    );
  },
);
