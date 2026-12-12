import { describe, expect, it } from 'vitest';
import {
  checkDraftKeys,
  grounded,
  normalizeValue,
  parseDraftSubmission,
  quotedDates,
  quotedNumbers,
  validateDraft,
  type ActiveRule,
  type CitablePiece,
  type ConcordanceValue,
  type DraftFieldInput,
  type DraftValidationInput,
  type EngineFieldEvidence,
} from './draft-validation.js';
import { currentFormModel, type FormField } from './form-models.js';

const CASE_ID = '00000000-0000-4000-8000-0000000000c1';
const OTHER_CASE_ID = '00000000-0000-4000-8000-0000000000c2';
const PIECE = '00000000-0000-5000-8000-000000000001';
const SECOND_PIECE = '00000000-0000-5000-8000-000000000002';
const FOREIGN_PIECE = '00000000-0000-5000-8000-0000000000ff';
const RULE = '00000000-0000-4000-8000-0000000000a1';
const HASH = 'a'.repeat(64);

const application = currentFormModel('certification-application');

function modelField(key: string): FormField {
  const found = application.fields.find((entry) => entry.key === key);
  if (!found) throw new Error(`No field ${key}`);
  return found;
}

const PIECES = new Map<string, CitablePiece>([
  [
    PIECE,
    {
      pieceId: PIECE,
      category: 'case:application',
      provenance: 'as_uploaded',
      passages: new Map([
        ['page:1', 'Legal name: Fictive Dairy Cooperative SA, Route du Lac 4.'],
        ['page:2', 'Headcount: 42 people; FTE 38,5; audit on 03.11.2026.'],
      ]),
    },
  ],
  [
    SECOND_PIECE,
    {
      pieceId: SECOND_PIECE,
      category: 'document:quality-manual',
      provenance: 'as_uploaded',
      passages: new Map([['page:1', 'Company: Fictive Dairy Cooperative SA']]),
    },
  ],
]);

function input(
  fields: DraftFieldInput[],
  overrides: Partial<DraftValidationInput> = {},
): DraftValidationInput {
  return {
    model: application,
    fields,
    caseId: CASE_ID,
    pieces: PIECES,
    engine: (): EngineFieldEvidence => ({
      candidates: 0,
      conflict: false,
      contradiction: false,
      analysisComplete: true,
    }),
    concordance: [],
    nativeValue: () => null,
    rules: [],
    ...overrides,
  };
}

function proposed(
  key: string,
  value: string,
  citations: DraftFieldInput['citations'],
): DraftFieldInput {
  return { key, status: 'proposed', value, citations, rationale: null };
}

const legalNameCitation = {
  pieceId: PIECE,
  locator: 'page:1',
  quote: 'Fictive Dairy Cooperative SA',
};

function only(result: ReturnType<typeof validateDraft>) {
  const [field] = result.fields;
  if (!field) throw new Error('No field');
  return field;
}

describe('parseDraftSubmission', () => {
  const body = {
    family: 'certification-application',
    modelVersion: application.modelVersion,
    caseRevision: 3,
    readingSnapshotHash: HASH,
    fields: [
      {
        key: 'declaredLegalName',
        status: 'proposed',
        value: 'Fictive Dairy Cooperative SA',
        citations: [legalNameCitation],
      },
      { key: 'totalHeadcount', status: 'to_complete' },
    ],
  };

  it('accepts the closed draft shape', () => {
    const parsed = parseDraftSubmission(body);
    expect(parsed.ok).toBe(true);
  });

  it.each([
    ['unknown member', { ...body, extra: true }],
    ['unknown family', { ...body, family: 'invoice' }],
    ['bad hash', { ...body, readingSnapshotHash: 'abc' }],
    ['no fields', { ...body, fields: [] }],
    [
      'value on to_complete',
      {
        ...body,
        fields: [{ key: 'sites', status: 'to_complete', value: 'x' }],
      },
    ],
    [
      'citation member',
      {
        ...body,
        fields: [
          {
            key: 'sites',
            status: 'proposed',
            value: 'x',
            citations: [{ ...legalNameCitation, page: 1 }],
          },
        ],
      },
    ],
    ['string revision', { ...body, caseRevision: '3' }],
  ])('refuses %s', (_name, value) => {
    expect(parseDraftSubmission(value).ok).toBe(false);
  });

  /** The body with one more citation on its first field. */
  function citing(citation: Record<string, string>) {
    return {
      ...body,
      fields: [
        {
          key: 'declaredLegalName',
          status: 'proposed',
          value: 'Fictive Dairy Cooperative SA',
          citations: [legalNameCitation, { ...legalNameCitation, ...citation }],
        },
      ],
    };
  }

  // Every passage holds a space: a blank quote would "match" any passage
  // and leave a citation no reviewer can read.
  it.each([' ', '\t', '\n', '  \r\n ', ' '])(
    'refuses a blank quote %j, pointing at it',
    (quote) => {
      expect(parseDraftSubmission(citing({ quote }))).toEqual({
        ok: false,
        reason: 'Blank citation quote at fields[0].citations[1].quote.',
      });
    },
  );

  it.each([' ', '\t', '\n'])(
    'refuses a blank locator %j, pointing at it',
    (locator) => {
      expect(parseDraftSubmission(citing({ locator }))).toEqual({
        ok: false,
        reason: 'Blank citation locator at fields[0].citations[1].locator.',
      });
    },
  );

  // PostgreSQL stores neither NUL nor a lone UTF-16 surrogate.
  it.each([
    ['a NUL in a quote', { quote: '130\u0000' }],
    ['a NUL in a locator', { locator: 'page:1\u0000' }],
    ['a lone high surrogate in a quote', { quote: '130 \ud800' }],
    ['a lone low surrogate in a quote', { quote: '\udc00130' }],
  ])('refuses %s as invalid input', (_case, citation) => {
    expect(parseDraftSubmission(citing(citation)).ok).toBe(false);
  });

  it.each([
    ['value', { value: 'Fictive\u0000 SA' }],
    ['rationale', { rationale: 'Read on page 1\u0000' }],
  ])('refuses a NUL in the %s', (_member, change) => {
    const [first] = body.fields;
    expect(
      parseDraftSubmission({ ...body, fields: [{ ...first, ...change }] }).ok,
    ).toBe(false);
  });

  it('keeps paired surrogates such as an emoji', () => {
    expect(parseDraftSubmission(citing({ quote: 'SA \ud83d\ude00' })).ok).toBe(
      true,
    );
  });

  it('keeps a one-character quote: a value may be one digit', () => {
    expect(parseDraftSubmission(citing({ quote: '5' })).ok).toBe(true);
  });
});

describe('checkDraftKeys', () => {
  it('refuses unknown, duplicate and oversize keys', () => {
    expect(
      checkDraftKeys(application, [proposed('unknownKey', 'x', [])]).ok,
    ).toBe(false);
    expect(
      checkDraftKeys(application, [
        proposed('declaredLegalName', 'x', []),
        proposed('declaredLegalName', 'y', []),
      ]).ok,
    ).toBe(false);
    expect(
      checkDraftKeys(application, [
        proposed('declaredLegalName', 'x'.repeat(301), []),
      ]).ok,
    ).toBe(false);
    expect(
      checkDraftKeys(application, [proposed('declaredLegalName', 'x', [])]).ok,
    ).toBe(true);
  });
});

describe('value grounding', () => {
  it('reads ISO dates and invalid calendar dates as before', () => {
    expect(quotedDates('on 2026-11-03')).toEqual(['2026-11-03']);
    expect(quotedDates('on 2026-02-30')).toEqual([]);
    expect(quotedDates('on 31.02.2026 or 30 februarie 2026')).toEqual([]);
  });

  // Every dossier language (ro, ru, fr, en as written in Moldova) puts the
  // day first, so a numeric date is never read month first.
  it.each([
    ['dotted', 'on 10.03.2026', '2026-03-10'],
    ['slashed', 'on 10/03/2026', '2026-03-10'],
    ['dashed', 'on 10-03-2026', '2026-03-10'],
    ['dotted, both parts at most 12', 'on 03.11.2026', '2026-11-03'],
    ['single-digit day and month', 'on 1.3.2026', '2026-03-01'],
    ['single-digit month', 'on 23/3/2026', '2026-03-23'],
    ['at the end of a sentence', 'Signed 05.05.2026.', '2026-05-05'],
  ])('reads a %s numeric date day first', (_form, quote, iso) => {
    expect(quotedDates(quote)).toEqual([iso]);
  });

  it.each([
    ['Romanian', 'Data cererii: 10 martie 2026', '2026-03-10'],
    ['Romanian, capitalized', '1 Decembrie 2026', '2026-12-01'],
    ['Romanian, May', 'încheiat la 10 mai 2026', '2026-05-10'],
    ['Russian genitive', 'от 10 марта 2026 г.', '2026-03-10'],
    ['Russian genitive in quotes', '«10» марта 2026 г.', '2026-03-10'],
    ['Russian, May', '3 мая 2026', '2026-05-03'],
    ['French', 'le 10 mars 2026', '2026-03-10'],
    ['French with accents', '14 février 2026', '2026-02-14'],
    ['French without accents', '14 fevrier 2026', '2026-02-14'],
    ['French August', '2 août 2026 et 3 aout 2026', '2026-08-02'],
    ['French first day', 'le 1er juin 2026', '2026-06-01'],
    ['English', 'on 10 March 2026', '2026-03-10'],
    ['English ordinal', 'on the 2nd September, 2026', '2026-09-02'],
  ])('reads a %s month name', (_language, quote, iso) => {
    expect(quotedDates(quote)[0]).toBe(iso);
  });

  it('reads every date of a quote', () => {
    expect(quotedDates('2 août 2026 et 3 aout 2026')).toEqual([
      '2026-08-02',
      '2026-08-03',
    ]);
    expect(quotedDates('from 2026-11-03 to 05.11.2026')).toEqual([
      '2026-11-03',
      '2026-11-05',
    ]);
  });

  it('never matches another day or month', () => {
    const date = modelField('submittedOn');
    for (const [quote, iso, others] of [
      ['10.03.2026', '2026-03-10', ['2026-10-03', '2026-03-11', '2026-04-10']],
      ['10/03/2026', '2026-03-10', ['2026-10-03']],
      ['1.3.2026', '2026-03-01', ['2026-01-03', '2026-03-10']],
      ['10 martie 2026', '2026-03-10', ['2026-10-03', '2026-04-10']],
      ['10 марта 2026', '2026-03-10', ['2026-10-03', '2026-05-10']],
      ['10 mai 2026', '2026-05-10', ['2026-03-10', '2026-10-05']],
      ['10 March 2026', '2026-03-10', ['2026-10-03', '2026-03-01']],
    ] as const) {
      expect(grounded(date, iso, [quote])).toBe(true);
      for (const other of others)
        expect(grounded(date, other, [quote])).toBe(false);
    }
  });

  it.each([
    ['a two-digit year', 'on 10.03.26'],
    ['a longer day', 'ref 110.03.2026'],
    ['a longer year', 'ref 10.03.20261'],
    ['mixed separators', 'on 10.03/2026'],
    ['a part of a longer number', 'ref 2.10.03.2026'],
    ['a month name without a year', 'on 10 martie'],
    ['a word starting with a month name', '10 marsupials 2026'],
    ['a word ending with a month name', '10 primai 2026'],
    ['a year-first dotted date', '2026.03.10'],
  ])('reads no date from %s', (_case, quote) => {
    expect(quotedDates(quote)).toEqual([]);
  });

  it('reads numbers with either decimal separator', () => {
    expect(quotedNumbers('FTE 38,5 and 42 people, 1.5 days')).toEqual([
      38.5, 42, 1.5,
    ]);
  });

  it.each([
    ['1 250 angajați', [1250]],
    ['1\u00a0250 angajați', [1250]],
    ['1\u202f250 salariés', [1250]],
    ['1 250 300 lei', [1250300]],
    ['1 250,5 lei', [1250.5]],
    ['1.250.000 lei', [1250000]],
    ['1,250,000 employees', [1250000]],
    ['1.250,5 lei', [1250.5]],
    ['1,250.5 hours', [1250.5]],
    // Grouped in Romanian, decimal in English: both readings stay.
    ['1.250 angajați', [1250, 1.25]],
    ['1,250 employees', [1250, 1.25]],
    ['0,250 ha', [0.25]],
    ['12,5 and 130 50', [12.5, 130, 50]],
    ['depusă la 10.03.2026', []],
  ])('reads %j as whole written numbers', (quote, numbers) => {
    expect(quotedNumbers(quote)).toEqual(numbers);
  });

  it('grounds a grouped number, never one of its groups', () => {
    const headcount = modelField('totalHeadcount');
    const quote = ['Număr total de angajați: 1 250 persoane.'];
    expect(grounded(headcount, '1250', quote)).toBe(true);
    expect(grounded(headcount, '250', quote)).toBe(false);
    expect(grounded(headcount, '1', quote)).toBe(false);
    expect(grounded(headcount, '1250', ['Effectif : 1.250 salariés'])).toBe(
      true,
    );
  });

  it.each([
    ['FTE adjustment: -38.5', [-38.5]],
    ['Ajustare: \u221238,5 FTE', [-38.5]],
    ['(-1 250 lei)', [-1250]],
    ['10-12 persoane', [10, 12]],
    ['audit 2026-10-03', [2026, 10, 3]],
  ])('keeps the sign of %j', (quote, numbers) => {
    expect(quotedNumbers(quote)).toEqual(numbers);
  });

  it('never grounds a positive value in a negative number', () => {
    const piece = '00000000-0000-5000-8000-0000000000d9';
    const passage = 'FTE adjustment: -38.5';
    const pieces = new Map<string, CitablePiece>([
      [
        piece,
        {
          pieceId: piece,
          category: 'case:questionnaire',
          provenance: 'as_uploaded',
          passages: new Map([['page:1', passage]]),
        },
      ],
    ]);
    expect(
      only(
        validateDraft(
          input(
            [
              proposed('effectiveFte', '38.5', [
                { pieceId: piece, locator: 'page:1', quote: passage },
              ]),
            ],
            { pieces },
          ),
        ),
      ),
    ).toMatchObject({ outcome: 'rejected', codes: ['value_not_in_citation'] });
  });

  it('takes a decimal comma in a typed decimal', () => {
    const fte = modelField('effectiveFte');
    expect(normalizeValue(fte, '38,5')).toBe('38.5');
    expect(normalizeValue(fte, '38,50')).toBe('38.5');
    for (const invalid of ['38,', ',5', '3,8,5', '38,55'])
      expect(normalizeValue(fte, invalid)).toBeNull();
  });

  it('folds case, accents and whitespace for text', () => {
    expect(
      grounded(modelField('declaredLegalName'), 'Société  Fictive', [
        'SOCIETE fictive SA',
      ]),
    ).toBe(true);
  });

  it('normalizes typed values', () => {
    expect(normalizeValue(modelField('effectiveFte'), '38.50')).toBe('38.5');
    expect(normalizeValue(modelField('effectiveFte'), '0')).toBeNull();
    expect(normalizeValue(modelField('totalHeadcount'), '42 ')).toBe('42');
    expect(normalizeValue(modelField('submittedOn'), '2026-13-01')).toBeNull();
    expect(normalizeValue(modelField('auditLanguages'), 'fr, de')).toBe(
      'fr, de',
    );
    expect(normalizeValue(modelField('auditLanguages'), 'fr, FR')).toBeNull();
  });
});

describe('validateDraft', () => {
  it('accepts a grounded cited value and previews it', () => {
    const result = validateDraft(
      input([
        proposed('declaredLegalName', 'Fictive Dairy Cooperative SA', [
          legalNameCitation,
        ]),
      ]),
    );
    expect(only(result)).toMatchObject({ outcome: 'accepted', codes: [] });
    expect(result.nativePayloadPreview).toEqual({
      declaredLegalName: 'Fictive Dairy Cooperative SA',
    });
  });

  it('rejects a human-judgement field even with a citation', () => {
    const result = validateDraft(
      input([proposed('sites', 'Route du Lac 4', [legalNameCitation])]),
    );
    expect(only(result)).toMatchObject({
      outcome: 'rejected',
      codes: ['human_judgement_field'],
    });
    expect(result.nativePayloadPreview).toEqual({});
  });

  it('rejects a missing citation', () => {
    expect(
      only(validateDraft(input([proposed('declaredLegalName', 'Fictive', [])])))
        .codes,
    ).toEqual(['missing_citation']);
  });

  it('rejects a fabricated locator and a foreign piece as not found', () => {
    expect(
      only(
        validateDraft(
          input([
            proposed('declaredLegalName', 'Fictive Dairy Cooperative SA', [
              { ...legalNameCitation, locator: 'page:9' },
            ]),
          ]),
        ),
      ).codes,
    ).toEqual(['citation_not_found']);
    expect(
      only(
        validateDraft(
          input([
            proposed('declaredLegalName', 'Fictive Dairy Cooperative SA', [
              { ...legalNameCitation, pieceId: FOREIGN_PIECE },
            ]),
          ]),
        ),
      ).codes,
    ).toEqual(['citation_not_found']);
  });

  it('rejects a quote that is not in the passage', () => {
    expect(
      only(
        validateDraft(
          input([
            proposed('declaredLegalName', 'Other Dairy SA', [
              { ...legalNameCitation, quote: 'Other Dairy SA' },
            ]),
          ]),
        ),
      ).codes,
    ).toEqual(['quote_mismatch']);
  });

  it('rejects a value the valid citations do not contain', () => {
    expect(
      only(
        validateDraft(
          input([
            proposed('declaredLegalName', 'Another Company SA', [
              legalNameCitation,
            ]),
          ]),
        ),
      ).codes,
    ).toEqual(['value_not_in_citation']);
  });

  it.each([
    ['grouped number', 'totalHeadcount', '250', 'Headcount: 1 250', '250'],
    ['negative decimal', 'effectiveFte', '38.5', 'FTE: -38,5', '38,5'],
    [
      'positive decimal with a plus sign',
      'effectiveFte',
      '38.5',
      'FTE: +38,5',
      '38,5',
    ],
    [
      'numeric date',
      'submittedOn',
      '2024-05-02',
      'Signed 12.05.2024',
      '2.05.2024',
    ],
    [
      'named date',
      'submittedOn',
      '2024-05-02',
      'Signed 12 May 2024',
      '2 May 2024',
    ],
    [
      'numeric date with only month and year left',
      'submittedOn',
      '2024-05-12',
      'Signed 12.05.2024',
      '05.2024',
    ],
  ])(
    'rejects a citation cut from a %s',
    (_case, key, value, passage, quote) => {
      const pieces = new Map<string, CitablePiece>([
        [
          PIECE,
          {
            pieceId: PIECE,
            category: 'case:application',
            provenance: 'as_uploaded',
            passages: new Map([['page:1', passage]]),
          },
        ],
      ]);
      const citations = [{ pieceId: PIECE, locator: 'page:1', quote }];
      expect(
        only(
          validateDraft(input([proposed(key, value, citations)], { pieces })),
        ),
      ).toMatchObject({
        outcome: 'rejected',
        codes: ['value_not_in_citation'],
      });
    },
  );

  it('grounds numbers and dates in their written forms', () => {
    const numbers = { pieceId: PIECE, locator: 'page:2', quote: 'FTE 38,5' };
    expect(
      only(validateDraft(input([proposed('effectiveFte', '38.5', [numbers])]))),
    ).toMatchObject({ outcome: 'accepted' });
    const date = {
      pieceId: PIECE,
      locator: 'page:2',
      quote: 'audit on 03.11.2026',
    };
    // Day first: 03.11.2026 is 3 November, never 11 March.
    expect(
      only(
        validateDraft(input([proposed('submittedOn', '2026-11-03', [date])])),
      ),
    ).toMatchObject({ outcome: 'accepted', codes: [] });
    expect(
      only(
        validateDraft(input([proposed('submittedOn', '2026-03-11', [date])])),
      ).codes,
    ).toEqual(['value_not_in_citation']);
  });

  it.each([
    ['a dotted date', 'Data depunerii cererii: 10.03.2026'],
    ['a Romanian month name', 'Cererea a fost depusă la 10 martie 2026.'],
  ])(
    'accepts a submission date cited from a fictional passage with %s',
    (_form, passage) => {
      const piece = '00000000-0000-5000-8000-0000000000d7';
      const pieces = new Map<string, CitablePiece>([
        [
          piece,
          {
            pieceId: piece,
            category: 'case:questionnaire',
            provenance: 'as_uploaded',
            passages: new Map([['page:1', passage]]),
          },
        ],
      ]);
      const citation = [{ pieceId: piece, locator: 'page:1', quote: passage }];
      const submitted = (value: string) =>
        only(
          validateDraft(
            input([proposed('submittedOn', value, citation)], { pieces }),
          ),
        );
      expect(submitted('2026-03-10')).toMatchObject({
        outcome: 'accepted',
        codes: [],
      });
      expect(submitted('2026-10-03').codes).toEqual(['value_not_in_citation']);
    },
  );

  it('rejects an invalid typed value', () => {
    const numbers = { pieceId: PIECE, locator: 'page:2', quote: '42 people' };
    expect(
      only(
        validateDraft(input([proposed('totalHeadcount', 'forty', [numbers])])),
      ).codes,
    ).toEqual(['invalid_value']);
  });

  it('flags engine contradictions and possible omissions', () => {
    const engine = (): EngineFieldEvidence => ({
      candidates: 2,
      conflict: true,
      contradiction: true,
      analysisComplete: true,
    });
    expect(
      only(
        validateDraft(
          input(
            [
              proposed('declaredLegalName', 'Fictive Dairy Cooperative SA', [
                legalNameCitation,
              ]),
            ],
            { engine },
          ),
        ),
      ),
    ).toMatchObject({ outcome: 'flagged', codes: ['contradiction'] });
    const omitted = validateDraft(
      input(
        [
          {
            key: 'declaredLegalName',
            status: 'to_complete',
            citations: [],
            rationale: null,
          },
        ],
        { engine },
      ),
    );
    expect(only(omitted)).toMatchObject({
      outcome: 'flagged',
      codes: ['possible_omission'],
      value: null,
    });
    expect(omitted.nativePayloadPreview).toEqual({});
  });

  it('flags, never refuses, a proposal whose field the engine could not finish comparing', () => {
    const engine = (): EngineFieldEvidence => ({
      candidates: 2,
      conflict: false,
      contradiction: false,
      analysisComplete: false,
    });
    const field = proposed(
      'declaredLegalName',
      'Fictive Dairy Cooperative SA',
      [legalNameCitation],
    );
    const validated = validateDraft(input([field], { engine }));
    expect(only(validated)).toMatchObject({
      outcome: 'flagged',
      codes: ['comparison_incomplete'],
    });
    expect(validated.nativePayloadPreview).toEqual({
      declaredLegalName: 'Fictive Dairy Cooperative SA',
    });
  });

  it('flags a cross-form mismatch but not its own family field', () => {
    const own: ConcordanceValue = {
      concordanceKey: 'client.legalName',
      family: 'certification-application',
      fieldKey: 'declaredLegalName',
      value: 'Old Name SA',
    };
    const concordance = [own];
    const field = proposed(
      'declaredLegalName',
      'Fictive Dairy Cooperative SA',
      [legalNameCitation],
    );
    expect(only(validateDraft(input([field], { concordance }))).outcome).toBe(
      'accepted',
    );
    expect(
      only(
        validateDraft(
          input([field], {
            concordance: [
              { ...own, family: 'certificate-data', fieldKey: 'holderName' },
            ],
          }),
        ),
      ).codes,
    ).toEqual(['cross_form_mismatch']);
  });

  it('rejects generated sources and flags technical copies (PRD §6.1)', () => {
    const declared = (provenance: CitablePiece['provenance']) =>
      new Map<string, CitablePiece>(
        [...PIECES].map(([id, piece]) => [id, { ...piece, provenance }]),
      );
    const field = proposed(
      'declaredLegalName',
      'Fictive Dairy Cooperative SA',
      [legalNameCitation],
    );
    expect(
      only(
        validateDraft(
          input([field], { pieces: declared('declared_generated') }),
        ),
      ),
    ).toMatchObject({ outcome: 'rejected', codes: ['generated_source'] });
    expect(
      only(
        validateDraft(
          input([field], { pieces: declared('declared_technical_copy') }),
        ),
      ),
    ).toMatchObject({
      outcome: 'flagged',
      codes: ['technical_copy_evidence'],
    });
    expect(
      only(
        validateDraft(
          input([field], { pieces: declared('declared_original') }),
        ),
      ).outcome,
    ).toBe('accepted');
  });

  describe('bounded codes', () => {
    /** `count` blocking rules that each refuse the legal-name citation. */
    function blockers(count: number): ActiveRule[] {
      return Array.from({ length: count }, (_, index) => ({
        id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
        version: 1,
        fieldKey: 'declaredLegalName',
        kind: 'automatic_check',
        severity: 'block',
        parsed: {
          kind: 'automatic_check',
          parameters: {
            check: 'cite_piece_category',
            categories: ['case:iso22000_annex'],
          },
        },
      }));
    }
    const legalName = proposed(
      'declaredLegalName',
      'Fictive Dairy Cooperative SA',
      [legalNameCitation],
    );

    it('keeps 40 codes, the last counting those left out, and still rejects', () => {
      const field = only(
        validateDraft(input([legalName], { rules: blockers(43) })),
      );
      expect(field.outcome).toBe('rejected');
      expect(field.codes).toHaveLength(40);
      expect(field.codes.at(-1)).toBe('more_codes:4');
      expect(field.codes.at(-2)).toBe(
        'rule_violation:00000000-0000-4000-8000-000000000038/v1',
      );
    });

    it('keeps exactly 40 codes as they are', () => {
      const field = only(
        validateDraft(input([legalName], { rules: blockers(40) })),
      );
      expect(field.codes).toHaveLength(40);
      expect(field.codes.some((code) => code.startsWith('more_codes:'))).toBe(
        false,
      );
    });
  });

  describe('Improvement Rules', () => {
    const base = { id: RULE, version: 2, fieldKey: 'declaredLegalName' };
    const field = proposed(
      'declaredLegalName',
      'Fictive Dairy Cooperative SA',
      [
        legalNameCitation,
        {
          pieceId: SECOND_PIECE,
          locator: 'page:1',
          quote: 'Fictive Dairy Cooperative SA',
        },
      ],
    );

    it('blocks a citation outside the required piece categories', () => {
      const rule: ActiveRule = {
        ...base,
        kind: 'automatic_check',
        severity: 'block',
        parsed: {
          kind: 'automatic_check',
          parameters: {
            check: 'cite_piece_category',
            categories: ['case:application'],
          },
        },
      };
      expect(
        only(validateDraft(input([field], { rules: [rule] }))),
      ).toMatchObject({
        outcome: 'rejected',
        codes: [`rule_violation:${RULE}/v2`],
      });
    });

    it('flags a filled field on conflict and a native mismatch', () => {
      const conflictRule: ActiveRule = {
        ...base,
        kind: 'automatic_check',
        severity: 'flag',
        parsed: {
          kind: 'automatic_check',
          parameters: { check: 'leave_empty_on_conflict' },
        },
      };
      const nativeRule: ActiveRule = {
        ...base,
        id: '00000000-0000-4000-8000-0000000000a2',
        version: 1,
        kind: 'automatic_check',
        severity: 'flag',
        parsed: {
          kind: 'automatic_check',
          parameters: {
            check: 'match_native_field',
            family: 'certificate-data',
            fieldKey: 'holderName',
          },
        },
      };
      const result = only(
        validateDraft(
          input([field], {
            rules: [conflictRule, nativeRule],
            engine: () => ({
              candidates: 2,
              conflict: true,
              contradiction: true,
              analysisComplete: true,
            }),
            nativeValue: ({ family, fieldKey }) =>
              family === 'certificate-data' && fieldKey === 'holderName'
                ? 'Other Holder SA'
                : null,
          }),
        ),
      );
      expect(result.outcome).toBe('flagged');
      expect(result.codes).toEqual([
        `rule_flag:${RULE}/v2`,
        'rule_flag:00000000-0000-4000-8000-0000000000a2/v1',
        'contradiction',
      ]);
    });

    it('fails closed on unreadable automatic checks', () => {
      const rule: ActiveRule = {
        ...base,
        kind: 'automatic_check',
        severity: 'block',
        parsed: null,
      };
      expect(
        only(validateDraft(input([field], { rules: [rule] }))).outcome,
      ).toBe('rejected');
    });

    it('flags a regression only for its own Case', () => {
      const rule: ActiveRule = {
        ...base,
        kind: 'regression_case',
        severity: null,
        parsed: {
          kind: 'regression_case',
          parameters: { caseId: CASE_ID, expectedState: 'to_complete' },
        },
      };
      expect(
        only(validateDraft(input([field], { rules: [rule] }))).codes,
      ).toEqual(['regression']);
      expect(
        only(
          validateDraft(
            input([field], {
              rules: [
                {
                  ...rule,
                  parsed: {
                    kind: 'regression_case',
                    parameters: {
                      caseId: OTHER_CASE_ID,
                      expectedState: 'to_complete',
                    },
                  },
                },
              ],
            }),
          ),
        ).outcome,
      ).toBe('accepted');
      expect(
        only(
          validateDraft(
            input([field], {
              rules: [
                {
                  ...rule,
                  parsed: {
                    kind: 'regression_case',
                    parameters: {
                      caseId: CASE_ID,
                      expectedValue: 'Fictive  Dairy Cooperative SA',
                    },
                  },
                },
              ],
            }),
          ),
        ).outcome,
      ).toBe('accepted');
    });
  });
});

describe('spelling of grounded text', () => {
  const piece = '00000000-0000-5000-8000-0000000000d8';
  const passage =
    'Consultant: Lactate Exemplu Fictiv SRL, mun. Bălți (fictiv).';
  const pieces = new Map<string, CitablePiece>([
    [
      piece,
      {
        pieceId: piece,
        category: 'case:questionnaire',
        provenance: 'as_uploaded',
        passages: new Map([['page:1', passage]]),
      },
    ],
  ]);
  const outcome = (value: string, quote = passage) =>
    only(
      validateDraft(
        input(
          [
            proposed('consultantName', value, [
              { pieceId: piece, locator: 'page:1', quote },
            ]),
          ],
          { pieces },
        ),
      ),
    );

  it.each([
    ['as cited', 'Lactate Exemplu Fictiv SRL'],
    ['with other spacing', 'Lactate   Exemplu  Fictiv SRL'],
    ['with the cedilla letters for ș and ț', 'mun. Bălţi'],
    ['decomposed', 'mun. Ba\u0306lt\u0326i'],
  ])('accepts a value spelled %s', (_form, value) => {
    expect(outcome(value)).toMatchObject({ outcome: 'accepted', codes: [] });
  });

  it.each([
    ['without its diacritics', 'mun. Balti'],
    ['in capitals', 'LACTATE EXEMPLU FICTIV SRL'],
    ['in lower case', 'lactate exemplu fictiv srl'],
  ])('flags, never refuses, a value written %s', (_form, value) => {
    expect(outcome(value)).toMatchObject({
      outcome: 'flagged',
      codes: ['value_spelling_differs'],
    });
  });

  it('accepts when any occurrence in the quote is spelled as the value', () => {
    for (const value of ['fictiv', 'Fictiv'])
      expect(outcome(value)).toMatchObject({ outcome: 'accepted', codes: [] });
  });

  it('flags a consultant name missing its final combining accent', () => {
    const quote = 'Consultant: Studio Q\u0301';
    const pieces = new Map<string, CitablePiece>([
      [
        piece,
        {
          pieceId: piece,
          category: 'case:questionnaire',
          provenance: 'as_uploaded',
          passages: new Map([['page:1', quote]]),
        },
      ],
    ]);
    const citations = [{ pieceId: piece, locator: 'page:1', quote }];
    expect(
      only(
        validateDraft(
          input([proposed('consultantName', 'Studio Q', citations)], {
            pieces,
          }),
        ),
      ),
    ).toMatchObject({ outcome: 'flagged', codes: ['value_spelling_differs'] });
  });

  it('flags a consultant name when the quote cuts off its combining accent', () => {
    const quote = 'Consultant: Studio Q';
    const pieces = new Map<string, CitablePiece>([
      [
        piece,
        {
          pieceId: piece,
          category: 'case:questionnaire',
          provenance: 'as_uploaded',
          passages: new Map([['page:1', `${quote}\u0301`]]),
        },
      ],
    ]);
    const citations = [{ pieceId: piece, locator: 'page:1', quote }];
    expect(
      only(
        validateDraft(
          input([proposed('consultantName', 'Studio Q', citations)], {
            pieces,
          }),
        ),
      ),
    ).toMatchObject({ outcome: 'flagged', codes: ['value_spelling_differs'] });
  });
});
