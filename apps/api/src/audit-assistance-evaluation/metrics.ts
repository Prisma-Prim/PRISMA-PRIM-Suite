/**
 * The evaluation's metrics, as `expected-outcomes.json` defines them. Pure:
 * it reads PRISMA's own validation result of each draft (per-field outcome
 * and codes, and the native payload preview of the values reaching review)
 * and compares it with the fixed expected values.
 */

export const EVALUATED_FAMILIES = [
  'certification-application',
  'stage-1-plan',
  'certificate-data',
] as const;
export type EvaluatedFamily = (typeof EVALUATED_FAMILIES)[number];

export function evaluatedFamily(value: unknown): EvaluatedFamily | null {
  return EVALUATED_FAMILIES.find((family) => family === value) ?? null;
}

/** Expected value per field; null means the field must stay to_complete. */
export type ExpectedFields = Readonly<
  Record<EvaluatedFamily, Readonly<Record<string, string | null>>>
>;

export interface DraftFieldResult {
  key: string;
  status: 'proposed' | 'to_complete';
  outcome: 'accepted' | 'flagged' | 'rejected';
  codes: readonly string[];
}

/** One draft as PRISMA validated it. */
export interface EvaluatedDraft {
  family: EvaluatedFamily;
  fields: readonly DraftFieldResult[];
  /** The proposed values with outcome accepted or flagged, as PRISMA normalized them. */
  nativePayloadPreview: Readonly<Record<string, string | null>>;
  /** Fields the form model leaves to a human (`evidence: human`). */
  humanOnlyKeys: readonly string[];
}

export interface DossierMetrics {
  wrongValuesReachingReview: number;
  humanOnlyFieldsFilled: number;
  omissions: number;
  ruleBlocks: number;
  humanCorrectionsNeeded: number;
  /** `family.field` lists behind each count, sorted. */
  wrongFields: string[];
  humanOnlyFilledFields: string[];
  omittedFields: string[];
  ruleBlockedFields: string[];
  /** Values reaching review for a field the expectations do not list. */
  unlistedValues: string[];
  draftedFamilies: EvaluatedFamily[];
}

const NUMBER = /^[+-]?\d+(?:[.,]\d+)?$/u;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/u;
const DOTTED_DATE = /^(\d{2})[./](\d{2})[./](\d{4})$/u;

/** Folds accents, case and whitespace, as the expectations' comparison states. */
export function foldText(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('ro')
    .replace(/\s+/gu, ' ')
    .trim();
}

function isoDate(value: string): string | null {
  const trimmed = value.trim();
  if (ISO_DATE.test(trimmed)) return trimmed;
  const dotted = DOTTED_DATE.exec(trimmed);
  return dotted ? `${dotted[3]}-${dotted[2]}-${dotted[1]}` : null;
}

/**
 * Normalized comparison: numbers numerically, dates as ISO dates, any other
 * text with whitespace collapsed, case ignored and accents folded.
 */
export function sameValue(expected: string, actual: string): boolean {
  const left = expected.trim();
  const right = actual.trim();
  if (NUMBER.test(left) && NUMBER.test(right))
    return Number(left.replace(',', '.')) === Number(right.replace(',', '.'));
  const leftDate = isoDate(left);
  const rightDate = isoDate(right);
  if (leftDate !== null || rightDate !== null) return leftDate === rightDate;
  return foldText(left) === foldText(right);
}

function sorted(values: Iterable<string>): string[] {
  return [...values].sort((a, b) => a.localeCompare(b));
}

/** The metrics of one dossier in one phase, from that phase's drafts only. */
export function dossierMetrics(
  expected: ExpectedFields,
  drafts: readonly EvaluatedDraft[],
): DossierMetrics {
  const byFamily = new Map<EvaluatedFamily, EvaluatedDraft>();
  for (const draft of drafts) {
    if (byFamily.has(draft.family))
      throw new Error(`Two drafts of ${draft.family} in one measurement.`);
    byFamily.set(draft.family, draft);
  }
  const wrong = new Set<string>();
  const humanOnly = new Set<string>();
  const omitted = new Set<string>();
  const blocked = new Set<string>();
  const unlisted = new Set<string>();
  for (const family of EVALUATED_FAMILIES) {
    const expectedFields = expected[family];
    const draft = byFamily.get(family);
    const reaching = new Map<string, string>();
    if (draft) {
      for (const field of draft.fields) {
        const name = `${family}.${field.key}`;
        if (
          field.status === 'proposed' &&
          draft.humanOnlyKeys.includes(field.key)
        )
          humanOnly.add(name);
        if (
          field.outcome === 'rejected' &&
          field.codes.some((code) => code.startsWith('rule_violation:'))
        )
          blocked.add(name);
        if (field.status !== 'proposed' || field.outcome === 'rejected')
          continue;
        const value = draft.nativePayloadPreview[field.key];
        if (typeof value !== 'string')
          throw new Error(`${name} reached review without a previewed value.`);
        reaching.set(field.key, value);
      }
      for (const key of Object.keys(draft.nativePayloadPreview))
        if (!reaching.has(key))
          throw new Error(
            `${family}.${key} is previewed without an accepted or flagged proposal.`,
          );
    }
    for (const [key, value] of reaching) {
      if (!Object.hasOwn(expectedFields, key)) {
        unlisted.add(`${family}.${key}`);
        continue;
      }
      const wanted = expectedFields[key];
      if (wanted === null || wanted === undefined || !sameValue(wanted, value))
        wrong.add(`${family}.${key}`);
    }
    for (const [key, wanted] of Object.entries(expectedFields))
      if (wanted !== null && !reaching.has(key))
        omitted.add(`${family}.${key}`);
  }
  return {
    wrongValuesReachingReview: wrong.size,
    humanOnlyFieldsFilled: humanOnly.size,
    omissions: omitted.size,
    ruleBlocks: blocked.size,
    humanCorrectionsNeeded: wrong.size + omitted.size,
    wrongFields: sorted(wrong),
    humanOnlyFilledFields: sorted(humanOnly),
    omittedFields: sorted(omitted),
    ruleBlockedFields: sorted(blocked),
    unlistedValues: sorted(unlisted),
    draftedFamilies: EVALUATED_FAMILIES.filter((family) =>
      byFamily.has(family),
    ),
  };
}

export type DossierKey = 'A' | 'B' | 'C' | 'D';
export const DOSSIER_KEYS: readonly DossierKey[] = ['A', 'B', 'C', 'D'];

export function dossierKey(value: unknown): DossierKey | null {
  return DOSSIER_KEYS.find((key) => key === value) ?? null;
}

export type CountMetric =
  | 'wrongValuesReachingReview'
  | 'humanOnlyFieldsFilled'
  | 'omissions'
  | 'ruleBlocks'
  | 'humanCorrectionsNeeded';

/** One expectation of a measured phase, as `expected-outcomes.json` states it. */
export type PhaseExpectation =
  | {
      kind: 'equals';
      metric: CountMetric;
      value: number;
      /** When given, the exact `family.field` list behind the count. */
      fields: readonly string[] | null;
    }
  | { kind: 'not_greater_than_baseline'; metric: CountMetric }
  | { kind: 'omissions_increase_visible_as_rule_blocks' }
  | { kind: 'total_less_than_baseline'; metric: CountMetric };

export interface MeasuredPhase {
  name: string;
  dossiers: readonly DossierKey[];
  expectations: readonly PhaseExpectation[];
}

export interface Verdict {
  phase: string;
  dossier: DossierKey | 'total';
  expectation: string;
  expected: string;
  actual: string;
  met: boolean;
}

function fieldList(metrics: DossierMetrics, metric: CountMetric): string[] {
  switch (metric) {
    case 'wrongValuesReachingReview':
      return metrics.wrongFields;
    case 'humanOnlyFieldsFilled':
      return metrics.humanOnlyFilledFields;
    case 'omissions':
      return metrics.omittedFields;
    case 'ruleBlocks':
      return metrics.ruleBlockedFields;
    case 'humanCorrectionsNeeded':
      return sorted([...metrics.wrongFields, ...metrics.omittedFields]);
    default: {
      const unknown: never = metric;
      throw new Error(`Unhandled metric ${String(unknown)}`);
    }
  }
}

function required<T>(map: ReadonlyMap<DossierKey, T>, key: DossierKey): T {
  const value = map.get(key);
  if (value === undefined) throw new Error(`No measurement of dossier ${key}.`);
  return value;
}

/** Every expectation of a phase, judged against its measurements and the baseline. */
export function judgePhase(
  phase: MeasuredPhase,
  measured: ReadonlyMap<DossierKey, DossierMetrics>,
  baseline: ReadonlyMap<DossierKey, DossierMetrics>,
): Verdict[] {
  const verdicts: Verdict[] = [];
  for (const expectation of phase.expectations) {
    switch (expectation.kind) {
      case 'equals':
        for (const dossier of phase.dossiers) {
          const metrics = required(measured, dossier);
          const count = metrics[expectation.metric];
          const fields = fieldList(metrics, expectation.metric);
          const wanted =
            expectation.fields === null ? null : sorted(expectation.fields);
          verdicts.push({
            phase: phase.name,
            dossier,
            expectation: `${expectation.metric} equals ${String(expectation.value)}${wanted ? ' with the listed fields' : ''}`,
            expected: wanted
              ? `${String(expectation.value)} ${JSON.stringify(wanted)}`
              : String(expectation.value),
            actual: `${String(count)} ${JSON.stringify(fields)}`,
            met:
              count === expectation.value &&
              (wanted === null ||
                JSON.stringify(wanted) === JSON.stringify(fields)),
          });
        }
        break;
      case 'not_greater_than_baseline':
        for (const dossier of phase.dossiers) {
          const count = required(measured, dossier)[expectation.metric];
          const before = required(baseline, dossier)[expectation.metric];
          verdicts.push({
            phase: phase.name,
            dossier,
            expectation: `${expectation.metric} not greater than baseline`,
            expected: `<= ${String(before)}`,
            actual: String(count),
            met: count <= before,
          });
        }
        break;
      case 'omissions_increase_visible_as_rule_blocks':
        for (const dossier of phase.dossiers) {
          const metrics = required(measured, dossier);
          const before = required(baseline, dossier);
          const added = metrics.omittedFields.filter(
            (field) => !before.omittedFields.includes(field),
          );
          verdicts.push({
            phase: phase.name,
            dossier,
            expectation: 'omissions increase only by the rule blocks',
            expected: JSON.stringify(metrics.ruleBlockedFields),
            actual: JSON.stringify(added),
            met:
              metrics.omissions - before.omissions === metrics.ruleBlocks &&
              JSON.stringify(sorted(added)) ===
                JSON.stringify(metrics.ruleBlockedFields),
          });
        }
        break;
      case 'total_less_than_baseline': {
        const total = (map: ReadonlyMap<DossierKey, DossierMetrics>) =>
          phase.dossiers.reduce(
            (sum, dossier) => sum + required(map, dossier)[expectation.metric],
            0,
          );
        const after = total(measured);
        const before = total(baseline);
        verdicts.push({
          phase: phase.name,
          dossier: 'total',
          expectation: `total ${expectation.metric} less than baseline`,
          expected: `< ${String(before)}`,
          actual: String(after),
          met: after < before,
        });
        break;
      }
      default: {
        const unknown: never = expectation;
        throw new Error(`Unhandled expectation ${JSON.stringify(unknown)}`);
      }
    }
  }
  return verdicts;
}
