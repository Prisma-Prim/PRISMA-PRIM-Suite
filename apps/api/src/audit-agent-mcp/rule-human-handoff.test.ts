import { describe, expect, it } from 'vitest';
import { json, withBridge } from './bridge.test-support.js';

const ruleId = 'cccccccc-cccc-4ccc-8ccc-000000000001';
const idempotencyKey = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1';

describe('rule authority stays with a person in Clarity', () => {
  it.each([undefined, 'confirm', 'not_now', 'never'] as const)(
    'never sends an HTTP write for legacy answer %s',
    async (relayedAnswer) => {
      await withBridge(
        (response) => json(response, { questions: [] }),
        async (client, requests) => {
          const result = await client.callTool({
            name: 'answer_rule_question',
            arguments: {
              ruleId,
              idempotencyKey,
              ...(relayedAnswer ? { relayedAnswer } : {}),
            },
          });
          expect(result.structuredContent).toEqual({
            outcome: 'human_review_required',
            next: 'Open Settings → Agent improvement in Clarity. Review the current question and record your decision there. This tool did not record an answer.',
          });
          expect(requests).toEqual([]);
        },
      );
    },
  );

  it('does not ask for a simulated human approval through elicitation', async () => {
    let prompted = false;
    await withBridge(
      (response) => json(response, { questions: [] }),
      async (client, requests) => {
        const result = await client.callTool({
          name: 'answer_rule_question',
          arguments: { ruleId },
        });
        expect(result.structuredContent).toMatchObject({
          outcome: 'human_review_required',
        });
        expect(prompted).toBe(false);
        expect(requests).toEqual([]);
      },
      {
        elicitation: () => {
          prompted = true;
          return { action: 'accept', content: { answer: 'confirm' } };
        },
      },
    );
  });
});
