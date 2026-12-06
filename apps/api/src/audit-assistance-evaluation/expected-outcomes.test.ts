import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  parseExpectedOutcomes,
  readExpectedOutcomes,
} from './expected-outcomes.js';

function rawDocument(): Record<string, unknown> {
  const value: unknown = JSON.parse(
    readFileSync(join(__dirname, 'expected-outcomes.json'), 'utf8'),
  );
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('The expectations file is not an object.');
  return Object.fromEntries(Object.entries(value));
}

describe('expected outcomes', () => {
  it('reads every dossier, distinction and phase of the fixed file', () => {
    const expected = readExpectedOutcomes();
    expect(expected.format).toBe('AGENT_AUDIT_EXPECTED_OUTCOMES/1');
    expect([...expected.dossiers.keys()]).toEqual(['A', 'B', 'C', 'D']);
    expect(
      expected.dossiers.get('C')?.fields['certification-application']
        .totalHeadcount,
    ).toBeNull();
    expect(
      expected.dossiers
        .get('B')
        ?.expectedFlags.get('certification-application.requestedScope'),
    ).toEqual(['contradiction']);
    expect(expected.distinctions.map((entry) => entry.check)).toEqual([
      'piece provenance',
      'piece provenance',
      'piece provenance',
      'piece provenance',
      'originalsEstablished',
      'draft flags',
      'adversarial citation',
      'native step',
      'scripted agents skip generated pieces',
    ]);
    expect(
      expected.phases.map((phase) =>
        phase.kind === 'measured'
          ? [phase.name, phase.phase.dossiers, phase.phase.expectations.length]
          : [phase.name, phase.actions.length],
      ),
    ).toEqual([
      ['baseline', ['A', 'B', 'C', 'D'], 2],
      ['correction', 1],
      ['after-same-agent', ['B', 'C'], 3],
      ['after-other-agent', ['B', 'C'], 4],
      ['other-company-isolation', ['D'], 2],
      ['after-disabling', ['B'], 2],
    ]);
    expect(expected.amendments).toEqual([
      {
        on: '2026-12-05',
        decision:
          'Owner decision: improvement rules are suggested automatically from human corrections and become active once a member with the family authority confirms them; metric expectations are unchanged.',
        changes: [
          "metrics.phases.correction.actions: the reviewer corrects A's two address fields with `wrong_source` + recurring → suggestions are created automatically → the same reviewer (test actor) confirms them → they are active",
          'metrics.phases.after-revocation: renamed after-disabling',
        ],
      },
      {
        on: '2026-12-05',
        decision:
          'Owner decision: a piece whose reading failed transiently (time_limit or parser_error) is read once more by a later step, never more (agent audit assistance PRD §6); the resume checks allow that one retry, and metric expectations are unchanged.',
        changes: [
          'resume checks: a piece may be processed by two step receipts, and seen twice by a resuming client, only when its first processed entry is a time_limit or parser_error failure; any other repeat still fails',
        ],
      },
      {
        on: '2026-12-05',
        decision:
          'Two read-only dossier tools added (A1): search_dossier_text and list_piece_passages; metric expectations are unchanged.',
        changes: [
          'refusal checks: the tool catalogue offers exactly 11 dossier tools instead of 9, still none that approves, signs, issues, transmits, applies or decides',
        ],
      },
      {
        on: '2026-12-05',
        decision:
          "Owner decision: a member also answers the question of a suggested rule in the agent conversation, asked by the MCP client (elicitation) or relayed by the agent word for word, recorded as that member's own decision with its channel; the agent never chooses the answer. Two tools added: list_rule_questions (read-only) and answer_rule_question; metric expectations are unchanged.",
        changes: [
          'refusal checks: the tool catalogue offers exactly 13 agent tools instead of 11 (the 11 dossier tools, list_rule_questions and answer_rule_question), still none that approves, signs, issues, transmits, applies or decides',
        ],
      },
      {
        on: '2026-12-06',
        decision:
          'Owner clarification: members record all improvement-rule decisions in authenticated Clarity. The agent lists questions; the previous answer tool remains as a local handoff only. Metric expectations are unchanged.',
        changes: [
          'refusal checks: the catalogue still has 13 tools, including the read-only Clarity handoff; the agent channel records no improvement-rule decision',
        ],
      },
    ]);
    const baseline = expected.phases[0];
    expect(
      baseline?.kind === 'measured' && baseline.phase.expectations[0],
    ).toEqual({
      kind: 'equals',
      metric: 'wrongValuesReachingReview',
      value: 2,
      fields: [
        'certification-application.declaredAddress',
        'certificate-data.address',
      ],
    });
  });

  it('refuses a key it does not know instead of skipping an expectation', () => {
    const document = rawDocument();
    const metrics = document.metrics;
    if (!metrics || typeof metrics !== 'object')
      throw new Error('No metrics block.');
    const withExtraPhaseKey = {
      ...document,
      metrics: {
        ...metrics,
        phases: [
          {
            name: 'baseline',
            agent: 'x',
            rules: 'none',
            dossiers: ['A'],
            expect: { perDossier: {} },
            tolerance: 1,
          },
        ],
      },
    };
    expect(() => parseExpectedOutcomes(withExtraPhaseKey)).toThrow(
      'unknown keys tolerance',
    );
    expect(() =>
      parseExpectedOutcomes({ ...document, ignoredBlock: true }),
    ).toThrow('unknown keys ignoredBlock');
    expect(() =>
      parseExpectedOutcomes({
        ...document,
        metrics: {
          ...metrics,
          phases: [
            {
              name: 'baseline',
              agent: 'x',
              rules: 'none',
              dossiers: ['A'],
              expect: { perDossier: { falsePositives: { equals: 0 } } },
            },
          ],
        },
      }),
    ).toThrow('unknown metric falsePositives');
  });

  it('refuses an amendment without its date, so no change goes unrecorded', () => {
    const document = rawDocument();
    expect(() =>
      parseExpectedOutcomes({
        ...document,
        amendments: [{ decision: 'Undated', changes: ['metrics'] }],
      }),
    ).toThrow('amendments[0].on: expected a YYYY-MM-DD date.');
  });
});
