import {
  AUDIT_RULE_DECISION_CHANNELS,
  type AuditRuleDecisionChannel,
} from '../database/schema/audit-assistance.js';
import type { PieceState } from './dossier-pieces.js';
import type { RuleParameters as RuleDecoded } from './rule-parameters.js';

/**
 * Response and command shapes of the human channel (`/api/audit-assistance`).
 * The contract note "Human channel shapes" states them; the Clarity parser in
 * `apps/web/src/clarity/agent-review/agent-review-response.ts` proves them.
 */

export const FORM_FAMILIES = [
  'certification-application',
  'stage-1-plan',
  'stage-2-plan',
  'stage-1-report',
  'stage-2-report',
  'certificate-data',
  'certification-agreement',
] as const;
export type FormFamily = (typeof FORM_FAMILIES)[number];

export const REVIEW_DECISIONS = ['accept', 'reject', 'correct'] as const;
export type ReviewDecision = (typeof REVIEW_DECISIONS)[number];

export const REASON_CODES = [
  'wrong_source',
  'unsupported_value',
  'wrong_format',
  'missed_contradiction',
  'omission',
  'other',
] as const;
export type ReasonCode = (typeof REASON_CODES)[number];

export const REVIEW_SCOPES = ['case_exception', 'recurring'] as const;
export type ReviewScope = (typeof REVIEW_SCOPES)[number];

export const RULE_KINDS = [
  'automatic_check',
  'agent_guidance',
  'regression_case',
] as const;
export type RuleKind = (typeof RULE_KINDS)[number];

/**
 * A rule is suggested from human corrections, applies once a member confirms
 * it, and can be disabled and re-enabled; "never" dismisses a suggestion.
 */
export const RULE_STATUSES = [
  'suggested',
  'active',
  'disabled',
  'dismissed',
] as const;
export type RuleStatus = (typeof RULE_STATUSES)[number];

export const RULE_DECISIONS = [
  'confirm',
  'postpone',
  'dismiss',
  'disable',
  'enable',
] as const;
export type RuleDecision = (typeof RULE_DECISIONS)[number];

/** Provenance of a decision, including historical agent-reported channels. */
export const RULE_DECISION_CHANNELS = AUDIT_RULE_DECISION_CHANNELS;
export type RuleDecisionChannel = AuditRuleDecisionChannel;

export const RULE_SEVERITIES = ['block', 'flag'] as const;
export type RuleSeverity = (typeof RULE_SEVERITIES)[number];

export type Person = Readonly<{ membershipId: string; displayName: string }>;

/** What PRISMA knows of a piece's bytes; the latest attributed declaration applies (PRD §6.1). */
export const PIECE_PROVENANCES = [
  'as_uploaded',
  'declared_original',
  'declared_technical_copy',
  'declared_generated',
] as const;
export type PieceProvenance = (typeof PIECE_PROVENANCES)[number];
export const DECLARED_PROVENANCES = [
  'declared_original',
  'declared_technical_copy',
  'declared_generated',
] as const;
export type DeclaredProvenance = (typeof DECLARED_PROVENANCES)[number];
export type PieceOrigin = 'received' | 'generated';
/** The native version status: only `official` is an approved designation. */
export type PieceApproval = 'official' | 'draft' | 'superseded';

/** Provenance, origin and approval of one exact piece, never inferred. */
export type PieceStanding = Readonly<{
  sha256: string | null;
  provenance: PieceProvenance;
  origin: PieceOrigin;
  approval: PieceApproval;
}>;

/**
 * The part of a cited passage shown with its citation: the exact quote with
 * up to 2,000 characters on each side, cut at word boundaries. `start` and
 * `end` place it in the whole passage (UTF-16 offsets, end exclusive),
 * `truncated` says whether anything was cut, and `sha256` stays the hash of
 * the whole passage.
 */
export type PassageWindow = Readonly<{
  text: string;
  sha256: string;
  start: number;
  end: number;
  truncated: boolean;
}>;

export type CitationView = PieceStanding &
  Readonly<{
    pieceId: string;
    documentTitle: string;
    category: string;
    locator: string;
    quote: string;
    passage: PassageWindow | null;
    original: Readonly<{
      documentId: string;
      versionId: string;
      representationId: string;
      fileName: string;
    }> | null;
  }>;

export type ReviewView = Readonly<{
  reviewId: string;
  draftRevision: number;
  decision: ReviewDecision;
  replacementValue: string | null;
  reasonCode: ReasonCode | null;
  scope: ReviewScope;
  note: string | null;
  actor: Person;
  recordedAt: string;
}>;

export type FieldRuleView = Readonly<{
  ruleId: string;
  lineageId: string;
  version: number;
  kind: RuleKind;
  effect: 'violation' | 'flag';
}>;

export type DraftFieldView = Readonly<{
  key: string;
  labelKey: string;
  evidence: 'cited' | 'human';
  status: 'proposed' | 'to_complete';
  proposedValue: string | null;
  currentValue: string | null;
  outcome: 'accepted' | 'flagged' | 'rejected';
  codes: readonly string[];
  rules: readonly FieldRuleView[];
  rationale: string | null;
  citations: readonly CitationView[];
  reviews: readonly ReviewView[];
}>;

export type DraftView = Readonly<{
  draftId: string;
  family: FormFamily;
  modelVersion: string;
  status: 'in_review' | 'applied' | 'superseded';
  revision: number;
  createdAt: string;
  declaredClient: string | null;
  declaredModel: string | null;
  ruleSetFingerprint: string;
  caseRevision: number;
  currentCaseRevision: number;
  applied: Readonly<{ caseRevision: number; at: string; by: Person }> | null;
  /** The live native step of the family; applying a draft only ever records it. */
  nativeStep: NativeStepView;
  /** Optional Word download hint for this already-authorized draft, not a grant. */
  wordReviewExportAvailable?: true;
  /** A separate hint for one exact draft revision. */
  reviewPackAvailable?: true;
  fields: readonly DraftFieldView[];
}>;

/**
 * The reviewed values of one draft laid out for its native form (agent audit
 * assistance PRD §9), so a person makes the first record without retyping:
 * read-only, the person still submits the native command.
 */
export type DraftPrefill = Readonly<{
  format: 'AGENT_DRAFT_PREFILL/1';
  draftId: string;
  caseId: string;
  family: FormFamily;
  status: DraftView['status'];
  draftRevision: number;
  /** The Case revision the draft was made on. */
  caseRevision: number;
  currentCaseRevision: number;
  /** Whether the family's native record exists; apply then updates it. */
  nativeRecorded: boolean;
  /** The accepted or corrected cited fields, in form model order. */
  fields: readonly DraftPrefillField[];
}>;

/** A native command value: text, a number, a language list, or a used consultant. */
export type NativeFormValue =
  string | number | readonly string[] | Readonly<{ used: true; name: string }>;

export type DraftPrefillField = Readonly<{
  key: string;
  /** The native record and property the value is written to. */
  target: Readonly<{ record: string; property: string }>;
  /** The reviewed value as the reviewer saw it. */
  value: string;
  /** The same value in the native command's own representation. */
  nativeValue: NativeFormValue;
  decision: 'accept' | 'correct';
  proposedValue: string | null;
  reviewId: string;
  reviewedBy: Person;
  reviewedAt: string;
  /** The evidence to keep in view while recording. */
  citations: readonly CitationView[];
}>;

export const NATIVE_STEP_STATES = [
  'not_recorded',
  'recorded',
  'validated',
] as const;
export type NativeStepState = (typeof NATIVE_STEP_STATES)[number];
export const VALIDATION_ACTS = [
  'application_review_accepted',
  'stage_report_certification_body_approval',
  'certificate_draft_approved',
  'no_validation_act',
] as const;
export type ValidationAct = (typeof VALIDATION_ACTS)[number];
export type NativeStepView = Readonly<{
  state: NativeStepState;
  validationAct: ValidationAct;
}>;

export type ProvenanceDeclarationView = Readonly<{
  declarationId: string;
  kind: DeclaredProvenance;
  originalSha256: string | null;
  note: string | null;
  actor: Person;
  recordedAt: string;
}>;

export type PieceView = PieceStanding &
  Readonly<{
    pieceId: string;
    documentTitle: string;
    category: string;
    versionNumber: number;
    kind: 'pdf' | 'docx' | null;
    /**
     * How PRISMA read the piece. Anything but `readable` leaves its content
     * unknown: it never proves that a fact is absent (no OCR).
     */
    state: PieceState;
    unitsTotal: number;
    unitsReadable: number;
    /** Newest first, at most 20. */
    declarations: readonly ProvenanceDeclarationView[];
  }>;

export type CasePieces = Readonly<{
  caseId: string;
  /** True only when every readable piece is `declared_original`. */
  originalsEstablished: boolean;
  /** Whether the actor holds the Dossier Analysis write authority that declares provenance. */
  canDeclare: boolean;
  pieces: readonly PieceView[];
}>;

export type ProvenanceReceipt = Readonly<{
  pieceId: string;
  provenance: DeclaredProvenance;
}>;

export type CaseDrafts = Readonly<{
  caseId: string;
  currentCaseRevision: number;
  drafts: readonly DraftView[];
}>;

export type ReviewReceipt = Readonly<{
  draftId: string;
  revision: number;
  reviewId: string;
}>;

export type ApplyReceipt = Readonly<{
  draftId: string;
  appliedCaseRevision: number;
}>;

export type Observation = Readonly<{
  reviewId: string;
  draftId: string;
  caseId: string;
  decision: 'reject' | 'correct';
  scope: ReviewScope;
  replacementValue: string | null;
  note: string | null;
  modelVersion: string;
  declaredClient: string | null;
  declaredModel: string | null;
  ruleSetFingerprint: string;
  recordedAt: string;
  actor: Person;
}>;

export type ObservationGroup = Readonly<{
  family: FormFamily;
  fieldKey: string;
  reasonCode: ReasonCode;
  caseCount: number;
  reviewCount: number;
  recurring: boolean;
  markedRecurring: boolean;
  /**
   * For a recurring group: whether PRISMA derived a source rule (a cited piece
   * category) from it, or could not. Null while the group does not recur.
   */
  sourceRule: 'derived' | 'not_derived' | null;
  lastRecordedAt: string;
  observations: readonly Observation[];
}>;

export type ObservationGroups = Readonly<{
  groups: readonly ObservationGroup[];
}>;

/** The stored parameters of a rule, as `parseRuleParameters` decodes them. */
export type RuleParameters = RuleDecoded['parameters'];

export type RuleView = Readonly<{
  ruleId: string;
  lineageId: string;
  version: number;
  kind: RuleKind;
  family: FormFamily;
  fieldKey: string;
  parameters: RuleParameters;
  instruction: string | null;
  severity: RuleSeverity | null;
  status: RuleStatus;
  decisionRevision: string;
  sourceReviewIds: readonly string[];
  /** The member whose correction, or proposal, the suggestion came from. */
  proposed: Readonly<{ by: Person; at: string }>;
  /** The corrections the rule rests on, newest first. */
  origin: readonly RuleOrigin[];
  /** The most recent human answers to the rule, at most 100, oldest first. */
  history: readonly RuleHistoryEntry[];
  /** Every human answer recorded for the rule, listed or not. */
  historyTotal: number;
  /** Whether older answers were left out of `history` by its bound. */
  historyTruncated: boolean;
  /**
   * The facts of an instruction PRISMA generated, so Clarity renders it in
   * the reader's language; the English `instruction` is what agents read.
   * Null for a member's own instruction and for the other kinds.
   */
  generatedInstruction: GeneratedInstruction | null;
}>;

/** A generated agent guidance: take the field from pieces of these categories. */
export type GeneratedInstruction = Readonly<{
  template: 'take_field_from_category';
  fieldKey: string;
  categories: readonly string[];
}>;

export type RuleOrigin = Readonly<{
  reviewId: string;
  caseId: string;
  orderReference: string;
  reasonCode: ReasonCode;
  recordedAt: string;
}>;

export type RuleHistoryEntry = Readonly<{
  decision: RuleDecision;
  /**
   * New decisions are recorded in Clarity as `human_channel`. Historical
   * agent-channel labels are client assertions, not independent approvals.
   */
  channel: RuleDecisionChannel;
  by: Person;
  at: string;
  /**
   * The rule that replaced this one, for a dismissal or disabling caused by
   * another rule: a newer correction of the same Case field, the confirmed
   * regression case of that Case field, or a newer version of the lineage.
   * Null for an answer given to this rule itself.
   */
  replacedBy: string | null;
}>;

/**
 * One question asked once about the suggested rules of a field: the facts a
 * person needs to answer without remembering anything. Clarity renders the
 * sentence from these facts in the reviewer's language.
 */
export type RuleQuestion = Readonly<{
  family: FormFamily;
  fieldKey: string;
  /** The suggested rules a confirmation activates, as listed in `rules`. */
  ruleIds: readonly string[];
  corrections: number;
  orderReferences: readonly string[];
  reasonCodes: readonly ReasonCode[];
  /** The one piece category PRISMA derived as the field's source, if any. */
  sourceCategory: string | null;
  postponedAt: string | null;
}>;

export type ImprovementRules = Readonly<{
  questions: readonly RuleQuestion[];
  /**
   * At most RULE_LIST_LIMIT rules: every suggestion still waiting for an
   * answer first, then the others by latest activity.
   */
  rules: readonly RuleView[];
  /** The rules of the reader's families stored for the Company. */
  total: number;
  /** Whether rules were left out of `rules` by the bound. */
  truncated: boolean;
}>;

export type ProposedRule = Readonly<{
  ruleId: string;
  lineageId: string;
  version: number;
  status: 'suggested';
}>;

export type RuleDecisionReceipt = Readonly<{
  decision: RuleDecision;
  /** Where the member gave the answer, as the rule history records it. */
  channel: RuleDecisionChannel;
  rules: readonly Readonly<{ ruleId: string; status: RuleStatus }>[];
}>;

/** The machine codes the human channel states with a 400 or 409. */
export type HumanChannelRefusal =
  | 'invalid_review'
  | 'field_not_reviewable'
  | 'not_acceptable'
  | 'reason_required'
  | 'replacement_required'
  | 'invalid_value'
  | 'invalid_apply'
  | 'invalid_decision'
  | 'invalid_provenance'
  | 'piece_not_declarable'
  | 'stale_draft'
  | 'draft_closed'
  | 'stale_case'
  | 'nothing_to_apply'
  | 'first_record_needed'
  | 'native_refused'
  | 'invalid_rule'
  | 'invalid_sources'
  | 'rule_state_changed'
  | 'newer_version_active'
  | 'idempotency_conflict'
  | 'invalid_idempotency_key'
  // The rule questions of the agent channel, under the same rules.
  | 'invalid_query'
  | 'invalid_answer'
  | 'question_changed';

/* ---------------------------------------------------------------------------
 * Command and receipt decoders. Exact keys only; anything else is refused.
 * ------------------------------------------------------------------------- */

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const FIELD_KEY = /^[a-zA-Z][a-zA-Z0-9]{0,63}$/u;
const MAX_REVISION = 2147483646;
// PostgreSQL stores neither NUL nor a lone UTF-16 surrogate, in text or jsonb.
// eslint-disable-next-line no-control-regex -- NUL is the character refused
const UNSTORABLE = /[\u0000\p{Cs}]/u;

/** A string PostgreSQL stores exactly as sent: no NUL, no unpaired surrogate. */
function storable(value: string): boolean {
  return !UNSTORABLE.test(value);
}

function entries(
  value: unknown,
  required: readonly string[],
  optional: readonly string[] = [],
): Map<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const map = new Map(Object.entries(value));
  for (const key of map.keys())
    if (!required.includes(key) && !optional.includes(key)) return null;
  return required.every((key) => map.has(key)) ? map : null;
}

function revision(value: unknown): number | null {
  return typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 1 &&
    value <= MAX_REVISION
    ? value
    : null;
}

function uuid(value: unknown): string | null {
  return typeof value === 'string' && UUID.test(value.toLowerCase())
    ? value.toLowerCase()
    : null;
}

function member<T extends string>(
  values: readonly T[],
  value: unknown,
): T | null {
  return values.find((entry) => entry === value) ?? null;
}

export type ReviewCommand = Readonly<{
  expectedRevision: number;
  fieldKey: string;
  scope: ReviewScope;
  note: string | null;
}> &
  (
    | Readonly<{ decision: 'accept' }>
    | Readonly<{ decision: 'reject'; reasonCode: ReasonCode | null }>
    | Readonly<{
        decision: 'correct';
        reasonCode: ReasonCode | null;
        replacementValue: string | null;
      }>
  );

/** A malformed review is `invalid_review`; missing reason or value are judged with the field. */
export function parseReviewCommand(body: unknown): ReviewCommand | null {
  const map = entries(
    body,
    ['expectedRevision', 'fieldKey', 'decision', 'scope'],
    ['replacementValue', 'reasonCode', 'note'],
  );
  if (!map) return null;
  const expectedRevision = revision(map.get('expectedRevision'));
  const fieldKey = map.get('fieldKey');
  const decision = member(REVIEW_DECISIONS, map.get('decision'));
  const scope = member(REVIEW_SCOPES, map.get('scope'));
  const note = map.get('note');
  const reason = map.get('reasonCode');
  const replacement = map.get('replacementValue');
  if (
    expectedRevision === null ||
    typeof fieldKey !== 'string' ||
    !FIELD_KEY.test(fieldKey) ||
    decision === null ||
    scope === null ||
    (note !== undefined &&
      (typeof note !== 'string' ||
        note.trim().length === 0 ||
        note.length > 2000 ||
        !storable(note)))
  )
    return null;
  const reasonCode = reason === undefined ? null : member(REASON_CODES, reason);
  if (reason !== undefined && reasonCode === null) return null;
  if (
    replacement !== undefined &&
    (typeof replacement !== 'string' ||
      replacement.length > 4000 ||
      !storable(replacement))
  )
    return null;
  const common = {
    expectedRevision,
    fieldKey,
    scope,
    note: typeof note === 'string' ? note.trim() : null,
  };
  switch (decision) {
    case 'accept':
      return reason === undefined &&
        replacement === undefined &&
        scope === 'case_exception'
        ? { ...common, decision }
        : null;
    case 'reject':
      return replacement === undefined
        ? { ...common, decision, reasonCode }
        : null;
    case 'correct':
      return {
        ...common,
        decision,
        reasonCode,
        replacementValue: typeof replacement === 'string' ? replacement : null,
      };
  }
}

export function parseApplyCommand(
  body: unknown,
): Readonly<{ expectedRevision: number }> | null {
  const map = entries(body, ['expectedRevision']);
  const expectedRevision = map ? revision(map.get('expectedRevision')) : null;
  return expectedRevision === null ? null : { expectedRevision };
}

export type RuleProposal = Readonly<{
  kind: RuleKind;
  family: FormFamily;
  fieldKey: string;
  parameters: unknown;
  instruction: string | null;
  severity: RuleSeverity | null;
  sourceReviewIds: readonly string[];
  lineageId: string | null;
}>;

/** The proposal's shape; parameters are decoded by `parseRuleParameters` with the kind. */
export function parseRuleProposal(body: unknown): RuleProposal | null {
  const map = entries(
    body,
    ['kind', 'family', 'fieldKey', 'parameters', 'sourceReviewIds'],
    ['instruction', 'severity', 'lineageId'],
  );
  if (!map) return null;
  const kind = member(RULE_KINDS, map.get('kind'));
  const family = member(FORM_FAMILIES, map.get('family'));
  const fieldKey = map.get('fieldKey');
  const sources = map.get('sourceReviewIds');
  const instruction = map.get('instruction');
  const severityValue = map.get('severity');
  const lineageValue = map.get('lineageId');
  if (
    kind === null ||
    family === null ||
    typeof fieldKey !== 'string' ||
    !FIELD_KEY.test(fieldKey) ||
    !Array.isArray(sources) ||
    sources.length < 1 ||
    sources.length > 50
  )
    return null;
  const sourceReviewIds: string[] = [];
  for (const source of sources) {
    const id = uuid(source);
    if (id === null) return null;
    sourceReviewIds.push(id);
  }
  if (new Set(sourceReviewIds).size !== sourceReviewIds.length) return null;
  const severity =
    severityValue === undefined ? null : member(RULE_SEVERITIES, severityValue);
  if ((kind === 'automatic_check') !== (severity !== null)) return null;
  if (
    kind === 'agent_guidance'
      ? typeof instruction !== 'string' ||
        instruction.trim().length === 0 ||
        instruction.trim().length > 600 ||
        !storable(instruction)
      : instruction !== undefined
  )
    return null;
  const lineageId = lineageValue === undefined ? null : uuid(lineageValue);
  if (lineageValue !== undefined && lineageId === null) return null;
  return {
    kind,
    family,
    fieldKey,
    parameters: map.get('parameters'),
    instruction: typeof instruction === 'string' ? instruction.trim() : null,
    severity,
    sourceReviewIds,
    lineageId,
  };
}

export type RuleDecisionCommand = Readonly<{
  decision: RuleDecision;
  ruleIds: readonly string[];
  /** A displayed revision per rule, supplied by Clarity. */
  expectedRevisions?: Readonly<Record<string, string>>;
}>;

/** The most rules one answer decides; a question never groups more. */
export const RULE_DECISION_LIMIT = 20;

/** One answer for 1 to 20 distinct rules, as a question groups them. */
export function parseRuleDecision(body: unknown): RuleDecisionCommand | null {
  const map = entries(body, ['decision', 'ruleIds'], ['expectedRevisions']);
  if (!map) return null;
  const decision = member(RULE_DECISIONS, map.get('decision'));
  const listed = map.get('ruleIds');
  if (
    decision === null ||
    !Array.isArray(listed) ||
    listed.length < 1 ||
    listed.length > RULE_DECISION_LIMIT
  )
    return null;
  const ruleIds: string[] = [];
  for (const entry of listed) {
    const id = uuid(entry);
    if (id === null || ruleIds.includes(id)) return null;
    ruleIds.push(id);
  }
  if (!map.has('expectedRevisions')) return { decision, ruleIds };
  const expectedRevisions = entries(map.get('expectedRevisions'), ruleIds);
  if (expectedRevisions === null) return null;
  const versions: [string, string][] = [];
  for (const [id, value] of expectedRevisions) {
    if (typeof value !== 'string' || !/^[0-9a-f]{64}$/u.test(value))
      return null;
    versions.push([id, value]);
  }
  return { decision, ruleIds, expectedRevisions: Object.fromEntries(versions) };
}

/** Stored receipts, decoded on replay. */
export function reviewReceipt(value: unknown): ReviewReceipt | null {
  const map = entries(value, ['draftId', 'revision', 'reviewId']);
  if (!map) return null;
  const draftId = uuid(map.get('draftId'));
  const reviewId = uuid(map.get('reviewId'));
  const next = revision(map.get('revision'));
  return draftId && reviewId && next !== null
    ? { draftId, revision: next, reviewId }
    : null;
}

export function applyReceipt(value: unknown): ApplyReceipt | null {
  const map = entries(value, ['draftId', 'appliedCaseRevision']);
  if (!map) return null;
  const draftId = uuid(map.get('draftId'));
  const appliedCaseRevision = revision(map.get('appliedCaseRevision'));
  return draftId && appliedCaseRevision !== null
    ? { draftId, appliedCaseRevision }
    : null;
}

export function proposedRuleReceipt(value: unknown): ProposedRule | null {
  const map = entries(value, ['ruleId', 'lineageId', 'version', 'status']);
  if (!map) return null;
  const ruleId = uuid(map.get('ruleId'));
  const lineageId = uuid(map.get('lineageId'));
  const version = revision(map.get('version'));
  return ruleId &&
    lineageId &&
    version !== null &&
    map.get('status') === 'suggested'
    ? { ruleId, lineageId, version, status: 'suggested' }
    : null;
}

export function ruleDecisionReceipt(
  value: unknown,
): RuleDecisionReceipt | null {
  const map = entries(value, ['decision', 'channel', 'rules']);
  if (!map) return null;
  const decision = member(RULE_DECISIONS, map.get('decision'));
  const channel = member(RULE_DECISION_CHANNELS, map.get('channel'));
  const listed = map.get('rules');
  if (decision === null || channel === null || !Array.isArray(listed))
    return null;
  const rules: { ruleId: string; status: RuleStatus }[] = [];
  for (const entry of listed) {
    const rule = entries(entry, ['ruleId', 'status']);
    const ruleId = rule ? uuid(rule.get('ruleId')) : null;
    const status = rule ? member(RULE_STATUSES, rule.get('status')) : null;
    if (ruleId === null || status === null) return null;
    rules.push({ ruleId, status });
  }
  return { decision, channel, rules };
}

const SHA256 = /^[a-f0-9]{64}$/u;

export type ProvenanceCommand = Readonly<{
  kind: DeclaredProvenance;
  originalSha256: string | null;
  note: string | null;
}>;

/**
 * A provenance declaration: the original's SHA-256 only for a technical copy,
 * and a technical copy states its reason (PRD §6.1).
 */
export function parseProvenanceCommand(
  body: unknown,
): ProvenanceCommand | null {
  const map = entries(body, ['kind'], ['originalSha256', 'note']);
  if (!map) return null;
  const kind = member(DECLARED_PROVENANCES, map.get('kind'));
  const original = map.get('originalSha256');
  const note = map.get('note');
  if (kind === null) return null;
  if (
    original !== undefined &&
    (kind !== 'declared_technical_copy' ||
      typeof original !== 'string' ||
      !SHA256.test(original.toLowerCase()))
  )
    return null;
  if (
    note !== undefined &&
    (typeof note !== 'string' ||
      note.trim().length === 0 ||
      note.trim().length > 500 ||
      !storable(note))
  )
    return null;
  if (kind === 'declared_technical_copy' && note === undefined) return null;
  return {
    kind,
    originalSha256:
      typeof original === 'string' ? original.toLowerCase() : null,
    note: typeof note === 'string' ? note.trim() : null,
  };
}
