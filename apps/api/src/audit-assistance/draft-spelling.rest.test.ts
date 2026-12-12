import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  fictionalPdf,
  openCoverageWorld,
  rows,
  text,
  type CoverageWorld,
} from './audit-agent-coverage.test-support.js';

/**
 * Text grounding folds case and accents to find the cited span (agent audit
 * assistance PRD §8). A value that matches its quote only once folded is
 * kept, but flagged `value_spelling_differs` so the reviewer checks the
 * spelling; the Romanian cedilla and comma-below letters count as the same.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000002901';
const NAME = 'Lactate Exemplu Fictiv SRL';
const FRENCH_NAME = 'Société Laitière Fictive SA';

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: spelling of grounded text',
  { timeout: 120_000 },
  () => {
    let world: CoverageWorld;
    let selectionId = '';
    let piece = '';

    async function outcome(key: string, value: string, quote: string) {
      const { fields } = await world.drafted(
        await world.submit({
          selectionId,
          family: 'certification-application',
          fields: [
            {
              key,
              status: 'proposed',
              value,
              citations: [{ pieceId: piece, locator: 'page:1', quote }],
            },
          ],
        }),
      );
      return fields[key];
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_spelling',
        workspaceId: WORKSPACE_ID,
      });
      const caseId = await world.fixture.approvedTeamCase();
      // The PDF font draws Latin-1 accents only; the Romanian letters are
      // covered by the validation unit tests.
      await world.attachPdf({
        caseId,
        role: 'plan',
        title: 'Fictional identity sheet',
        bytes: await fictionalPdf([
          [
            'FICTIONAL IDENTITY SHEET - no official value',
            `Name: ${NAME}`,
            `Nom: ${FRENCH_NAME}`,
          ],
        ]),
      });
      selectionId = await world.select(caseId);
      await world.readAll(selectionId);
      piece = text(
        rows((await world.pieces(selectionId)).pieces).find(
          (entry) => entry.documentTitle === 'Fictional identity sheet',
        )?.pieceId,
      );
    }, 240_000);

    afterAll(async () => {
      await world?.close();
    });

    it('accepts a value spelled as cited, with other spacing', async () => {
      expect(
        await outcome('consultantName', 'Lactate  Exemplu Fictiv SRL', NAME),
      ).toEqual({ outcome: 'accepted', codes: [] });
    });

    it('flags a value that matches its quote only in another letter case', async () => {
      expect(await outcome('consultantName', NAME.toUpperCase(), NAME)).toEqual(
        { outcome: 'flagged', codes: ['value_spelling_differs'] },
      );
    });

    it('flags a value that matches its quote only without its accents', async () => {
      expect(
        await outcome(
          'consultantName',
          'Societe Laitiere Fictive SA',
          `Nom: ${FRENCH_NAME}`,
        ),
      ).toEqual({ outcome: 'flagged', codes: ['value_spelling_differs'] });
    });
  },
);
