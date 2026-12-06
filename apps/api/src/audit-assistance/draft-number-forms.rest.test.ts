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
 * Numbers as the dossier languages write them (agent audit assistance PRD §8):
 * a grouped `1 250` or `1.250` grounds 1250 and never its parts, and a person
 * may correct a decimal with a decimal comma. A minus keeps its number
 * negative: `-38,5` never grounds 38.5.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000002701';
const PASSAGE = 'Numar total de angajati: 1 250 persoane.';
const ADJUSTMENT = 'Ajustare FTE: -38,5 persoane.';

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: written number forms',
  { timeout: 120_000 },
  () => {
    let world: CoverageWorld;
    let caseId = '';
    let selectionId = '';
    let piece = '';

    function headcountDraft(value: string) {
      return world.submit({
        selectionId,
        family: 'certification-application',
        fields: [
          {
            key: 'totalHeadcount',
            status: 'proposed',
            value,
            citations: [{ pieceId: piece, locator: 'page:1', quote: PASSAGE }],
          },
          { key: 'effectiveFte', status: 'to_complete' },
        ],
      });
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_number_forms',
        workspaceId: WORKSPACE_ID,
      });
      caseId = await world.fixture.approvedTeamCase();
      await world.attachPdf({
        caseId,
        role: 'plan',
        title: 'Fictional questionnaire',
        bytes: await fictionalPdf([
          ['FICTIONAL QUESTIONNAIRE - no official value', PASSAGE, ADJUSTMENT],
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

    it('grounds the grouped number, never one of its groups', async () => {
      expect(
        (await world.drafted(await headcountDraft('1250'))).fields,
      ).toMatchObject({ totalHeadcount: { outcome: 'accepted', codes: [] } });
      for (const part of ['250', '1'])
        expect(
          (await world.drafted(await headcountDraft(part))).fields,
        ).toMatchObject({
          totalHeadcount: {
            outcome: 'rejected',
            codes: ['value_not_in_citation'],
          },
        });
    });

    it('never grounds a positive value in a negative number', async () => {
      const { fields } = await world.drafted(
        await world.submit({
          selectionId,
          family: 'certification-application',
          fields: [
            { key: 'totalHeadcount', status: 'to_complete' },
            {
              key: 'effectiveFte',
              status: 'proposed',
              value: '38.5',
              citations: [
                { pieceId: piece, locator: 'page:1', quote: ADJUSTMENT },
              ],
            },
          ],
        }),
      );
      expect(fields).toMatchObject({
        effectiveFte: { outcome: 'rejected', codes: ['value_not_in_citation'] },
      });
    });

    it('takes a decimal comma in a human correction', async () => {
      const { draftId } = await world.drafted(await headcountDraft('1250'));
      await json(
        await world.human(`/drafts/${draftId}/reviews`, {
          method: 'POST',
          body: {
            expectedRevision: 1,
            fieldKey: 'effectiveFte',
            decision: 'correct',
            replacementValue: '38,5',
            reasonCode: 'omission',
            scope: 'case_exception',
          },
        }),
        201,
      );
      const field = rows((await world.draftView(caseId, draftId)).fields).find(
        (entry) => entry.key === 'effectiveFte',
      );
      expect(rows(field?.reviews)).toMatchObject([
        { decision: 'correct', replacementValue: '38.5' },
      ]);
    });
  },
);
