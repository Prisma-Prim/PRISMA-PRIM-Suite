import type { ServerResponse } from 'node:http';
import type { ElicitRequest } from '@modelcontextprotocol/sdk/types.js';
import { describe, expect, it } from 'vitest';
import {
  errorOf,
  json,
  plain,
  withBridge,
  type Captured,
} from './bridge.test-support.js';

/**
 * Rule questions answered in the agent conversation (agent audit assistance
 * PRD §10), at the MCP seam with a real SDK client: a client that declared
 * elicitation is asked by this server and the member's answer is recorded as
 * elicited; any other client needs the member's answer relayed by the agent,
 * recorded as relayed. The agent never chooses: a relayed answer is refused
 * when the client can ask the member, and nothing is recorded when the
 * member declines or cancels. Fictional data only.
 */

const ruleId = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
const otherRuleId = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2';
const idempotencyKey = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1';
const QUESTION_TEXT =
  'PRISMA asks about the field “Report date” of the form “Stage 1 report”. People corrected the agent’s proposal for this field; corrections: 1; dossiers: CERT-2026-001; reasons: Wrong source. If you confirm: later agent drafts for dossier CERT-2026-001 are flagged when this field differs from the value a person corrected. Answer Confirm to apply these rules, Not now to be asked again later, or Never to dismiss them for good. Nothing applies before a person confirms.';
const question = {
  family: 'stage-1-report',
  fieldKey: 'reportDate',
  ruleIds: [ruleId, otherRuleId],
  corrections: 1,
  orderReferences: ['CERT-2026-001'],
  reasonCodes: ['wrong_source'],
  sourceCategory: null,
  postponedAt: null,
  text: QUESTION_TEXT,
  answers: [
    { answer: 'confirm', label: 'Confirm' },
    { answer: 'not_now', label: 'Not now' },
    { answer: 'never', label: 'Never' },
  ],
};
const DECISIONS: Record<string, string> = {
  confirm: 'confirm',
  not_now: 'postpone',
  never: 'dismiss',
};
const STATUSES: Record<string, string> = {
  confirm: 'active',
  not_now: 'suggested',
  never: 'dismissed',
};

/** The agent channel: the question list, and a receipt for each answer. */
function channel(questions: readonly object[] = [question]) {
  return (response: ServerResponse, request: Captured) => {
    if (request.method === 'GET') {
      json(response, { language: 'en', questions, truncated: false });
      return;
    }
    const body = plain(JSON.parse(request.body));
    const answer = String(body.answer);
    json(
      response,
      {
        decision: DECISIONS[answer],
        channel:
          body.channel === 'elicited' ? 'agent_elicited' : 'agent_relayed',
        rules: [ruleId, otherRuleId].map((id) => ({
          ruleId: id,
          status: STATUSES[answer],
        })),
      },
      201,
    );
  };
}

function answerArguments(extra: Record<string, unknown> = {}) {
  return { ruleId: otherRuleId, idempotencyKey, ...extra };
}

describe('MCP rule questions: elicited or relayed answers of the member', () => {
  it('lists the pending questions with their self-contained text', async () => {
    await withBridge(channel(), async (client, requests) => {
      const result = await client.callTool({
        name: 'list_rule_questions',
        arguments: { language: 'en', ruleId },
      });
      expect(result.isError).toBeFalsy();
      expect(result.structuredContent).toEqual({
        language: 'en',
        questions: [question],
        truncated: false,
      });
      expect(requests.map(({ method, url }) => [method, url])).toEqual([
        ['GET', `/api/audit-agent/rule-questions?language=en&ruleId=${ruleId}`],
      ]);
    });
  });

  it('without elicitation, requires the answer the member gave and records it as relayed', async () => {
    await withBridge(channel(), async (client, requests) => {
      const missing = await client.callTool({
        name: 'answer_rule_question',
        arguments: answerArguments(),
      });
      expect(errorOf(missing)).toMatchObject({
        error: 'answer_required',
        retryable: false,
      });
      expect(String(errorOf(missing).next)).toContain('word for word');
      expect(requests).toEqual([]);

      const relayed = await client.callTool({
        name: 'answer_rule_question',
        arguments: answerArguments({ relayedAnswer: 'confirm' }),
      });
      expect(relayed.structuredContent).toEqual({
        outcome: 'recorded',
        answer: 'confirm',
        decision: 'confirm',
        channel: 'agent_relayed',
        rules: [
          { ruleId, status: 'active' },
          { ruleId: otherRuleId, status: 'active' },
        ],
      });
      const [read, recorded] = requests;
      expect(read?.url).toBe(
        `/api/audit-agent/rule-questions?ruleId=${otherRuleId}`,
      );
      expect(recorded?.method).toBe('POST');
      expect(recorded?.url).toBe('/api/audit-agent/rule-questions/answers');
      expect(recorded?.headers['idempotency-key']).toBe(idempotencyKey);
      // The whole question the member saw, never a rule picked from it.
      expect(JSON.parse(recorded?.body ?? '')).toEqual({
        ruleIds: [ruleId, otherRuleId],
        answer: 'confirm',
        channel: 'relayed',
      });
    });
  });

  it('with elicitation, asks the member the question and records their answer as elicited', async () => {
    const asked: ElicitRequest['params'][] = [];
    await withBridge(
      channel(),
      async (client, requests) => {
        const refused = await client.callTool({
          name: 'answer_rule_question',
          arguments: answerArguments({ relayedAnswer: 'confirm' }),
        });
        expect(errorOf(refused)).toMatchObject({
          error: 'relay_refused',
          retryable: false,
        });
        expect(requests).toEqual([]);
        expect(asked).toEqual([]);

        const answered = await client.callTool({
          name: 'answer_rule_question',
          arguments: answerArguments({ language: 'en' }),
        });
        expect(answered.structuredContent).toEqual({
          outcome: 'recorded',
          answer: 'not_now',
          decision: 'postpone',
          channel: 'agent_elicited',
          rules: [
            { ruleId, status: 'suggested' },
            { ruleId: otherRuleId, status: 'suggested' },
          ],
        });
        expect(asked).toHaveLength(1);
        const [params] = asked;
        if (!params || !('requestedSchema' in params))
          throw new Error('Not a form elicitation.');
        expect(params.message).toBe(QUESTION_TEXT);
        expect(params.requestedSchema.required).toEqual(['answer']);
        expect(params.requestedSchema.properties.answer).toMatchObject({
          type: 'string',
          enum: ['confirm', 'not_now', 'never'],
          enumNames: ['Confirm', 'Not now', 'Never'],
        });
        expect(JSON.parse(requests.at(-1)?.body ?? '')).toEqual({
          ruleIds: [ruleId, otherRuleId],
          answer: 'not_now',
          channel: 'elicited',
        });
      },
      {
        elicitation: (params) => {
          asked.push(params);
          return { action: 'accept', content: { answer: 'not_now' } };
        },
      },
    );
  });

  it.each(['decline', 'cancel'] as const)(
    'records nothing when the member chooses %s',
    async (action) => {
      await withBridge(
        channel(),
        async (client, requests) => {
          const result = await client.callTool({
            name: 'answer_rule_question',
            arguments: answerArguments(),
          });
          expect(result.structuredContent).toEqual({
            outcome: action === 'decline' ? 'declined' : 'cancelled',
            answer: null,
            decision: null,
            channel: null,
            rules: [],
          });
          expect(requests.map(({ method }) => method)).toEqual(['GET']);
        },
        { elicitation: () => ({ action }) },
      );
    },
  );

  it('records nothing for a rule that no pending question holds', async () => {
    await withBridge(channel([]), async (client, requests) => {
      const result = await client.callTool({
        name: 'answer_rule_question',
        arguments: answerArguments({ relayedAnswer: 'never' }),
      });
      expect(errorOf(result)).toMatchObject({
        error: 'question_not_pending',
        retryable: false,
      });
      expect(requests.map(({ method }) => method)).toEqual(['GET']);
    });
  });
});
