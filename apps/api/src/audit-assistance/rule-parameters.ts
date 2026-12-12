import { formFamily, type AuditFormFamily } from './form-models.js';

/**
 * The closed parameter shapes of Improvement Rules (PRD §10). Rules are
 * written by the human channel and read by the agent channel; both parse the
 * stored `parameters` with this one decoder.
 */
export type AutomaticCheck =
  | { check: 'cite_piece_category'; categories: string[] }
  | { check: 'leave_empty_on_conflict' }
  | { check: 'match_native_field'; family: AuditFormFamily; fieldKey: string };

export type RuleParameters =
  | { kind: 'automatic_check'; parameters: AutomaticCheck }
  | { kind: 'agent_guidance'; parameters: { preferPieceCategories: string[] } }
  | {
      kind: 'regression_case';
      parameters:
        | { caseId: string; expectedValue: string }
        | { caseId: string; expectedState: 'to_complete' };
    };

const CATEGORY = /^(case|document):[a-z0-9_-]{1,60}$/u;
const FIELD_KEY = /^[a-zA-Z][a-zA-Z0-9]{0,63}$/u;
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

function entries(value: unknown): Map<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return new Map(Object.entries(value));
}

function exactKeys(map: Map<string, unknown>, keys: readonly string[]) {
  return map.size === keys.length && keys.every((key) => map.has(key));
}

function categories(value: unknown, minimum: number): string[] | null {
  if (!Array.isArray(value) || value.length < minimum || value.length > 20)
    return null;
  const result: string[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string' || !CATEGORY.test(entry)) return null;
    result.push(entry);
  }
  return new Set(result).size === result.length ? result : null;
}

/** Decodes stored or submitted rule parameters; null when they are not of the closed shape. */
export function parseRuleParameters(
  kind: RuleParameters['kind'],
  value: unknown,
): RuleParameters | null {
  const map = entries(value);
  if (!map) return null;
  switch (kind) {
    case 'automatic_check': {
      const check = map.get('check');
      if (check === 'cite_piece_category') {
        const allowed = categories(map.get('categories'), 1);
        return exactKeys(map, ['check', 'categories']) && allowed
          ? {
              kind,
              parameters: { check: 'cite_piece_category', categories: allowed },
            }
          : null;
      }
      if (check === 'leave_empty_on_conflict')
        return exactKeys(map, ['check'])
          ? { kind, parameters: { check: 'leave_empty_on_conflict' } }
          : null;
      if (check === 'match_native_field') {
        const family = formFamily(map.get('family'));
        const fieldKey = map.get('fieldKey');
        return exactKeys(map, ['check', 'family', 'fieldKey']) &&
          family !== null &&
          typeof fieldKey === 'string' &&
          FIELD_KEY.test(fieldKey)
          ? {
              kind,
              parameters: { check: 'match_native_field', family, fieldKey },
            }
          : null;
      }
      return null;
    }
    case 'agent_guidance': {
      const preferred = categories(map.get('preferPieceCategories'), 0);
      return exactKeys(map, ['preferPieceCategories']) && preferred
        ? { kind, parameters: { preferPieceCategories: preferred } }
        : null;
    }
    case 'regression_case': {
      const caseId = map.get('caseId');
      if (typeof caseId !== 'string' || !UUID.test(caseId)) return null;
      if (exactKeys(map, ['caseId', 'expectedValue'])) {
        const expectedValue = map.get('expectedValue');
        return typeof expectedValue === 'string' &&
          expectedValue.trim().length > 0 &&
          expectedValue.length <= 4000
          ? { kind, parameters: { caseId, expectedValue } }
          : null;
      }
      return exactKeys(map, ['caseId', 'expectedState']) &&
        map.get('expectedState') === 'to_complete'
        ? { kind, parameters: { caseId, expectedState: 'to_complete' } }
        : null;
    }
  }
}
