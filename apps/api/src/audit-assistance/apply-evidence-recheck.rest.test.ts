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
 * Apply rechecks, in its own transaction, the evidence of every accepted
 * value (agent audit assistance PRD §9): a cited piece declared generated
 * after the review, or no longer visible, refuses the apply with nothing
 * written, while the draft's recorded submission outcome stays as it was.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000003201';
const PASSAGE = 'Total headcount: 131 employees';

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: evidence recheck at apply',
  { timeout: 120_000 },
  () => {
    let world: CoverageWorld;
    let caseId = '';
    let selectionId = '';
    let piece = '';

    async function applicationVersions() {
      const result = await world.fixture.databasePool.query<{ total: number }>(
        `SELECT count(*)::int AS total FROM certification_step_versions
          WHERE case_id = $1 AND step = 'application'`,
        [caseId],
      );
      return result.rows[0]?.total ?? 0;
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_apply_evidence',
        workspaceId: WORKSPACE_ID,
      });
      caseId = await world.fixture.caseWithApplication();
      await world.attachPdf({
        caseId,
        role: 'questionnaire',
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

    it('refuses to apply a value whose cited piece was declared generated after the review', async () => {
      const { draftId, fields } = await world.drafted(
        await world.submit({
          selectionId,
          family: 'certification-application',
          fields: [
            {
              key: 'totalHeadcount',
              status: 'proposed',
              value: '131',
              citations: [
                { pieceId: piece, locator: 'page:1', quote: PASSAGE },
              ],
            },
          ],
        }),
      );
      expect(fields.totalHeadcount).toEqual({
        outcome: 'accepted',
        codes: [],
      });
      await json(
        await world.human(`/drafts/${draftId}/reviews`, {
          method: 'POST',
          body: {
            expectedRevision: 1,
            fieldKey: 'totalHeadcount',
            decision: 'accept',
            scope: 'case_exception',
          },
        }),
        201,
      );
      await json(
        await world.human(`/cases/${caseId}/pieces/${piece}/provenance`, {
          method: 'POST',
          body: { kind: 'declared_generated' },
        }),
        201,
      );
      const versions = await applicationVersions();

      expect(
        await json(
          await world.human(`/drafts/${draftId}/apply`, {
            method: 'POST',
            body: { expectedRevision: 2 },
          }),
          409,
        ),
      ).toMatchObject({
        code: 'evidence_changed',
        failures: [{ fieldKey: 'totalHeadcount', code: 'generated_source' }],
      });
      expect(await applicationVersions()).toBe(versions);
      // The submission's recorded outcome is history: it stays accepted.
      const view = await world.draftView(caseId, draftId);
      expect(view.status).toBe('in_review');
      expect(rows(view.fields)[0]).toMatchObject({
        key: 'totalHeadcount',
        outcome: 'accepted',
        codes: [],
      });
    });
  },
);
