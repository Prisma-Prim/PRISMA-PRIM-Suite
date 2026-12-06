import type { FormField } from './form-models.js';

/**
 * What an agent needs to write one form-model field before PRISMA validates
 * it: the value format, its bounds and the validation codes that can apply
 * (agent audit assistance PRD §8). Derived from the field definition only;
 * `form-model-contract.test.ts` proves every bound against `normalizeValue`.
 */

export type FieldFormat =
  | 'single_line_text'
  | 'multiline_text'
  | 'iso_date'
  | 'integer'
  | 'decimal'
  | 'enum'
  | 'language_list';

/** Validation codes a proposal of this field may receive (PRD §8). */
export type FieldCheck =
  | 'human_judgement_field'
  | 'invalid_value'
  | 'missing_citation'
  | 'citation_not_found'
  | 'quote_mismatch'
  | 'value_not_in_citation'
  | 'generated_source'
  | 'technical_copy_evidence'
  | 'value_spelling_differs'
  | 'contradiction'
  | 'comparison_incomplete'
  | 'possible_omission'
  | 'cross_form_mismatch'
  | 'regression'
  | 'rule_violation'
  | 'rule_flag';

export interface FieldContract {
  format: FieldFormat;
  /** Characters of the proposed value, counted in UTF-16 code units. */
  minLength: 1;
  /** Inclusive numeric bounds of an integer or decimal, else null. */
  minimum: number | null;
  maximum: number | null;
  /** Decimals a decimal keeps after dropping trailing zeros, else null. */
  maxDecimals: number | null;
  /** Whether a decimal may be zero, else null. */
  zeroAllowed: boolean | null;
  /** A language list: at most this many distinct comma-separated entries. */
  maxItems: number | null;
  /** A language list: characters of one entry. */
  itemMaxLength: number | null;
  checks: FieldCheck[];
}

/** The native language list of an application (certification.validation.ts). */
export const LANGUAGE_LIST_MAX_ITEMS = 5;
export const LANGUAGE_MAX_LENGTH = 40;

const FORMAT = {
  text: 'single_line_text',
  multiline: 'multiline_text',
  date: 'iso_date',
  integer: 'integer',
  decimal: 'decimal',
  enum: 'enum',
  language_list: 'language_list',
} as const satisfies Record<FormField['type'], FieldFormat>;

function checks(field: FormField): FieldCheck[] {
  if (field.evidence === 'human') return ['human_judgement_field'];
  return [
    'invalid_value',
    'missing_citation',
    'citation_not_found',
    'quote_mismatch',
    'value_not_in_citation',
    'generated_source',
    'technical_copy_evidence',
    ...(field.type === 'text' || field.type === 'multiline'
      ? (['value_spelling_differs'] as const)
      : []),
    ...(field.engineField === null
      ? []
      : ([
          'contradiction',
          'comparison_incomplete',
          'possible_omission',
        ] as const)),
    ...(field.concordanceKey === null
      ? []
      : (['cross_form_mismatch'] as const)),
    'regression',
    'rule_violation',
    'rule_flag',
  ];
}

export function fieldContract(field: FormField): FieldContract {
  const none = {
    minimum: null,
    maximum: null,
    maxDecimals: null,
    zeroAllowed: null,
    maxItems: null,
    itemMaxLength: null,
  };
  const common = { format: FORMAT[field.type], minLength: 1 as const };
  switch (field.type) {
    case 'integer':
      return {
        ...common,
        ...none,
        minimum: field.minimum,
        maximum: field.maximum,
        checks: checks(field),
      };
    case 'decimal':
      return {
        ...common,
        ...none,
        minimum: field.minimum,
        maximum: field.maximum,
        maxDecimals: field.maxDecimals,
        zeroAllowed: field.zeroAllowed,
        checks: checks(field),
      };
    case 'language_list':
      return {
        ...common,
        ...none,
        maxItems: LANGUAGE_LIST_MAX_ITEMS,
        itemMaxLength: LANGUAGE_MAX_LENGTH,
        checks: checks(field),
      };
    case 'text':
    case 'multiline':
    case 'date':
    case 'enum':
      return { ...common, ...none, checks: checks(field) };
  }
}
