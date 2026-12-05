import { randomUUID } from 'node:crypto';
import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { ActorContext } from '../access/access.types.js';
import { SERVER_CLOCK, type ServerClock } from '../clock/server-clock.js';
import { advisoryTransactionLock } from '../command/idempotent-command.js';
import { DatabaseContext } from '../database/database-context.js';
import {
  auditDraftFieldReviews,
  auditFormDrafts,
  auditImprovementRuleDecisions,
  auditImprovementRules,
} from '../database/schema/audit-assistance.js';
import type { CaseScope } from './audit-agent-scope.js';
import {
  AuditDossierPieces,
  pieceOrigin,
  type DossierView,
} from './dossier-pieces.js';
import { grounded, normalizeValue } from './draft-validation.js';
import type { AuditFormFamily, FormField } from './form-models.js';
import type {
  ReasonCode,
  ReviewDecision,
  ReviewScope,
} from './review-contract.js';
import { pieceCategoryText } from './review-export.js';
import { REVIEW_EXPORT_LABELS } from './review-export.labels.js';
import { parseRuleParameters } from './rule-parameters.js';

const REVIEW_SOURCE_LIMIT = 2000;
const MAXIMUM_SOURCES = 100;

/**
 * The English agent guidance PRISMA generates from a recurring correction
 * whose value one piece category writes; agents read it as generated.
 */
export function generatedGuidanceInstruction(
  fieldKey: string,
  category: string,
): string {
  const english = REVIEW_EXPORT_LABELS.en;
  return `Take ${english.field[fieldKey] ?? fieldKey} from ${pieceCategoryText(english, category)}; a recurring correction showed other sources were wrong.`;
}

type RuleRow = typeof auditImprovementRules.$inferSelect;
type RuleKind = RuleRow['kind'];

/** The field review just recorded, in the review's own transaction. */
export interface RecordedReview {
  id: string;
  caseId: string;
  decision: ReviewDecision;
  replacementValue: string | null;
  reasonCode: ReasonCode | null;
  scope: ReviewScope;
}

interface SupportingReview {
  id: string;
  caseId: string;
  decision: ReviewDecision;
  replacementValue: string | null;
  reasonCode: ReasonCode | null;
  recordedAt: Date;
}

type RuleTarget = Readonly<{
  companyId: string;
  family: AuditFormFamily;
  fieldKey: string;
}>;

interface DerivedRule {
  kind: RuleKind;
  parameters: object;
  instruction: string | null;
  severity: 'block' | 'flag' | null;
  sourceReviewIds: readonly string[];
}

/** Object keys in one order, so equal parameters compare equal whatever their storage order. */
function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, entry]) => `${JSON.stringify(key)}:${stableJson(entry)}`)
      .join(',')}}`;
  return JSON.stringify(value);
}

/**
 * Derives Improvement Rule suggestions from human corrections (agent audit
 * assistance PRD §10), deterministically and never from an agent. A correction
 * marked recurring, or the same family, field and reason corrected on two
 * Cases of the Company, suggests a regression case per Case and, when the
 * corrected value is written in pieces of exactly one category, a check and
 * guidance naming that category. Any other correction suggests only its own
 * regression case. An identical rule gains a supporting correction instead of
 * a duplicate. Every suggestion waits for one human confirmation.
 *
 * A regression case states the latest correction of its Case field: a newer
 * correction supersedes the older suggestion of that Case field, dismissed
 * with the rule that replaced it, and an active one stays until a person
 * confirms its replacement.
 */
@Injectable()
export class AuditRuleSuggestions {
  constructor(
    private readonly database: DatabaseContext,
    private readonly pieces: AuditDossierPieces,
    @Inject(SERVER_CLOCK) private readonly clock: ServerClock,
  ) {}

  async deriveWithinTransaction(
    actor: ActorContext,
    input: {
      scope: CaseScope;
      family: AuditFormFamily;
      field: FormField;
      review: RecordedReview;
    },
  ): Promise<void> {
    const { review, field, family, scope } = input;
    const reasonCode = review.reasonCode;
    if (review.decision === 'accept' || reasonCode === null) return;
    const companyId = scope.companyId;
    // One derivation at a time per field of the Company: no duplicate rule.
    await advisoryTransactionLock(this.database.connection, [
      'audit-improvement-field',
      actor.workspaceId,
      companyId,
      family,
      field.key,
    ]);
    const corrections = await this.currentCorrections(actor, {
      companyId,
      family,
      fieldKey: field.key,
    });
    const qualifying = corrections.filter(
      (entry) => entry.reasonCode === reasonCode,
    );
    const recurring =
      review.scope === 'recurring' ||
      new Set(qualifying.map((entry) => entry.caseId)).size >= 2;
    const support = recurring
      ? qualifying
      : qualifying.filter((entry) => entry.id === review.id);
    const target = { companyId, family, fieldKey: field.key };
    // One regression case per Case field, stating its latest correction.
    for (const caseId of new Set(support.map((entry) => entry.caseId))) {
      const latest = latestOfCase(corrections, caseId, review.id);
      const regression = latest ? regressionOf(field, latest) : null;
      if (regression) await this.ensureRegression(actor, target, regression);
    }
    const derived: DerivedRule[] = [];
    const value =
      review.decision === 'correct' && review.replacementValue !== null
        ? normalizeValue(field, review.replacementValue)
        : null;
    if (recurring && value !== null) {
      const category = await this.sourceCategory(actor, scope, field, value);
      if (category !== null) {
        const sourceReviewIds = support.map((entry) => entry.id);
        derived.push(
          {
            kind: 'automatic_check',
            parameters: {
              check: 'cite_piece_category',
              categories: [category],
            },
            instruction: null,
            severity: 'block',
            sourceReviewIds,
          },
          {
            kind: 'agent_guidance',
            parameters: { preferPieceCategories: [category] },
            instruction: generatedGuidanceInstruction(field.key, category),
            severity: null,
            sourceReviewIds,
          },
        );
      }
    }
    for (const rule of derived) await this.ensure(actor, target, rule);
  }

  /** The current decision of each draft for this field, when it rejects or corrects. */
  private async currentCorrections(
    actor: ActorContext,
    input: {
      companyId: string;
      family: AuditFormFamily;
      fieldKey: string;
    },
  ): Promise<SupportingReview[]> {
    const rows = await this.database.connection
      .select({
        id: auditDraftFieldReviews.id,
        draftId: auditDraftFieldReviews.draftId,
        draftRevision: auditDraftFieldReviews.draftRevision,
        decision: auditDraftFieldReviews.decision,
        replacementValue: auditDraftFieldReviews.replacementValue,
        reasonCode: auditDraftFieldReviews.reasonCode,
        recordedAt: auditDraftFieldReviews.recordedAt,
        caseId: auditFormDrafts.caseId,
      })
      .from(auditDraftFieldReviews)
      .innerJoin(
        auditFormDrafts,
        and(
          eq(auditFormDrafts.workspaceId, auditDraftFieldReviews.workspaceId),
          eq(auditFormDrafts.companyId, auditDraftFieldReviews.companyId),
          eq(auditFormDrafts.id, auditDraftFieldReviews.draftId),
        ),
      )
      .where(
        and(
          eq(auditDraftFieldReviews.workspaceId, actor.workspaceId),
          eq(auditDraftFieldReviews.companyId, input.companyId),
          eq(auditDraftFieldReviews.fieldKey, input.fieldKey),
          eq(auditFormDrafts.family, input.family),
        ),
      )
      .orderBy(desc(auditDraftFieldReviews.recordedAt))
      .limit(REVIEW_SOURCE_LIMIT);
    const current = new Map<string, (typeof rows)[number]>();
    for (const row of rows) {
      const known = current.get(row.draftId);
      if (!known || known.draftRevision < row.draftRevision)
        current.set(row.draftId, row);
    }
    return [...current.values()]
      .filter((row) => row.decision !== 'accept')
      .map((row) => ({
        id: row.id,
        caseId: row.caseId,
        decision: row.decision,
        replacementValue: row.replacementValue,
        reasonCode: row.reasonCode,
        recordedAt: row.recordedAt,
      }))
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  /**
   * The one category of the Case's received, readable pieces that write the
   * corrected value, compared as validation compares it; null when none or
   * several do, or when the reviewer cannot read the dossier.
   */
  private async sourceCategory(
    actor: ActorContext,
    scope: CaseScope,
    field: FormField,
    value: string,
  ): Promise<string | null> {
    let view: DossierView;
    try {
      view = await this.pieces.listWithinTransaction(actor, scope, false);
    } catch (error) {
      if (
        error instanceof ForbiddenException ||
        error instanceof NotFoundException
      )
        return null;
      throw error;
    }
    const categories = new Set<string>();
    for (const piece of view.pieces) {
      const reading = piece.reading;
      if (
        reading === null ||
        (reading.state !== 'readable' && reading.state !== 'partial') ||
        pieceOrigin(piece.provenance) !== 'received'
      )
        continue;
      const quotes = reading.passages.map((passage) => passage.text);
      if (grounded(field, value, quotes)) categories.add(piece.category);
    }
    const [only] = categories;
    return categories.size === 1 && only !== undefined ? only : null;
  }

  /** The field's rules of one kind, locked until the transaction ends. */
  private rulesOfKind(
    actor: ActorContext,
    target: RuleTarget,
    kind: RuleKind,
  ): Promise<RuleRow[]> {
    return this.database.connection
      .select()
      .from(auditImprovementRules)
      .where(
        and(
          eq(auditImprovementRules.workspaceId, actor.workspaceId),
          eq(auditImprovementRules.companyId, target.companyId),
          eq(auditImprovementRules.family, target.family),
          eq(auditImprovementRules.fieldKey, target.fieldKey),
          eq(auditImprovementRules.kind, kind),
        ),
      )
      .for('update');
  }

  /** Inserts the suggestion, or adds its corrections to the identical rule. */
  private async ensure(
    actor: ActorContext,
    target: RuleTarget,
    rule: DerivedRule,
  ): Promise<void> {
    const existing = await this.rulesOfKind(actor, target, rule.kind);
    await this.absorbOrInsert(actor, target, rule, identical(existing, rule));
  }

  /**
   * The Case field's regression case states this correction: the identical
   * rule gains it, unless another rule replaced that one, and otherwise a new
   * suggestion is made. The Case field's other suggestions are dismissed,
   * each recording the rule that replaced it; an active one stays until a
   * person confirms its replacement.
   */
  private async ensureRegression(
    actor: ActorContext,
    target: RuleTarget,
    rule: DerivedRule & { caseId: string },
  ): Promise<void> {
    const ofCase = (
      await this.rulesOfKind(actor, target, 'regression_case')
    ).filter((row) => regressionCaseOf(row) === rule.caseId);
    const replaced = await this.replacedWithinTransaction(
      actor,
      target.companyId,
      ofCase.map((row) => row.id),
    );
    const standing = await this.absorbOrInsert(
      actor,
      target,
      rule,
      identical(
        ofCase.filter((row) => !replaced.has(row.id)),
        rule,
      ),
    );
    const superseded = ofCase.filter(
      (row) => row.id !== standing && row.status === 'suggested',
    );
    if (!superseded.length) return;
    await this.database.connection
      .update(auditImprovementRules)
      .set({ status: 'dismissed' })
      .where(
        and(
          eq(auditImprovementRules.workspaceId, actor.workspaceId),
          eq(auditImprovementRules.companyId, target.companyId),
          inArray(
            auditImprovementRules.id,
            superseded.map((row) => row.id),
          ),
        ),
      );
    const now = this.clock.now();
    await this.database.connection.insert(auditImprovementRuleDecisions).values(
      superseded.map((row) => ({
        id: randomUUID(),
        workspaceId: actor.workspaceId,
        companyId: target.companyId,
        ruleId: row.id,
        decision: 'dismiss' as const,
        channel: 'human_channel' as const,
        actorMembershipId: actor.workspaceMembershipId,
        recordedAt: now,
        replacedByRuleId: standing,
      })),
    );
  }

  /** The rules whose latest answer records that another rule replaced them. */
  private async replacedWithinTransaction(
    actor: ActorContext,
    companyId: string,
    ruleIds: readonly string[],
  ): Promise<Set<string>> {
    if (!ruleIds.length) return new Set();
    const decisions = await this.database.connection
      .select({
        ruleId: auditImprovementRuleDecisions.ruleId,
        replacedByRuleId: auditImprovementRuleDecisions.replacedByRuleId,
      })
      .from(auditImprovementRuleDecisions)
      .where(
        and(
          eq(auditImprovementRuleDecisions.workspaceId, actor.workspaceId),
          eq(auditImprovementRuleDecisions.companyId, companyId),
          inArray(auditImprovementRuleDecisions.ruleId, [...ruleIds]),
        ),
      )
      .orderBy(asc(auditImprovementRuleDecisions.sequence));
    const latest = new Map<string, string | null>();
    for (const decision of decisions)
      latest.set(decision.ruleId, decision.replacedByRuleId);
    return new Set(
      [...latest].flatMap(([ruleId, by]) => (by === null ? [] : [ruleId])),
    );
  }

  /** The identical rule's id once it gains the corrections, or the new suggestion's. */
  private async absorbOrInsert(
    actor: ActorContext,
    target: RuleTarget,
    rule: DerivedRule,
    same: RuleRow | undefined,
  ): Promise<string> {
    if (same) {
      const added = rule.sourceReviewIds.filter(
        (id) => !same.sourceReviewIds.includes(id),
      );
      const sources = [...same.sourceReviewIds, ...added];
      if (added.length && sources.length <= MAXIMUM_SOURCES)
        await this.database.connection
          .update(auditImprovementRules)
          .set({ sourceReviewIds: sources })
          .where(
            and(
              eq(auditImprovementRules.workspaceId, actor.workspaceId),
              eq(auditImprovementRules.companyId, target.companyId),
              eq(auditImprovementRules.id, same.id),
            ),
          );
      return same.id;
    }
    const id = randomUUID();
    await this.database.connection.insert(auditImprovementRules).values({
      id,
      workspaceId: actor.workspaceId,
      companyId: target.companyId,
      lineageId: randomUUID(),
      version: 1,
      kind: rule.kind,
      family: target.family,
      fieldKey: target.fieldKey,
      parameters: rule.parameters,
      instruction: rule.instruction,
      instructionOrigin: generatedOrigin(rule),
      severity: rule.severity,
      status: 'suggested',
      sourceReviewIds: [...rule.sourceReviewIds].slice(0, MAXIMUM_SOURCES),
      proposedBy: actor.workspaceMembershipId,
      proposedAt: this.clock.now(),
    });
    return id;
  }
}

/**
 * The stored rule equal to the derived one: the same decoded parameters,
 * severity and instruction, so a guidance is never confused with another
 * that prefers the same categories for another reason.
 */
/** PRISMA wrote every instruction it derives. */
function generatedOrigin(rule: DerivedRule): 'generated' | null {
  return rule.instruction === null ? null : 'generated';
}

/** The rule identical to a derived one; a member's own instruction never is. */
function identical(
  existing: readonly RuleRow[],
  rule: DerivedRule,
): RuleRow | undefined {
  const identity = stableJson(rule.parameters);
  return existing.find(
    (row) =>
      row.severity === rule.severity &&
      row.instruction === rule.instruction &&
      row.instructionOrigin === generatedOrigin(rule) &&
      stableJson(parseRuleParameters(row.kind, row.parameters)?.parameters) ===
        identity,
  );
}

/** The Case a stored regression case names; null for any other rule. */
export function regressionCaseOf(
  row: Readonly<Pick<RuleRow, 'kind' | 'parameters'>>,
): string | null {
  const parsed = parseRuleParameters(row.kind, row.parameters);
  return parsed?.kind === 'regression_case' ? parsed.parameters.caseId : null;
}

/**
 * The latest correction of a Case field among the drafts' current decisions:
 * the review just recorded for its own Case, otherwise the most recent.
 */
function latestOfCase(
  corrections: readonly SupportingReview[],
  caseId: string,
  reviewId: string,
): SupportingReview | undefined {
  const ofCase = corrections.filter((entry) => entry.caseId === caseId);
  return (
    ofCase.find((entry) => entry.id === reviewId) ??
    [...ofCase].sort(
      (a, b) =>
        b.recordedAt.getTime() - a.recordedAt.getTime() ||
        b.id.localeCompare(a.id),
    )[0]
  );
}

/** A correction's expected value, or a rejection's empty field, for its own Case. */
function regressionOf(
  field: FormField,
  source: SupportingReview,
): (DerivedRule & { caseId: string }) | null {
  if (source.decision === 'correct') {
    const expectedValue =
      source.replacementValue === null
        ? null
        : normalizeValue(field, source.replacementValue);
    if (expectedValue === null || expectedValue.length > field.maxLength)
      return null;
    return {
      kind: 'regression_case',
      caseId: source.caseId,
      parameters: { caseId: source.caseId, expectedValue },
      instruction: null,
      severity: null,
      sourceReviewIds: [source.id],
    };
  }
  return {
    kind: 'regression_case',
    caseId: source.caseId,
    parameters: { caseId: source.caseId, expectedState: 'to_complete' },
    instruction: null,
    severity: null,
    sourceReviewIds: [source.id],
  };
}
