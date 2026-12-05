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
      ['correction', 4],
      ['after-same-agent', ['B', 'C'], 3],
      ['after-other-agent', ['B', 'C'], 4],
      ['other-company-isolation', ['D'], 2],
      ['after-revocation', ['B'], 2],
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
});
