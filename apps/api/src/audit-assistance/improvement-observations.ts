import type { AuditFormFamily } from './form-models.js';
import type {
  Observation,
  ObservationGroup,
  Person,
  ReasonCode,
  ReviewDecision,
  ReviewScope,
} from './review-contract.js';

const GROUP_OBSERVATION_LIMIT = 20;

/** One recorded field review with the draft it belongs to. */
export interface ObservationSource {
  reviewId: string;
  draftId: string;
  fieldKey: string;
  draftRevision: number;
  decision: ReviewDecision;
  replacementValue: string | null;
  reasonCode: ReasonCode | null;
  scope: ReviewScope;
  note: string | null;
  actorMembershipId: string;
  recordedAt: Date;
  caseId: string;
  family: AuditFormFamily;
  modelVersion: string;
  declaredClient: string | null;
  declaredModel: string | null;
  ruleSetFingerprint: string;
}

/**
 * Improvement observations of one Company (PRD §10): the current decision of
 * each draft field, when it rejects or corrects the proposal, grouped by
 * family, field and reason. A group recurs when it spans at least two Cases
 * or a reviewer marked one of its decisions recurring; a recurring group
 * states whether a source rule was derived from any of its corrections.
 */
export function improvementObservations(
  sources: readonly ObservationSource[],
  person: (membershipId: string) => Person,
  derivedFrom: ReadonlySet<string> = new Set(),
): ObservationGroup[] {
  const current = new Map<string, ObservationSource>();
  for (const source of sources) {
    const key = JSON.stringify([source.draftId, source.fieldKey]);
    const known = current.get(key);
    if (!known || known.draftRevision < source.draftRevision)
      current.set(key, source);
  }
  const groups = new Map<
    string,
    {
      family: AuditFormFamily;
      fieldKey: string;
      reasonCode: ReasonCode;
      sources: ObservationSource[];
    }
  >();
  for (const source of current.values()) {
    if (source.decision === 'accept' || source.reasonCode === null) continue;
    const key = JSON.stringify([
      source.family,
      source.fieldKey,
      source.reasonCode,
    ]);
    const group = groups.get(key) ?? {
      family: source.family,
      fieldKey: source.fieldKey,
      reasonCode: source.reasonCode,
      sources: [],
    };
    group.sources.push(source);
    groups.set(key, group);
  }
  const result: ObservationGroup[] = [];
  for (const group of groups.values()) {
    const newest = [...group.sources].sort(
      (a, b) =>
        b.recordedAt.getTime() - a.recordedAt.getTime() ||
        b.reviewId.localeCompare(a.reviewId),
    );
    const caseCount = new Set(newest.map((source) => source.caseId)).size;
    const markedRecurring = newest.some(
      (source) => source.scope === 'recurring',
    );
    const [last] = newest;
    if (!last) continue;
    const observations: Observation[] = [];
    for (const source of newest.slice(0, GROUP_OBSERVATION_LIMIT)) {
      if (source.decision === 'accept') continue;
      observations.push({
        reviewId: source.reviewId,
        draftId: source.draftId,
        caseId: source.caseId,
        decision: source.decision,
        scope: source.scope,
        replacementValue: source.replacementValue,
        note: source.note,
        modelVersion: source.modelVersion,
        declaredClient: source.declaredClient,
        declaredModel: source.declaredModel,
        ruleSetFingerprint: source.ruleSetFingerprint,
        recordedAt: source.recordedAt.toISOString(),
        actor: person(source.actorMembershipId),
      });
    }
    const recurring = caseCount >= 2 || markedRecurring;
    result.push({
      family: group.family,
      fieldKey: group.fieldKey,
      reasonCode: group.reasonCode,
      caseCount,
      reviewCount: newest.length,
      recurring,
      markedRecurring,
      sourceRule: recurring
        ? newest.some((source) => derivedFrom.has(source.reviewId))
          ? 'derived'
          : 'not_derived'
        : null,
      lastRecordedAt: last.recordedAt.toISOString(),
      observations,
    });
  }
  return result.sort(
    (a, b) =>
      Number(b.recurring) - Number(a.recurring) ||
      b.caseCount - a.caseCount ||
      b.reviewCount - a.reviewCount ||
      b.lastRecordedAt.localeCompare(a.lastRecordedAt) ||
      a.family.localeCompare(b.family) ||
      a.fieldKey.localeCompare(b.fieldKey),
  );
}
