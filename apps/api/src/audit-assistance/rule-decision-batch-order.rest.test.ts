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
 * One answer confirming several versions of one lineage leaves one version
 * active, the newest, whatever order the request names them in, and its
 * receipt states the status each rule was left in, as the rules list shows
 * it (agent audit assistance PRD §10). Fictional data only.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000004701';
const FAMILY = 'certification-application';

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: one answer over several versions of a lineage',
  { timeout: 120_000 },
  () => {
    let world: CoverageWorld;
    let reviewId = '';

    async function propose(instruction: string, lineageId?: string) {
      const proposed = await json(
        await world.human('/improvement/rules', {
          method: 'POST',
          body: {
            kind: 'agent_guidance',
            family: FAMILY,
            fieldKey: 'declaredLegalName',
            parameters: { preferPieceCategories: ['case:questionnaire'] },
            instruction,
            sourceReviewIds: [reviewId],
            ...(lineageId === undefined ? {} : { lineageId }),
          },
        }),
        201,
      );
      return {
        ruleId: text(proposed.ruleId),
        lineageId: text(proposed.lineageId),
      };
    }

    async function stored(ruleIds: readonly string[]) {
      const rules = rows(
        (await json(await world.human('/improvement/rules'), 200)).rules,
      );
      return ruleIds.map((ruleId) => ({
        ruleId,
        status: rules.find((rule) => rule.ruleId === ruleId)?.status,
      }));
    }

    async function confirm(ruleIds: readonly string[]) {
      return world.human('/improvement/rules/decisions', {
        method: 'POST',
        body: { decision: 'confirm', ruleIds },
      });
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_rule_batch_order',
        workspaceId: WORKSPACE_ID,
      });
      const caseId = await world.fixture.caseWithApplication();
      await world.attachPdf({
        caseId,
        role: 'evidence',
        title: 'Fictional invoice',
        bytes: await fictionalPdf([
          ['FICTIONAL INVOICE', 'Legal name: Lactis Trading SRL'],
        ]),
      });
      const selectionId = await world.select(caseId);
      await world.readAll(selectionId);
      const evidence = text(
        rows((await world.pieces(selectionId)).pieces)[0]?.pieceId,
      );
      const { draftId } = await world.drafted(
        await world.submit({
          selectionId,
          family: FAMILY,
          fields: [
            {
              key: 'declaredLegalName',
              status: 'proposed',
              value: 'Lactis Trading SRL',
              citations: [
                {
                  pieceId: evidence,
                  locator: 'page:1',
                  quote: 'Legal name: Lactis Trading SRL',
                },
              ],
            },
          ],
        }),
      );
      reviewId = text(
        (
          await json(
            await world.human(`/drafts/${draftId}/reviews`, {
              method: 'POST',
              body: {
                expectedRevision: 1,
                fieldKey: 'declaredLegalName',
                decision: 'correct',
                replacementValue: 'Lactis Demo SRL',
                reasonCode: 'wrong_source',
                scope: 'case_exception',
              },
            }),
            201,
          )
        ).reviewId,
      );
    }, 240_000);

    afterAll(async () => {
      await world?.close();
    });

    it('states the status each version was left in, oldest named first', async () => {
      const first = await propose('Fictional guidance A, first version.');
      const second = await propose(
        'Fictional guidance A, second version.',
        first.lineageId,
      );
      const receipt = await json(
        await confirm([first.ruleId, second.ruleId]),
        201,
      );
      const statuses = await stored([first.ruleId, second.ruleId]);
      expect(statuses).toEqual([
        { ruleId: first.ruleId, status: 'disabled' },
        { ruleId: second.ruleId, status: 'active' },
      ]);
      expect(receipt).toEqual({
        decision: 'confirm',
        channel: 'human_channel',
        rules: statuses,
      });
    });

    it('leaves the newest version active when the newest is named first', async () => {
      const first = await propose('Fictional guidance B, first version.');
      const second = await propose(
        'Fictional guidance B, second version.',
        first.lineageId,
      );
      const response = await confirm([second.ruleId, first.ruleId]);
      expect(response.status).toBe(201);
      const statuses = await stored([second.ruleId, first.ruleId]);
      expect(statuses).toEqual([
        { ruleId: second.ruleId, status: 'active' },
        { ruleId: first.ruleId, status: 'disabled' },
      ]);
      expect(await response.json()).toEqual({
        decision: 'confirm',
        channel: 'human_channel',
        rules: statuses,
      });
    });
  },
);
