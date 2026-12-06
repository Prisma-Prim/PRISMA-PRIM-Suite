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
 * A rule's history in the rules list of the human channel is bounded: the
 * most recent answers, oldest first, with the whole count and whether older
 * ones were left out. Clarity accepts at most 1000 answers per rule and
 * withholds a rule beyond that, so an unbounded history would hide a
 * long-lived rule and its one-step disable. Fictional data only.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000004302';
const FAMILY = 'certification-application';
const HISTORY_LIMIT = 100;
/** The most answers per rule Clarity's decoder accepts. */
const CLARITY_HISTORY_LIMIT = 1_000;
const POSTPONED = 1_200;

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: bounded rule history',
  { timeout: 240_000 },
  () => {
    let world: CoverageWorld;
    let reviewId = '';

    async function proposeGuidance(instruction: string): Promise<string> {
      const response = await world.human('/improvement/rules', {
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
      return text((await json(response, 201)).ruleId);
    }

    async function decide(decision: string, ruleId: string) {
      return json(
        await world.human('/improvement/rules/decisions', {
          method: 'POST',
          body: { decision, ruleIds: [ruleId] },
        }),
        201,
      );
    }

    async function listedRule(ruleId: string) {
      const body = await json(await world.human('/improvement/rules'), 200);
      return record(rows(body.rules).find((rule) => rule.ruleId === ruleId));
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_rule_history_bound',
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

    it('lists a short history whole and says nothing was left out', async () => {
      const ruleId = await proposeGuidance('Fictional short-lived guidance.');
      await decide('confirm', ruleId);

      const rule = await listedRule(ruleId);
      expect(rows(rule.history).map((entry) => entry.decision)).toEqual([
        'confirm',
      ]);
      expect({
        historyTotal: rule.historyTotal,
        historyTruncated: rule.historyTruncated,
      }).toEqual({ historyTotal: 1, historyTruncated: false });
    });

    it('keeps a rule answered more than 1000 times listed with its latest answers, and disables it in one step', async () => {
      const ruleId = await proposeGuidance('Fictional long-lived guidance.');
      // A suggestion postponed again and again, stored directly: the answers
      // fall between its proposal and now, in order.
      await world.fixture.databasePool.query(
        `INSERT INTO audit_improvement_rule_decisions
           (id, workspace_id, company_id, rule_id, decision, channel,
            actor_membership_id, recorded_at)
         SELECT gen_random_uuid(), r.workspace_id, r.company_id, r.id,
                'postpone', 'human_channel', r.proposed_by,
                r.proposed_at + (now() - r.proposed_at) * n / ($2::int + 1)
         FROM audit_improvement_rules r, generate_series(1, $2::int) AS n
         WHERE r.id = $1`,
        [ruleId, POSTPONED],
      );
      await decide('confirm', ruleId);

      const active = await listedRule(ruleId);
      expect(active.status).toBe('active');
      const answers = rows(active.history);
      // Clarity decodes the rule, so it stays on screen with its actions.
      expect(answers.length).toBeLessThanOrEqual(CLARITY_HISTORY_LIMIT);
      expect(answers.map((entry) => entry.decision)).toEqual([
        ...Array.from({ length: HISTORY_LIMIT - 1 }, () => 'postpone'),
        'confirm',
      ]);
      expect({
        historyTotal: active.historyTotal,
        historyTruncated: active.historyTruncated,
      }).toEqual({ historyTotal: POSTPONED + 1, historyTruncated: true });

      expect(await decide('disable', ruleId)).toEqual({
        decision: 'disable',
        channel: 'human_channel',
        rules: [{ ruleId, status: 'disabled' }],
      });
      const disabled = await listedRule(ruleId);
      expect(disabled.status).toBe('disabled');
      expect(
        rows(disabled.history)
          .slice(-2)
          .map((entry) => entry.decision),
      ).toEqual(['confirm', 'disable']);
      expect(rows(disabled.history)).toHaveLength(HISTORY_LIMIT);
      expect({
        historyTotal: disabled.historyTotal,
        historyTruncated: disabled.historyTruncated,
      }).toEqual({ historyTotal: POSTPONED + 2, historyTruncated: true });
    });
  },
);
