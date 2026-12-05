import { describe, expect, it } from 'vitest';
import { normalizeValue, validateDraft } from './draft-validation.js';
import { fieldContract, type FieldCheck } from './form-model-contract.js';
import {
  AUDIT_FORM_FAMILIES,
  currentFormModel,
  type FormField,
} from './form-models.js';

/**
 * The contract an agent reads for each field must say exactly what PRISMA's
 * own normalization accepts: every bound is probed at and beyond its edge.
 */

const FIELDS: { family: string; field: FormField }[] =
  AUDIT_FORM_FAMILIES.flatMap((family) =>
    currentFormModel(family).fields.map((field) => ({ family, field })),
  );

// Every engine signal at once, the completeness flag included where the
// validation reads it.
const CONTRADICTED = {
  candidates: 2,
  conflict: true,
  contradiction: true,
  analysisComplete: false,
};

const accepts = (field: FormField, value: string) =>
  normalizeValue(field, value) !== null;

describe('form model field contract', () => {
  it.each(FIELDS.filter(({ field }) => field.type === 'integer'))(
    '$family $field.key: integer bounds are those normalization applies',
    ({ field }) => {
      const contract = fieldContract(field);
      expect(contract.format).toBe('integer');
      const { minimum, maximum } = contract;
      if (minimum === null || maximum === null) throw new Error('No bounds.');
      expect(accepts(field, String(minimum))).toBe(true);
      expect(accepts(field, String(maximum))).toBe(true);
      expect(accepts(field, String(maximum + 1))).toBe(false);
      if (minimum > 0) expect(accepts(field, String(minimum - 1))).toBe(false);
    },
  );

  it.each(FIELDS.filter(({ field }) => field.type === 'decimal'))(
    '$family $field.key: decimal bounds, decimals and zero are those normalization applies',
    ({ field }) => {
      const contract = fieldContract(field);
      expect(contract.format).toBe('decimal');
      const { maximum, maxDecimals, zeroAllowed } = contract;
      if (maximum === null || maxDecimals === null || zeroAllowed === null)
        throw new Error('No bounds.');
      expect(accepts(field, String(maximum))).toBe(true);
      expect(accepts(field, String(maximum + 1))).toBe(false);
      expect(accepts(field, `1.${'5'.repeat(maxDecimals)}`)).toBe(true);
      expect(accepts(field, `1.${'5'.repeat(maxDecimals + 1)}`)).toBe(false);
      expect(accepts(field, '0')).toBe(zeroAllowed);
    },
  );

  it.each(FIELDS.filter(({ field }) => field.type === 'language_list'))(
    '$family $field.key: language list size and entry length are those normalization applies',
    ({ field }) => {
      const { maxItems, itemMaxLength } = fieldContract(field);
      if (maxItems === null || itemMaxLength === null)
        throw new Error('No bounds.');
      const languages = (count: number, length: number) =>
        Array.from(
          { length: count },
          (_, index) =>
            `${String.fromCharCode(65 + index)}${'a'.repeat(length - 1)}`,
        ).join(', ');
      expect(accepts(field, languages(maxItems, itemMaxLength))).toBe(true);
      expect(accepts(field, languages(maxItems + 1, 2))).toBe(false);
      expect(accepts(field, languages(1, itemMaxLength + 1))).toBe(false);
    },
  );

  it.each(FIELDS)(
    '$family $field.key: a refused proposal only receives codes the contract lists',
    ({ family, field }) => {
      const contract = fieldContract(field);
      const model = currentFormModel(
        AUDIT_FORM_FAMILIES.find((entry) => entry === family) ??
          'certification-application',
      );
      const pieceId = '11111111-1111-5111-8111-111111111111';
      const { fields } = validateDraft({
        model,
        fields: [
          {
            key: field.key,
            status: 'proposed',
            value: 'not a valid value \u0007',
            citations: [
              { pieceId, locator: 'page:1', quote: 'absent quote' },
              {
                pieceId: '22222222-2222-5222-8222-222222222222',
                locator: 'page:1',
                quote: 'x',
              },
            ],
            rationale: null,
          },
        ],
        caseId: '33333333-3333-4333-8333-333333333333',
        pieces: new Map([
          [
            pieceId,
            {
              pieceId,
              category: 'case:questionnaire',
              provenance: 'declared_technical_copy',
              passages: new Map([['page:1', 'Another passage.']]),
            },
          ],
        ]),
        engine: () => CONTRADICTED,
        concordance: [],
        nativeValue: () => null,
        rules: [],
      });
      const codes = fields.flatMap((entry) => entry.codes);
      expect(codes.length).toBeGreaterThan(0);
      const listed: readonly string[] = contract.checks;
      for (const code of codes) expect(listed, code).toContain(code);
      const human: readonly FieldCheck[] = ['human_judgement_field'];
      if (field.evidence === 'human') expect(contract.checks).toEqual(human);
    },
  );
});
