import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  fictionalPdf,
  json,
  openCoverageWorld,
  rows,
  text,
  type CoverageWorld,
} from './audit-agent-coverage.test-support.js';

/**
 * PostgreSQL stores neither NUL nor a lone UTF-16 surrogate. The draft
 * parser refuses them as invalid input (400) instead of letting the insert
 * fail with a 500 after validation.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000003001';
const PASSAGE = 'Total headcount: 130 employees';

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: unstorable draft text',
  { timeout: 120_000 },
  () => {
    let world: CoverageWorld;
    let caseId = '';
    let selectionId = '';
    let piece = '';

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_unstorable',
        workspaceId: WORKSPACE_ID,
      });
      caseId = await world.fixture.approvedTeamCase();
      await world.attachPdf({
        caseId,
        role: 'plan',
        title: 'Fictional questionnaire',
        bytes: await fictionalPdf([
          ['FICTIONAL QUESTIONNAIRE - no official value', PASSAGE],
        ]),
      });
      selectionId = await world.select(caseId);
      await world.readAll(selectionId);
      piece = text(
        rows((await world.pieces(selectionId)).pieces).find(
          (entry) => entry.documentTitle === 'Fictional questionnaire',
        )?.pieceId,
      );
    }, 240_000);

    afterAll(async () => {
      await world?.close();
    });

    it.each([
      ['a NUL in the quote', { quote: '130\u0000' }, '130'],
      ['a NUL in the value', { quote: PASSAGE }, '130\u0000'],
      ['a lone surrogate in the quote', { quote: '130 \ud800' }, '130'],
    ])(
      'refuses %s with 400 and stores nothing',
      async (_case, citation, value) => {
        expect(
          await json(
            await world.submit({
              selectionId,
              family: 'certification-application',
              fields: [
                {
                  key: 'totalHeadcount',
                  status: 'proposed',
                  value,
                  citations: [
                    { pieceId: piece, locator: 'page:1', ...citation },
                  ],
                },
              ],
            }),
            400,
          ),
        ).toMatchObject({ code: 'invalid_draft' });
        expect(
          await json(await world.human(`/cases/${caseId}/drafts`), 200),
        ).toMatchObject({ drafts: [] });
      },
    );
  },
);
