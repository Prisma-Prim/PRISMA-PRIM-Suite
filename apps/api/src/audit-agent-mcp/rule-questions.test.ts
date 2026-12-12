import { describe, expect, it } from 'vitest';
import { json, withBridge } from './bridge.test-support.js';

const ruleId = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
const otherRuleId = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2';
const QUESTION_TEXT =
  'PRISMA asks about the field “Report date” of the form “Stage 1 report”. People corrected the agent’s proposal for this field; corrections: 1; dossiers: CERT-2026-001; reasons: Wrong source. If you confirm: later agent drafts for dossier CERT-2026-001 are flagged when this field differs from the value a person corrected. In Clarity, choose Confirm to apply these rules, Not now to be asked again later, or Never to dismiss them for good. Nothing applies before a person confirms.';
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

describe('MCP rule questions', () => {
  it('lists the pending questions with their self-contained text', async () => {
    await withBridge(
      (response) =>
        json(response, {
          language: 'en',
          questions: [question],
          truncated: false,
        }),
      async (client, requests) => {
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
          [
            'GET',
            `/api/audit-agent/rule-questions?language=en&ruleId=${ruleId}`,
          ],
        ]);
      },
    );
  });
});
