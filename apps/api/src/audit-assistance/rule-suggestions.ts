import { randomUUID } from 'node:crypto';
import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import type { ActorContext } from '../access/access.types.js';
import { SERVER_CLOCK, type ServerClock } from '../clock/server-clock.js';
import { advisoryTransactionLock } from '../command/idempotent-command.js';
import { DatabaseContext } from '../database/database-context.js';
import {
  auditDraftFieldReviews,
  auditFormDrafts,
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

type RuleKind = (typeof auditImprovementRules.$inferSelect)['kind'];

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
}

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
    const qualifying = await this.currentCorrections(actor, {
      companyId,
      family,
      fieldKey: field.key,
      reasonCode,
    });
    const recurring =
      review.scope === 'recurring' ||
      new Set(qualifying.map((entry) => entry.caseId)).size >= 2;
    const support = recurring
      ? qualifying
      : qualifying.filter((entry) => entry.id === review.id);
    const derived: DerivedRule[] = [];
    for (const source of support) {
      const regression = regressionOf(field, source);
      if (regression) derived.push(regression);
    }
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
    for (const rule of derived)
      await this.ensure(
        actor,
        { companyId, family, fieldKey: field.key },
        rule,
      );
  }

  /** The current reject or correct decision of each draft for this field and reason. */
  private async currentCorrections(
    actor: ActorContext,
    input: {
      companyId: string;
      family: AuditFormFamily;
      fieldKey: string;
      reasonCode: ReasonCode;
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
      .filter(
        (row) =>
          row.decision !== 'accept' && row.reasonCode === input.reasonCode,
      )
      .map((row) => ({
        id: row.id,
        caseId: row.caseId,
        decision: row.decision,
        replacementValue: row.replacementValue,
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

  /** Inserts the suggestion, or adds its corrections to the identical rule. */
  private async ensure(
    actor: ActorContext,
    target: { companyId: string; family: AuditFormFamily; fieldKey: string },
    rule: DerivedRule,
  ): Promise<void> {
    const existing = await this.database.connection
      .select()
      .from(auditImprovementRules)
      .where(
        and(
          eq(auditImprovementRules.workspaceId, actor.workspaceId),
          eq(auditImprovementRules.companyId, target.companyId),
          eq(auditImprovementRules.family, target.family),
          eq(auditImprovementRules.fieldKey, target.fieldKey),
          eq(auditImprovementRules.kind, rule.kind),
        ),
      )
      .for('update');
    const identity = stableJson(rule.parameters);
    const same = existing.find(
      (row) =>
        row.severity === rule.severity &&
        stableJson(
          parseRuleParameters(row.kind, row.parameters)?.parameters,
        ) === identity,
    );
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
      return;
    }
    await this.database.connection.insert(auditImprovementRules).values({
      id: randomUUID(),
      workspaceId: actor.workspaceId,
      companyId: target.companyId,
      lineageId: randomUUID(),
      version: 1,
      kind: rule.kind,
      family: target.family,
      fieldKey: target.fieldKey,
      parameters: rule.parameters,
      instruction: rule.instruction,
      severity: rule.severity,
      status: 'suggested',
      sourceReviewIds: [...rule.sourceReviewIds].slice(0, MAXIMUM_SOURCES),
      proposedBy: actor.workspaceMembershipId,
      proposedAt: this.clock.now(),
    });
  }
}

/** A correction's expected value, or a rejection's empty field, for its own Case. */
function regressionOf(
  field: FormField,
  source: SupportingReview,
): DerivedRule | null {
  if (source.decision === 'correct') {
    const expectedValue =
      source.replacementValue === null
        ? null
        : normalizeValue(field, source.replacementValue);
    if (expectedValue === null || expectedValue.length > field.maxLength)
      return null;
    return {
      kind: 'regression_case',
      parameters: { caseId: source.caseId, expectedValue },
      instruction: null,
      severity: null,
      sourceReviewIds: [source.id],
    };
  }
  return {
    kind: 'regression_case',
    parameters: { caseId: source.caseId, expectedState: 'to_complete' },
    instruction: null,
    severity: null,
    sourceReviewIds: [source.id],
  };
}
