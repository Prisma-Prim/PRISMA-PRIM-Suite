import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CERTIFICATION_OWNER,
  fictionalPdf,
  json,
  openCoverageWorld,
  rows,
  text,
  type CoverageWorld,
} from './audit-agent-coverage.test-support.js';
import {
  ScriptedReadingRuntime,
  scriptedReading,
} from './scripted-reading-runtime.test-support.js';

/**
 * The Dossier Analysis engine bounds its output: past 1 MiB of comparisons
 * (or 5000 of them) it stops comparing, for every field at once. A field
 * whose analysis could not finish never reads as free of contradiction: its
 * findings say so (`analysisComplete: false`) and a proposal for it is
 * flagged `comparison_incomplete`, never refused (agent audit assistance PRD
 * §6 and §8).
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000004301';
/** Long identical legal names: their matches alone fill the comparison output. */
const LONG_NAME_PIECES = 30;
const LONG_NAME = `Legal name: ${'é'.repeat(700)}`;
const SCOPES = {
  first: 'Scope: Production of fictional cheese',
  second: 'Scope: Storage of fictional yoghurt',
} as const;

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: a comparison the engine could not finish',
  { timeout: 300_000 },
  () => {
    let world: CoverageWorld;
    const runtime = new ScriptedReadingRuntime();
    let selectionId = '';
    let firstScope = '';

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_comparison_limit',
        workspaceId: WORKSPACE_ID,
        readingRuntime: runtime,
      });
      // Project sources are filed by a document project organizer.
      await world.fixture.grant(
        CERTIFICATION_OWNER,
        '/company-document-project-organizer-assignments',
      );
      const { clientId, entityId, projectId } = await world.clientProject({
        name: 'Fictional Crowded Dairy',
      });
      const caseId = await world.openCase({ projectId, entityId, facts: null });
      // Titles order the pieces, and so the engine's candidates: the long
      // names come first, the two disagreeing scopes last.
      for (let index = 1; index <= LONG_NAME_PIECES; index += 1) {
        const number = String(index).padStart(2, '0');
        const bytes = await fictionalPdf([[`FICTIONAL REGISTER ${number}`]]);
        runtime.answer(bytes, scriptedReading(LONG_NAME));
        await world.projectSource({
          projectId,
          clientId,
          title: `A fictional register ${number}`,
          bytes,
        });
      }
      for (const [name, line] of Object.entries(SCOPES)) {
        const bytes = await fictionalPdf([[`FICTIONAL SCOPE ${name}`]]);
        runtime.answer(bytes, scriptedReading(line));
        await world.projectSource({
          projectId,
          clientId,
          title: `Z fictional scope ${name}`,
          bytes,
        });
      }
      selectionId = await world.select(caseId);
      await world.readAll(selectionId);
      firstScope = text(
        rows((await world.pieces(selectionId)).pieces).find(
          (entry) => entry.documentTitle === 'Z fictional scope first',
        )?.pieceId,
      );
    }, 300_000);

    afterAll(async () => {
      await world?.close();
    });

    it('flags a proposal whose field the engine stopped comparing, and says so in the findings', async () => {
      const findings = await json(
        await world.agent(`/selections/${selectionId}/findings`),
        200,
      );
      const scope = rows(findings.fields).find(
        (entry) => entry.field === 'scope',
      );
      // Both scopes are candidates, but their disagreement was never compared.
      expect(rows(scope?.candidates)).toHaveLength(2);
      expect(rows(scope?.comparisons)).toEqual([]);
      expect(scope).toMatchObject({ analysisComplete: false });
      // A field with a single source has nothing left to compare.
      expect(
        rows(findings.fields).find((entry) => entry.field === 'address'),
      ).toMatchObject({ analysisComplete: true });

      const { fields, preview } = await world.drafted(
        await world.submit({
          selectionId,
          family: 'certification-application',
          fields: [
            {
              key: 'requestedScope',
              status: 'proposed',
              value: 'Production of fictional cheese',
              citations: [
                {
                  pieceId: firstScope,
                  locator: 'page:1',
                  quote: SCOPES.first,
                },
              ],
            },
          ],
        }),
      );
      expect(fields.requestedScope).toEqual({
        outcome: 'flagged',
        codes: ['comparison_incomplete'],
      });
      // Flagged, never refused: the value still reaches review.
      expect(preview).toEqual({
        requestedScope: 'Production of fictional cheese',
      });
    });
  },
);
