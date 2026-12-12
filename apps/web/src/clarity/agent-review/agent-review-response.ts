/**
 * The human channel of agent audit assistance, as the contract note "Human
 * channel shapes" states it. Each reader proves exactly the fields this
 * screen consumes and throws on anything else, so a malformed or unknown
 * response is withheld rather than shown.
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

const DECISIONS = ['accept', 'reject', 'correct'] as const;
export type ReviewDecision = (typeof DECISIONS)[number];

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
const RULE_STATUSES = ['suggested', 'active', 'disabled', 'dismissed'] as const;
export type RuleStatus = (typeof RULE_STATUSES)[number];

export const RULE_DECISIONS = [
  'confirm',
  'postpone',
  'dismiss',
  'disable',
  'enable',
] as const;
export type RuleDecision = (typeof RULE_DECISIONS)[number];

/**
 * New decisions are recorded in Clarity. Agent channel values describe
 * historical assertions, not verified human decisions.
 */
const DECISION_CHANNELS = [
  'human_channel',
  'agent_elicited',
  'agent_relayed',
] as const;
export type DecisionChannel = (typeof DECISION_CHANNELS)[number];

export const RULE_SEVERITIES = ['block', 'flag'] as const;
export type RuleSeverity = (typeof RULE_SEVERITIES)[number];

const LIMIT = 'Invalid agent review response';

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error(LIMIT);
  return Object.fromEntries(Object.entries(value));
}

function text(value: unknown, maximum = 20_000): string {
  if (typeof value !== 'string' || value.length > maximum)
    throw new Error(LIMIT);
  return value;
}

function filled(value: unknown, maximum = 2_000): string {
  const result = text(value, maximum);
  if (!result.trim()) throw new Error(LIMIT);
  return result;
}

function optionalText(value: unknown, maximum = 20_000): string | null {
  return value === null ? null : text(value, maximum);
}

function identifier(value: unknown): string {
  const result = text(value, 36);
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(
      result,
    )
  )
    throw new Error(LIMIT);
  return result;
}

function revision(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw new Error(LIMIT);
  return value;
}

function instant(value: unknown): string {
  const result = filled(value, 40);
  if (Number.isNaN(Date.parse(result))) throw new Error(LIMIT);
  return result;
}

function list(value: unknown, maximum: number): unknown[] {
  if (!Array.isArray(value) || value.length > maximum) throw new Error(LIMIT);
  return value;
}

function bool(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new Error(LIMIT);
  return value;
}

function choice<T extends string>(value: unknown, choices: readonly T[]): T {
  const found = choices.find((entry) => entry === value);
  if (found === undefined) throw new Error(LIMIT);
  return found;
}

export type Person = Readonly<{ membershipId: string; displayName: string }>;

function person(value: unknown): Person {
  const x = record(value);
  return {
    membershipId: identifier(x.membershipId),
    displayName: filled(x.displayName, 300),
  };
}

function act(value: unknown): Readonly<{ by: Person; at: string }> | null {
  if (value === null) return null;
  const x = record(value);
  return { by: person(x.by), at: instant(x.at) };
}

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
const ORIGINS = ['received', 'generated'] as const;
export type PieceOrigin = (typeof ORIGINS)[number];
const APPROVALS = ['official', 'draft', 'superseded'] as const;
export type PieceApproval = (typeof APPROVALS)[number];

/** What PRISMA knows of a piece: never inferred, declared by a person or the native version status. */
export type PieceStanding = Readonly<{
  sha256: string | null;
  provenance: PieceProvenance;
  origin: PieceOrigin;
  approval: PieceApproval;
}>;

function standing(x: Record<string, unknown>): PieceStanding {
  const provenance = choice(x.provenance, PIECE_PROVENANCES);
  const origin = choice(x.origin, ORIGINS);
  // Origin follows the declaration: generated only when declared generated.
  if ((origin === 'generated') !== (provenance === 'declared_generated'))
    throw new Error(LIMIT);
  return {
    sha256: x.sha256 === null ? null : hash(x.sha256),
    provenance,
    origin,
    approval: choice(x.approval, APPROVALS),
  };
}

/**
 * The part of a cited passage shown around its quote: `text` is the whole
 * passage from `start` to `end`, and `truncated` says the whole is longer.
 * The hash stays the whole passage's.
 */
export type PassageWindow = Readonly<{
  text: string;
  sha256: string;
  start: number;
  end: number;
  truncated: boolean;
}>;

function passageWindow(value: unknown): PassageWindow {
  const x = record(value);
  const shown = text(x.text, 200_000);
  const start = revision(x.start);
  const end = revision(x.end);
  const truncated = bool(x.truncated);
  // The window is exactly its text; a window from the start to the end of
  // the whole passage is no excerpt.
  if (end - start !== shown.length || (!truncated && start !== 0))
    throw new Error(LIMIT);
  return { text: shown, sha256: hash(x.sha256), start, end, truncated };
}

export type Citation = PieceStanding &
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

function citation(value: unknown): Citation {
  const x = record(value);
  const original = x.original === null ? null : record(x.original);
  return {
    pieceId: identifier(x.pieceId),
    documentTitle: filled(x.documentTitle, 500),
    category: filled(x.category, 200),
    ...standing(x),
    locator: filled(x.locator, 200),
    quote: filled(x.quote, 4_000),
    passage: x.passage === null ? null : passageWindow(x.passage),
    original: original && {
      documentId: identifier(original.documentId),
      versionId: identifier(original.versionId),
      representationId: identifier(original.representationId),
      fileName: filled(original.fileName, 255),
    },
  };
}

function hash(value: unknown): string {
  const result = text(value, 64);
  if (!/^[a-f0-9]{64}$/u.test(result)) throw new Error(LIMIT);
  return result;
}

export type Review = Readonly<{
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

function review(value: unknown): Review {
  const x = record(value);
  const decision = choice(x.decision, DECISIONS);
  const replacementValue = optionalText(x.replacementValue, 4_000);
  const reasonCode =
    x.reasonCode === null ? null : choice(x.reasonCode, REASON_CODES);
  // A decision states exactly what its kind needs, as the server records it.
  if (
    (decision === 'correct') !== (replacementValue !== null) ||
    (decision === 'accept') !== (reasonCode === null)
  )
    throw new Error(LIMIT);
  return {
    reviewId: identifier(x.reviewId),
    draftRevision: revision(x.draftRevision),
    decision,
    replacementValue,
    reasonCode,
    scope: choice(x.scope, REVIEW_SCOPES),
    note: optionalText(x.note, 2_000),
    actor: person(x.actor),
    recordedAt: instant(x.recordedAt),
  };
}

export type FieldRule = Readonly<{
  ruleId: string;
  lineageId: string;
  version: number;
  kind: RuleKind;
  effect: 'violation' | 'flag';
}>;

function fieldRule(value: unknown): FieldRule {
  const x = record(value);
  return {
    ruleId: identifier(x.ruleId),
    lineageId: identifier(x.lineageId),
    version: revision(x.version),
    kind: choice(x.kind, RULE_KINDS),
    effect: choice(x.effect, ['violation', 'flag'] as const),
  };
}

/**
 * The longest current value the server can show, computed from the native
 * limits. Its longest form is the application's site list: at most 20 sites,
 * each a 500-character address and a 500-character activity, shown one per
 * line as "address — activity" (`nativeFieldValues` in the API's form
 * models; `applicationFacts` in its certification validation). Every other
 * field is shorter: a text of at most 4000 characters, 19 food chain
 * subcategories, 5 languages of 40 characters, or an approval line of two
 * 200-character names and a date.
 */
const NATIVE_SITES = {
  count: 20,
  address: 500,
  activity: 500,
  separator: ' — ',
  lineBreak: '\n',
} as const;
export const CURRENT_VALUE_MAXIMUM =
  NATIVE_SITES.count *
    (NATIVE_SITES.address +
      NATIVE_SITES.separator.length +
      NATIVE_SITES.activity) +
  (NATIVE_SITES.count - 1) * NATIVE_SITES.lineBreak.length;

export type DraftField = Readonly<{
  key: string;
  labelKey: string;
  evidence: 'cited' | 'human';
  status: 'proposed' | 'to_complete';
  proposedValue: string | null;
  currentValue: string | null;
  outcome: 'accepted' | 'flagged' | 'rejected';
  codes: readonly string[];
  rules: readonly FieldRule[];
  rationale: string | null;
  citations: readonly Citation[];
  reviews: readonly Review[];
}>;

function field(value: unknown): DraftField {
  const x = record(value);
  const status = choice(x.status, ['proposed', 'to_complete'] as const);
  const outcome = choice(x.outcome, [
    'accepted',
    'flagged',
    'rejected',
  ] as const);
  const proposedValue = optionalText(x.proposedValue, 4_000);
  // A rejected or empty proposal never reaches review as a value.
  if (
    proposedValue !== null &&
    (status === 'to_complete' || outcome === 'rejected')
  )
    throw new Error(LIMIT);
  return {
    key: filled(x.key, 100),
    labelKey: filled(x.labelKey, 200),
    evidence: choice(x.evidence, ['cited', 'human'] as const),
    status,
    proposedValue,
    currentValue: optionalText(x.currentValue, CURRENT_VALUE_MAXIMUM),
    outcome,
    codes: list(x.codes, 40).map((code) => filled(code, 200)),
    rules: list(x.rules, 50).map(fieldRule),
    rationale: optionalText(x.rationale, 2_000),
    citations: list(x.citations, 10).map(citation),
    reviews: list(x.reviews, 500).map(review),
  };
}

/** When, by whom and as which Case revision a draft's values were applied. */
export type DraftApplication = Readonly<{
  caseRevision: number;
  at: string;
  by: Person;
}>;

/**
 * A draft whose status says what it holds: only an applied draft carries its
 * application, and a draft in review or superseded never does.
 */
export type Draft = Readonly<{
  draftId: string;
  family: FormFamily;
  modelVersion: string;
  revision: number;
  createdAt: string;
  declaredClient: string | null;
  declaredModel: string | null;
  ruleSetFingerprint: string;
  caseRevision: number;
  currentCaseRevision: number;
  nativeStep: NativeStep;
  wordReviewExportAvailable: boolean;
  reviewPackAvailable: boolean;
  fields: readonly DraftField[];
}> &
  (
    | Readonly<{ status: 'in_review' | 'superseded'; applied: null }>
    | Readonly<{ status: 'applied'; applied: DraftApplication }>
  );

const NATIVE_STEP_STATES = ['not_recorded', 'recorded', 'validated'] as const;
export type NativeStepState = (typeof NATIVE_STEP_STATES)[number];
const VALIDATION_ACTS = [
  'application_review_accepted',
  'stage_report_certification_body_approval',
  'certificate_draft_approved',
  'no_validation_act',
] as const;
export type ValidationAct = (typeof VALIDATION_ACTS)[number];
/** The live native step: applying a draft only ever records it. */
export type NativeStep = Readonly<{
  state: NativeStepState;
  validationAct: ValidationAct;
}>;

function nativeStep(value: unknown): NativeStep {
  const x = record(value);
  const state = choice(x.state, NATIVE_STEP_STATES);
  const validationAct = choice(x.validationAct, VALIDATION_ACTS);
  // A step without a validation act can be recorded, never validated.
  if (state === 'validated' && validationAct === 'no_validation_act')
    throw new Error(LIMIT);
  return { state, validationAct };
}

function draft(value: unknown): Draft {
  const x = record(value);
  const status = choice(x.status, [
    'in_review',
    'applied',
    'superseded',
  ] as const);
  const common = {
    draftId: identifier(x.draftId),
    family: choice(x.family, FORM_FAMILIES),
    modelVersion: filled(x.modelVersion, 200),
    revision: revision(x.revision),
    createdAt: instant(x.createdAt),
    declaredClient: optionalText(x.declaredClient, 64),
    declaredModel: optionalText(x.declaredModel, 64),
    ruleSetFingerprint: filled(x.ruleSetFingerprint, 200),
    caseRevision: revision(x.caseRevision),
    currentCaseRevision: revision(x.currentCaseRevision),
    nativeStep: nativeStep(x.nativeStep),
    wordReviewExportAvailable: x.wordReviewExportAvailable === true,
    reviewPackAvailable: x.reviewPackAvailable === true,
    fields: list(x.fields, 100).map(field),
  };
  if (status !== 'applied') {
    if (x.applied !== null) throw new Error(LIMIT);
    return { ...common, status, applied: null };
  }
  const applied = record(x.applied);
  return {
    ...common,
    status,
    applied: {
      caseRevision: revision(applied.caseRevision),
      at: instant(applied.at),
      by: person(applied.by),
    },
  };
}

/**
 * One listed draft: read whole, or withheld whole when any of its fields
 * breaks the contract, so one bad stored draft never hides the others.
 */
export type DraftEntry =
  | Readonly<{ readable: true; draft: Draft }>
  | Readonly<{ readable: false; draftId: string | null }>;

export type CaseDrafts = Readonly<{
  caseId: string;
  currentCaseRevision: number;
  drafts: readonly DraftEntry[];
}>;

/** A withheld entry's identifier, only when it is itself a valid identifier. */
function withheldId(value: unknown, key: string): string | null {
  try {
    return identifier(record(value)[key]);
  } catch {
    return null;
  }
}

function draftEntry(value: unknown): DraftEntry {
  try {
    return { readable: true, draft: draft(value) };
  } catch {
    return { readable: false, draftId: withheldId(value, 'draftId') };
  }
}

export function caseDrafts(value: unknown): CaseDrafts {
  const x = record(value);
  return {
    caseId: identifier(x.caseId),
    currentCaseRevision: revision(x.currentCaseRevision),
    drafts: list(x.drafts, 50).map(draftEntry),
  };
}

export function reviewReceipt(value: unknown): Readonly<{
  draftId: string;
  revision: number;
}> {
  const x = record(value);
  return { draftId: identifier(x.draftId), revision: revision(x.revision) };
}

export function applyReceipt(value: unknown): Readonly<{
  draftId: string;
  appliedCaseRevision: number;
}> {
  const x = record(value);
  return {
    draftId: identifier(x.draftId),
    appliedCaseRevision: revision(x.appliedCaseRevision),
  };
}

export type ProvenanceDeclaration = Readonly<{
  declarationId: string;
  kind: DeclaredProvenance;
  originalSha256: string | null;
  note: string | null;
  actor: Person;
  recordedAt: string;
}>;

function declaration(value: unknown): ProvenanceDeclaration {
  const x = record(value);
  const kind = choice(x.kind, DECLARED_PROVENANCES);
  const originalSha256 =
    x.originalSha256 === null ? null : hash(x.originalSha256);
  if (originalSha256 !== null && kind !== 'declared_technical_copy')
    throw new Error(LIMIT);
  return {
    declarationId: identifier(x.declarationId),
    kind,
    originalSha256,
    note: optionalText(x.note, 500),
    actor: person(x.actor),
    recordedAt: instant(x.recordedAt),
  };
}

export const PIECE_READING_STATES = [
  'pending',
  'readable',
  'partial',
  'unreadable',
  'failed',
  'not_evaluated',
] as const;
/** How PRISMA read a piece; anything but readable leaves its content unknown. */
export type PieceReadingState = (typeof PIECE_READING_STATES)[number];

export type Piece = PieceStanding &
  Readonly<{
    pieceId: string;
    documentTitle: string;
    category: string;
    versionNumber: number;
    kind: 'pdf' | 'docx' | null;
    state: PieceReadingState;
    unitsTotal: number;
    unitsReadable: number;
    declarations: readonly ProvenanceDeclaration[];
  }>;

/** The most pieces the server lists for one dossier, as its agent channel does. */
const MAXIMUM_PIECES = 1_000;

export type CasePieces = Readonly<{
  caseId: string;
  originalsEstablished: boolean;
  canDeclare: boolean;
  pieces: readonly Piece[];
}>;

export function casePieces(value: unknown): CasePieces {
  const x = record(value);
  return {
    caseId: identifier(x.caseId),
    originalsEstablished: bool(x.originalsEstablished),
    canDeclare: bool(x.canDeclare),
    pieces: list(x.pieces, MAXIMUM_PIECES).map((entry) => {
      const piece = record(entry);
      const declarations = list(piece.declarations, 20).map(declaration);
      const parsed = {
        pieceId: identifier(piece.pieceId),
        documentTitle: filled(piece.documentTitle, 500),
        category: filled(piece.category, 200),
        versionNumber: revision(piece.versionNumber),
        kind:
          piece.kind === null
            ? null
            : choice(piece.kind, ['pdf', 'docx'] as const),
        state: choice(piece.state, PIECE_READING_STATES),
        unitsTotal: revision(piece.unitsTotal),
        unitsReadable: revision(piece.unitsReadable),
        ...standing(piece),
        declarations,
      };
      if (parsed.unitsReadable > parsed.unitsTotal) throw new Error(LIMIT);
      // The latest declaration is the piece's provenance; none is as uploaded.
      if (parsed.provenance !== (declarations[0]?.kind ?? 'as_uploaded'))
        throw new Error(LIMIT);
      return parsed;
    }),
  };
}

export function provenanceReceipt(value: unknown): Readonly<{
  pieceId: string;
  provenance: DeclaredProvenance;
}> {
  const x = record(value);
  return {
    pieceId: identifier(x.pieceId),
    provenance: choice(x.provenance, DECLARED_PROVENANCES),
  };
}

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

function observation(value: unknown): Observation {
  const x = record(value);
  return {
    reviewId: identifier(x.reviewId),
    draftId: identifier(x.draftId),
    caseId: identifier(x.caseId),
    decision: choice(x.decision, ['reject', 'correct'] as const),
    scope: choice(x.scope, REVIEW_SCOPES),
    replacementValue: optionalText(x.replacementValue, 4_000),
    note: optionalText(x.note, 2_000),
    modelVersion: filled(x.modelVersion, 200),
    declaredClient: optionalText(x.declaredClient, 64),
    declaredModel: optionalText(x.declaredModel, 64),
    ruleSetFingerprint: filled(x.ruleSetFingerprint, 200),
    recordedAt: instant(x.recordedAt),
    actor: person(x.actor),
  };
}

export type ObservationGroup = Readonly<{
  family: FormFamily;
  fieldKey: string;
  reasonCode: ReasonCode;
  caseCount: number;
  reviewCount: number;
  recurring: boolean;
  markedRecurring: boolean;
  /** For a recurring group: whether PRISMA derived a source rule from it. */
  sourceRule: 'derived' | 'not_derived' | null;
  lastRecordedAt: string;
  observations: readonly Observation[];
}>;

export function observationGroups(value: unknown): readonly ObservationGroup[] {
  return list(record(value).groups, 500).map((entry) => {
    const x = record(entry);
    return {
      family: choice(x.family, FORM_FAMILIES),
      fieldKey: filled(x.fieldKey, 100),
      reasonCode: choice(x.reasonCode, REASON_CODES),
      caseCount: revision(x.caseCount),
      reviewCount: revision(x.reviewCount),
      recurring: bool(x.recurring),
      markedRecurring: bool(x.markedRecurring),
      sourceRule:
        x.sourceRule === null
          ? null
          : choice(x.sourceRule, ['derived', 'not_derived'] as const),
      lastRecordedAt: instant(x.lastRecordedAt),
      observations: list(x.observations, 20).map(observation),
    };
  });
}

export type RuleParameters =
  | Readonly<{ check: 'cite_piece_category'; categories: readonly string[] }>
  | Readonly<{ check: 'leave_empty_on_conflict' }>
  | Readonly<{
      check: 'match_native_field';
      family: FormFamily;
      fieldKey: string;
    }>
  | Readonly<{ preferPieceCategories: readonly string[] }>
  | Readonly<{ caseId: string; expectedValue: string }>
  | Readonly<{ caseId: string; expectedState: 'to_complete' }>;

/** A piece category as rules name it, never a title. */
export const PIECE_CATEGORY = /^(case|document):[a-z0-9_-]{1,60}$/u;

function categories(value: unknown): readonly string[] {
  return list(value, 20).map((entry) => {
    const category = filled(entry, 80);
    if (!PIECE_CATEGORY.test(category)) throw new Error(LIMIT);
    return category;
  });
}

function parameters(kind: RuleKind, value: unknown): RuleParameters {
  const x = record(value);
  switch (kind) {
    case 'automatic_check': {
      const check = choice(x.check, [
        'cite_piece_category',
        'leave_empty_on_conflict',
        'match_native_field',
      ] as const);
      if (check === 'cite_piece_category')
        return { check, categories: categories(x.categories) };
      if (check === 'match_native_field')
        return {
          check,
          family: choice(x.family, FORM_FAMILIES),
          fieldKey: filled(x.fieldKey, 64),
        };
      return { check };
    }
    case 'agent_guidance':
      return { preferPieceCategories: categories(x.preferPieceCategories) };
    case 'regression_case':
      return x.expectedState === undefined
        ? {
            caseId: identifier(x.caseId),
            expectedValue: filled(x.expectedValue, 4_000),
          }
        : {
            caseId: identifier(x.caseId),
            expectedState: choice(x.expectedState, ['to_complete'] as const),
          };
  }
  return unexpectedKind(kind);
}

export type Rule = Readonly<{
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
  /** Every human answer to the rule, oldest first. */
  history: readonly RuleHistoryEntry[];
  /** The facts of a guidance PRISMA generated, worded in the reader's language. */
  generatedInstruction: GeneratedInstruction | null;
}>;

/** A guidance PRISMA generated: take the field from these piece categories. */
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
  channel: DecisionChannel;
  by: Person;
  at: string;
  /** The rule whose activation gave this answer; null when given to this rule. */
  replacedBy: string | null;
}>;

/** One question PRISMA asks about the suggested rules of a field. */
export type RuleQuestion = Readonly<{
  family: FormFamily;
  fieldKey: string;
  /** The suggested rules one answer decides, all listed among the rules. */
  ruleIds: readonly string[];
  corrections: number;
  orderReferences: readonly string[];
  reasonCodes: readonly ReasonCode[];
  sourceCategory: string | null;
  postponedAt: string | null;
}>;

/**
 * The rules screen's lists. Each question and rule is read on its own: one
 * that breaks the contract is withheld whole, never hiding the others.
 */
export type ImprovementRules = Readonly<{
  questions: readonly RuleQuestion[];
  /** How many listed questions were withheld. */
  unreadableQuestions: number;
  rules: readonly Rule[];
  /** The withheld rules, by identifier when that is itself valid. */
  unreadableRules: readonly (string | null)[];
  /** The rules stored for the reader's families, listed or not. */
  total: number;
  /** Whether rules were left out of `rules` by the server's bound. */
  truncated: boolean;
}>;

/** The most suggested rules one question decides, as the server groups them. */
const QUESTION_RULE_LIMIT = 20;
/** The most stored corrections one rule rests on. */
const RULE_SOURCE_LIMIT = 100;

function rule(value: unknown): Rule {
  const x = record(value);
  const kind = choice(x.kind, RULE_KINDS);
  const proposed = act(x.proposed);
  if (
    proposed === null ||
    typeof x.decisionRevision !== 'string' ||
    !/^[0-9a-f]{64}$/u.test(x.decisionRevision)
  )
    throw new Error(LIMIT);
  return {
    ruleId: identifier(x.ruleId),
    lineageId: identifier(x.lineageId),
    version: revision(x.version),
    kind,
    family: choice(x.family, FORM_FAMILIES),
    fieldKey: filled(x.fieldKey, 100),
    parameters: parameters(kind, x.parameters),
    instruction: optionalText(x.instruction, 600),
    severity: x.severity === null ? null : choice(x.severity, RULE_SEVERITIES),
    status: choice(x.status, RULE_STATUSES),
    decisionRevision: x.decisionRevision,
    sourceReviewIds: list(x.sourceReviewIds, RULE_SOURCE_LIMIT).map(identifier),
    proposed,
    origin: list(x.origin, RULE_SOURCE_LIMIT).map((entry) => {
      const origin = record(entry);
      return {
        reviewId: identifier(origin.reviewId),
        caseId: identifier(origin.caseId),
        orderReference: filled(origin.orderReference, 200),
        reasonCode: choice(origin.reasonCode, REASON_CODES),
        recordedAt: instant(origin.recordedAt),
      };
    }),
    history: list(x.history, 1_000).map((entry) => {
      const answer = record(entry);
      return {
        decision: choice(answer.decision, RULE_DECISIONS),
        channel: choice(answer.channel, DECISION_CHANNELS),
        by: person(answer.by),
        at: instant(answer.at),
        replacedBy:
          answer.replacedBy === null ? null : identifier(answer.replacedBy),
      };
    }),
    generatedInstruction:
      x.generatedInstruction === null
        ? null
        : generatedInstruction(x.generatedInstruction),
  };
}

function generatedInstruction(value: unknown): GeneratedInstruction {
  const x = record(value);
  const found = categories(x.categories);
  if (found.length === 0) throw new Error(LIMIT);
  return {
    template: choice(x.template, ['take_field_from_category'] as const),
    fieldKey: filled(x.fieldKey, 100),
    categories: found,
  };
}

function question(value: unknown, rules: readonly Rule[]): RuleQuestion {
  const x = record(value);
  const ruleIds = list(x.ruleIds, QUESTION_RULE_LIMIT).map(identifier);
  // A question answers for suggested rules this screen shows, never others.
  if (
    ruleIds.length === 0 ||
    ruleIds.some(
      (id) =>
        !rules.some(
          (entry) => entry.ruleId === id && entry.status === 'suggested',
        ),
    )
  )
    throw new Error(LIMIT);
  const sourceCategory = optionalText(x.sourceCategory, 70);
  if (sourceCategory !== null && !PIECE_CATEGORY.test(sourceCategory))
    throw new Error(LIMIT);
  return {
    family: choice(x.family, FORM_FAMILIES),
    fieldKey: filled(x.fieldKey, 100),
    ruleIds,
    corrections: revision(x.corrections),
    // Every dossier behind the question: up to 20 rules of 100 corrections.
    orderReferences: list(
      x.orderReferences,
      QUESTION_RULE_LIMIT * RULE_SOURCE_LIMIT,
    ).map((entry) => filled(entry, 200)),
    reasonCodes: list(x.reasonCodes, REASON_CODES.length).map((entry) =>
      choice(entry, REASON_CODES),
    ),
    sourceCategory,
    postponedAt: x.postponedAt === null ? null : instant(x.postponedAt),
  };
}

export function improvementRules(value: unknown): ImprovementRules {
  const x = record(value);
  const rules: Rule[] = [];
  const unreadableRules: (string | null)[] = [];
  for (const entry of list(x.rules, 500)) {
    try {
      rules.push(rule(entry));
    } catch {
      unreadableRules.push(withheldId(entry, 'ruleId'));
    }
  }
  const listed = rules.length + unreadableRules.length;
  const total = revision(x.total);
  const truncated = bool(x.truncated);
  // The bound leaves rules out exactly when more are stored than listed.
  if (total < listed || truncated !== total > listed) throw new Error(LIMIT);
  // A question about a withheld rule is withheld too: no answer may decide
  // a rule the reader cannot see.
  const questions: RuleQuestion[] = [];
  let unreadableQuestions = 0;
  for (const entry of list(x.questions, 500)) {
    try {
      questions.push(question(entry, rules));
    } catch {
      unreadableQuestions += 1;
    }
  }
  return {
    questions,
    unreadableQuestions,
    rules,
    unreadableRules,
    total,
    truncated,
  };
}

export function ruleReceipt(value: unknown): Readonly<{ ruleId: string }> {
  return { ruleId: identifier(record(value).ruleId) };
}

/** The statuses one answer left its rules in. */
export function ruleDecisionReceipt(value: unknown): Readonly<{
  decision: RuleDecision;
  rules: readonly Readonly<{ ruleId: string; status: RuleStatus }>[];
}> {
  const x = record(value);
  return {
    decision: choice(x.decision, RULE_DECISIONS),
    rules: list(x.rules, 20).map((entry) => {
      const answered = record(entry);
      return {
        ruleId: identifier(answered.ruleId),
        status: choice(answered.status, RULE_STATUSES),
      };
    }),
  };
}

/** A reviewed value in the native command's own representation. */
export type NativeFormValue =
  string | number | readonly string[] | Readonly<{ used: true; name: string }>;

/** One value apply would write, for the person making the form's first record. */
export type PrefillField = Readonly<{
  key: string;
  /** The native record and property the value goes to. */
  target: Readonly<{ record: string; property: string }>;
  /** The value as the reviewer saw it. */
  value: string;
  nativeValue: NativeFormValue;
  decision: 'accept' | 'correct';
  proposedValue: string | null;
  reviewId: string;
  reviewedBy: Person;
  reviewedAt: string;
  citations: readonly Citation[];
}>;

/** The reviewed values of one draft for its native form; reading records nothing. */
export type DraftPrefill = Readonly<{
  draftId: string;
  caseId: string;
  family: FormFamily;
  status: 'in_review' | 'applied' | 'superseded';
  draftRevision: number;
  /** The Case revision the draft was made on. */
  caseRevision: number;
  currentCaseRevision: number;
  /** Whether the family's native record exists. */
  nativeRecorded: boolean;
  fields: readonly PrefillField[];
}>;

function nativeFormValue(value: unknown): NativeFormValue {
  if (typeof value === 'string') return text(value, CURRENT_VALUE_MAXIMUM);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(LIMIT);
    return value;
  }
  if (Array.isArray(value))
    return list(value, 100).map((entry) => filled(entry, 200));
  const x = record(value);
  if (x.used !== true) throw new Error(LIMIT);
  return { used: true, name: filled(x.name, 300) };
}

function prefillField(value: unknown): PrefillField {
  const x = record(value);
  const target = record(x.target);
  return {
    key: filled(x.key, 100),
    target: {
      record: filled(target.record, 100),
      property: filled(target.property, 100),
    },
    value: text(x.value, CURRENT_VALUE_MAXIMUM),
    nativeValue: nativeFormValue(x.nativeValue),
    decision: choice(x.decision, ['accept', 'correct'] as const),
    proposedValue: optionalText(x.proposedValue, CURRENT_VALUE_MAXIMUM),
    reviewId: identifier(x.reviewId),
    reviewedBy: person(x.reviewedBy),
    reviewedAt: instant(x.reviewedAt),
    citations: list(x.citations, 10).map(citation),
  };
}

export function draftPrefill(value: unknown): DraftPrefill {
  const x = record(value);
  if (x.format !== 'AGENT_DRAFT_PREFILL/1') throw new Error(LIMIT);
  return {
    draftId: identifier(x.draftId),
    caseId: identifier(x.caseId),
    family: choice(x.family, FORM_FAMILIES),
    status: choice(x.status, ['in_review', 'applied', 'superseded'] as const),
    draftRevision: revision(x.draftRevision),
    caseRevision: revision(x.caseRevision),
    currentCaseRevision: revision(x.currentCaseRevision),
    nativeRecorded: bool(x.nativeRecorded),
    fields: list(x.fields, 100).map(prefillField),
  };
}

/** The rule a `rule_violation:` or `rule_flag:` code names, if it is one. */
export function ruleCode(
  code: string,
):
  | Readonly<{ effect: 'violation' | 'flag'; ruleId: string; version: number }>
  | undefined {
  const match =
    /^rule_(violation|flag):([0-9a-f-]{36})\/v([1-9][0-9]{0,5})$/iu.exec(code);
  if (!match) return undefined;
  const [, effect, ruleId, version] = match;
  if (effect === undefined || ruleId === undefined || version === undefined)
    return undefined;
  return {
    effect: effect.toLowerCase() === 'flag' ? 'flag' : 'violation',
    ruleId,
    version: Number(version),
  };
}

function unexpectedKind(value: never): never {
  throw new Error(`Unexpected rule kind: ${String(value)}`);
}
