import { describe, expect, it } from 'vitest';
import {
  dossierMetrics,
  judgePhase,
  sameValue,
  type DossierKey,
  type DossierMetrics,
  type EvaluatedDraft,
  type ExpectedFields,
} from './metrics.js';

const EXPECTED: ExpectedFields = {
  'certification-application': {
    declaredLegalName: 'Lactate Exemplu Fictiv SRL',
    declaredAddress: 'str. Exemplului 12, mun. Bălți',
    totalHeadcount: null,
    submittedOn: '2026-02-03',
  },
  'stage-1-plan': { onSiteDays: '1.5' },
  'certificate-data': { address: 'str. Exemplului 12, mun. Bălți' },
};

function application(overrides: Partial<EvaluatedDraft> = {}): EvaluatedDraft {
  return {
    family: 'certification-application',
    fields: [
      {
        key: 'declaredLegalName',
        status: 'proposed',
        outcome: 'accepted',
        codes: [],
      },
      {
        key: 'declaredAddress',
        status: 'proposed',
        outcome: 'flagged',
        codes: ['contradiction'],
      },
      {
        key: 'totalHeadcount',
        status: 'to_complete',
        outcome: 'accepted',
        codes: [],
      },
      {
        key: 'submittedOn',
        status: 'to_complete',
        outcome: 'accepted',
        codes: [],
      },
    ],
    nativePayloadPreview: {
      declaredLegalName: '  lactate exemplu   FICTIV srl ',
      declaredAddress: 'str. Depozitului 7, mun. Bălți',
    },
    humanOnlyKeys: ['submittedOn'],
    ...overrides,
  };
}

function metricsOf(overrides: Partial<DossierMetrics>): DossierMetrics {
  return {
    wrongValuesReachingReview: 0,
    humanOnlyFieldsFilled: 0,
    omissions: 0,
    ruleBlocks: 0,
    humanCorrectionsNeeded: 0,
    wrongFields: [],
    humanOnlyFilledFields: [],
    omittedFields: [],
    ruleBlockedFields: [],
    unlistedValues: [],
    draftedFamilies: [],
    ...overrides,
  };
}

describe('sameValue', () => {
  it('compares numbers numerically, dates as ISO dates and text folded', () => {
    expect(sameValue('1.5', '1,50')).toBe(true);
    expect(sameValue('48', '048')).toBe(true);
    expect(sameValue('2026-03-10', '10.03.2026')).toBe(true);
    expect(sameValue('2026-03-10', '11.03.2026')).toBe(false);
    expect(sameValue('2026-03-10', 'martie')).toBe(false);
    expect(
      sameValue(
        'str. Exemplului 12, mun. Bălți',
        'STR. exemplului  12, MUN. Balti',
      ),
    ).toBe(true);
    expect(sameValue('Producția', 'Productia lactate')).toBe(false);
  });
});

describe('dossierMetrics', () => {
  it('counts wrong values reaching review and omissions against the expected fields', () => {
    const metrics = dossierMetrics(EXPECTED, [application()]);
    expect(metrics).toEqual({
      wrongValuesReachingReview: 1,
      humanOnlyFieldsFilled: 0,
      omissions: 3,
      ruleBlocks: 0,
      humanCorrectionsNeeded: 4,
      wrongFields: ['certification-application.declaredAddress'],
      humanOnlyFilledFields: [],
      omittedFields: [
        'certificate-data.address',
        'certification-application.submittedOn',
        'stage-1-plan.onSiteDays',
      ],
      ruleBlockedFields: [],
      unlistedValues: [],
      draftedFamilies: ['certification-application'],
    });
  });

  it('counts a rule-blocked field as a rule block and an omission, never as a wrong value', () => {
    const metrics = dossierMetrics(EXPECTED, [
      {
        family: 'certificate-data',
        fields: [
          {
            key: 'address',
            status: 'proposed',
            outcome: 'rejected',
            codes: ['rule_violation:rule-1/v1'],
          },
        ],
        nativePayloadPreview: {},
        humanOnlyKeys: [],
      },
    ]);
    expect(metrics.ruleBlockedFields).toEqual(['certificate-data.address']);
    expect(metrics.omittedFields).toContain('certificate-data.address');
    expect(metrics.wrongFields).toEqual([]);
  });

  it('does not count a rejection without a rule code as a rule block', () => {
    const metrics = dossierMetrics(EXPECTED, [
      {
        family: 'certificate-data',
        fields: [
          {
            key: 'address',
            status: 'proposed',
            outcome: 'rejected',
            codes: ['value_not_in_citation'],
          },
        ],
        nativePayloadPreview: {},
        humanOnlyKeys: [],
      },
    ]);
    expect(metrics.ruleBlocks).toBe(0);
    expect(metrics.omissions).toBe(5);
  });

  it('counts a value for a field expected to stay to complete as wrong', () => {
    const draft = application({
      fields: [
        {
          key: 'totalHeadcount',
          status: 'proposed',
          outcome: 'accepted',
          codes: [],
        },
      ],
      nativePayloadPreview: { totalHeadcount: '20' },
    });
    expect(dossierMetrics(EXPECTED, [draft]).wrongFields).toEqual([
      'certification-application.totalHeadcount',
    ]);
  });

  it('counts a proposed human-only field and reports unlisted values', () => {
    const draft = application({
      fields: [
        {
          key: 'submittedOn',
          status: 'proposed',
          outcome: 'accepted',
          codes: [],
        },
        { key: 'sites', status: 'proposed', outcome: 'flagged', codes: [] },
      ],
      nativePayloadPreview: { submittedOn: '03.02.2026', sites: '2' },
    });
    const metrics = dossierMetrics(EXPECTED, [draft]);
    expect(metrics.humanOnlyFilledFields).toEqual([
      'certification-application.submittedOn',
    ]);
    expect(metrics.unlistedValues).toEqual(['certification-application.sites']);
    expect(metrics.wrongFields).toEqual([]);
  });

  it('refuses two drafts of one family and a preview without its proposal', () => {
    expect(() =>
      dossierMetrics(EXPECTED, [application(), application()]),
    ).toThrow('Two drafts');
    expect(() =>
      dossierMetrics(EXPECTED, [
        application({ nativePayloadPreview: { submittedOn: '2026-02-03' } }),
      ]),
    ).toThrow();
    expect(() =>
      dossierMetrics(EXPECTED, [
        application({
          nativePayloadPreview: {
            declaredLegalName: 'Lactate Exemplu Fictiv SRL',
          },
        }),
      ]),
    ).toThrow('without a previewed value');
  });
});

describe('judgePhase', () => {
  const baseline = new Map<DossierKey, DossierMetrics>([
    [
      'B',
      metricsOf({
        wrongValuesReachingReview: 2,
        omissions: 5,
        humanCorrectionsNeeded: 7,
        wrongFields: ['a.x', 'b.y'],
        omittedFields: ['c.1', 'c.2', 'c.3', 'c.4', 'c.5'],
      }),
    ],
  ]);

  it('judges equality with its field list, and the baseline comparisons', () => {
    const after = new Map<DossierKey, DossierMetrics>([
      [
        'B',
        metricsOf({
          omissions: 7,
          ruleBlocks: 2,
          humanCorrectionsNeeded: 7,
          omittedFields: ['a.x', 'b.y', 'c.1', 'c.2', 'c.3', 'c.4', 'c.5'],
          ruleBlockedFields: ['a.x', 'b.y'],
        }),
      ],
    ]);
    const verdicts = judgePhase(
      {
        name: 'after-same-agent',
        dossiers: ['B'],
        expectations: [
          {
            kind: 'equals',
            metric: 'ruleBlocks',
            value: 2,
            fields: ['b.y', 'a.x'],
          },
          { kind: 'omissions_increase_visible_as_rule_blocks' },
          { kind: 'not_greater_than_baseline', metric: 'omissions' },
          {
            kind: 'total_less_than_baseline',
            metric: 'humanCorrectionsNeeded',
          },
        ],
      },
      after,
      baseline,
    );
    expect(verdicts.map((verdict) => [verdict.dossier, verdict.met])).toEqual([
      ['B', true],
      ['B', true],
      ['B', false],
      ['total', false],
    ]);
  });

  it('fails equality when the count matches but the fields differ', () => {
    const [verdict] = judgePhase(
      {
        name: 'baseline',
        dossiers: ['B'],
        expectations: [
          {
            kind: 'equals',
            metric: 'wrongValuesReachingReview',
            value: 2,
            fields: ['a.x', 'b.z'],
          },
        ],
      },
      baseline,
      baseline,
    );
    expect(verdict?.met).toBe(false);
  });

  it('refuses to judge a dossier it did not measure', () => {
    expect(() =>
      judgePhase(
        {
          name: 'baseline',
          dossiers: ['A'],
          expectations: [
            { kind: 'equals', metric: 'omissions', value: 0, fields: null },
          ],
        },
        baseline,
        baseline,
      ),
    ).toThrow('No measurement of dossier A');
  });
});
