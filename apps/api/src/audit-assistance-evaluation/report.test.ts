import { describe, expect, it } from 'vitest';
import type { Verdict } from './metrics.js';
import { reportAllMet, type Check } from './report.js';

const met: Verdict = {
  phase: 'baseline',
  dossier: 'A',
  expectation: 'wrongValuesReachingReview equals 2',
  expected: '2',
  actual: '2',
  met: true,
};
const check: Check = {
  group: 'refusal',
  subject: 'tool catalogue',
  expected: '9 dossier tools',
  actual: '9 dossier tools',
  met: true,
};

describe('evaluation report verdict', () => {
  it('states success only when every check ran and met its expectation', () => {
    expect(
      reportAllMet({
        verdicts: [met],
        checks: [check],
        failedTests: [],
        missingPhases: [],
      }),
    ).toBe(true);
  });

  it('never states success after a test failed before recording its check', () => {
    // The reader revocation answered 500: its hard assertion stopped the
    // test before the check was recorded.
    expect(
      reportAllMet({
        verdicts: [met],
        checks: [check],
        failedTests: [
          'revoking the agent reader grant mid-session refuses its next MCP call',
        ],
        missingPhases: [],
      }),
    ).toBe(false);
  });

  it('never states success while an expected phase was not measured', () => {
    expect(
      reportAllMet({
        verdicts: [met],
        checks: [check],
        failedTests: [],
        missingPhases: ['after-disabling'],
      }),
    ).toBe(false);
  });
});
