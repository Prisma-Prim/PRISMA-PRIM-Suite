import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  fictionalPdf,
  json,
  openCoverageWorld,
  record,
  rows,
  text,
  type CoverageWorld,
} from './audit-agent-coverage.test-support.js';

/**
 * The rules list of the human channel is bounded (500 rules, the Clarity
 * limit) and says so: it states the total and whether rules were left out,
 * and every suggestion still waiting for an answer is listed and asked first,
 * however old it is. Fictional data only.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000004301';
const FAMILY = 'certification-application';
const LIST_LIMIT = 500;
const OLDEST = 'Fictional oldest suggestion, still unanswered.';

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: bounded rules list',
  { timeout: 240_000 },
  () => {
    let world: CoverageWorld;
    let reviewId = '';
    let oldest = '';

    function proposeGuidance(instruction: string) {
      return world.human('/improvement/rules', {
        method: 'POST',
        body: {
          kind: 'agent_guidance',
          family: FAMILY,
          fieldKey: 'declaredLegalName',
          parameters: { preferPieceCategories: ['case:questionnaire'] },
          instruction,
          sourceReviewIds: [reviewId],
        },
      });
    }

    async function listed() {
      return json(await world.human('/improvement/rules'), 200);
    }

    async function stored(): Promise<number> {
      const result = await world.fixture.databasePool.query<{ total: number }>(
        'SELECT count(*)::int AS total FROM audit_improvement_rules',
      );
      return result.rows[0]?.total ?? -1;
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_rule_list_bound',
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
      oldest = text((await json(await proposeGuidance(OLDEST), 201)).ruleId);
    }, 240_000);

    afterAll(async () => {
      await world?.close();
    });

    it('lists every rule and says nothing was left out under the bound', async () => {
      const body = await listed();
      expect(rows(body.rules)).toHaveLength(await stored());
      expect({ total: body.total, truncated: body.truncated }).toEqual({
        total: await stored(),
        truncated: false,
      });
    });

    it('states the total past the bound and still lists and asks the oldest suggestion', async () => {
      const newer: string[] = [];
      for (let batch = 0; batch < LIST_LIMIT / 20; batch += 1) {
        const created = await Promise.all(
          Array.from({ length: 20 }, (_, index) =>
            proposeGuidance(
              `Fictional guidance number ${batch * 20 + index + 1}.`,
            ),
          ),
        );
        const ids: string[] = [];
        for (const response of created)
          ids.push(text((await json(response, 201)).ruleId));
        newer.push(...ids);
        // Answered, these newer rules are the most recent activity.
        await json(
          await world.human('/improvement/rules/decisions', {
            method: 'POST',
            body: { decision: 'dismiss', ruleIds: ids },
          }),
          201,
        );
      }
      expect(newer).toHaveLength(LIST_LIMIT);
      const total = await stored();
      expect(total).toBeGreaterThan(LIST_LIMIT);

      const body = await listed();
      const rules = rows(body.rules);
      expect(rules).toHaveLength(LIST_LIMIT);
      expect(rules.find((rule) => rule.ruleId === oldest)).toMatchObject({
        status: 'suggested',
        instruction: OLDEST,
      });
      const asked = rows(body.questions).flatMap((question) =>
        Array.isArray(question.ruleIds) ? question.ruleIds.map(text) : [],
      );
      expect(asked).toContain(oldest);
      expect({ total: body.total, truncated: body.truncated }).toEqual({
        total,
        truncated: true,
      });
      // Every rule a question names is listed, as Clarity requires.
      for (const id of asked)
        expect(record(rules.find((rule) => rule.ruleId === id)).status).toBe(
          'suggested',
        );
    });
  },
);
