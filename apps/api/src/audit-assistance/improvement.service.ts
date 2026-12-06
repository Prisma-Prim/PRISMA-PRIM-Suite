import { randomUUID } from 'node:crypto';
import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, desc, eq, inArray, lte, ne, sql } from 'drizzle-orm';
import type { ActorContext } from '../access/access.types.js';
import { CompanyContextAuthorization } from '../access/company-context-authorization.js';
import { SERVER_CLOCK, type ServerClock } from '../clock/server-clock.js';
import {
  advisoryTransactionLock,
  commandFingerprint,
} from '../command/idempotent-command.js';
import { DatabaseContext } from '../database/database-context.js';
import {
  auditDraftFieldReviews,
  auditFormDrafts,
  auditImprovementRuleDecisions,
  auditImprovementRules,
} from '../database/schema/audit-assistance.js';
import { certificationCases } from '../database/schema/certification.js';
import { normalizeValue } from './draft-validation.js';
import {
  FAMILY_NATIVE_PERMISSION,
  currentFormModel,
  type AuditFormFamily,
} from './form-models.js';
import {
  improvementObservations,
  type ObservationSource,
} from './improvement-observations.js';
import { parseRuleParameters } from './rule-parameters.js';
import { regressionCaseOf } from './rule-suggestions.js';
import {
  REASON_CODES,
  RULE_DECISION_LIMIT,
  RULE_KINDS,
  parseRuleDecision,
  parseRuleProposal,
  proposedRuleReceipt,
  ruleDecisionReceipt,
  type GeneratedInstruction,
  type ImprovementRules,
  type ObservationGroups,
  type ProposedRule,
  type RuleDecision,
  type RuleDecisionChannel,
  type RuleDecisionCommand,
  type RuleDecisionReceipt,
  type RuleOrigin,
  type RuleProposal,
  type RuleQuestion,
  type RuleStatus,
  type RuleView,
} from './review-contract.js';
import { AuditAssistanceReceipts } from './review-receipts.js';
import { conflict, idempotencyKey, refused } from './review-http.js';
import { AuditDraftReviews } from './review.service.js';
import type { DeclaredAgentLabels } from './audit-agent-identity.js';
import {
  AGENT_QUESTION_LIMIT,
  parseQuestionQuery,
  parseRuleAnswer,
  ruleAnswers,
  ruleQuestionText,
  type AgentRuleQuestions,
} from './improvement-questions.js';
import { AuditAgentInteractions, InteractionTrace } from './interactions.js';

const OBSERVATION_SOURCE_LIMIT = 2000;
const RULE_LIST_LIMIT = 500;
/** The most recent answers listed per rule; Clarity reads at most 1000. */
const RULE_HISTORY_LIMIT = 100;

type RuleRow = typeof auditImprovementRules.$inferSelect;
type DecisionRow = typeof auditImprovementRuleDecisions.$inferSelect;

/** The status a rule must hold for a decision, and the status it leaves it in. */
const TRANSITIONS: Readonly<
  Record<RuleDecision, Readonly<{ from: RuleStatus; to: RuleStatus }>>
> = {
  confirm: { from: 'suggested', to: 'active' },
  postpone: { from: 'suggested', to: 'suggested' },
  dismiss: { from: 'suggested', to: 'dismissed' },
  disable: { from: 'active', to: 'disabled' },
  enable: { from: 'disabled', to: 'active' },
};

/**
 * The improvement loop of one Company (agent audit assistance PRD §10):
 * observations grouped from human decisions, and versioned rules PRISMA
 * suggests from them. Any member with the native authority of the rule's
 * family confirms a suggestion, the reviewer who made the correction
 * included, and may disable and re-enable a rule. Nothing crosses Companies.
 */
@Injectable()
export class AuditImprovement {
  constructor(
    private readonly database: DatabaseContext,
    private readonly authorization: CompanyContextAuthorization,
    private readonly reviews: AuditDraftReviews,
    private readonly receipts: AuditAssistanceReceipts,
    private readonly interactions: AuditAgentInteractions,
    @Inject(SERVER_CLOCK) private readonly clock: ServerClock,
  ) {}

  /**
   * The families of the actor's native authority (PRD §5): the members who
   * review and correct a family's drafts read its observations and rules and
   * answer its questions. No family refuses the whole improvement area.
   */
  private async familiesOfAuthority(
    actor: ActorContext,
    lock: boolean,
  ): Promise<{ companyId: string; families: AuditFormFamily[] }> {
    const { companyId } = await this.authorization.requirePermissions(actor, {
      permissions: ['certification.read'],
      lock,
    });
    const families = await this.reviews.authorizedFamiliesWithinTransaction(
      actor,
      lock,
    );
    if (!families.length) throw new ForbiddenException();
    return { companyId, families };
  }

  observations(actor: ActorContext): Promise<ObservationGroups> {
    return this.database.transaction(
      async () => {
        const { companyId, families } = await this.familiesOfAuthority(
          actor,
          false,
        );
        const rows: ObservationSource[] = await this.database.connection
          .select({
            reviewId: auditDraftFieldReviews.id,
            draftId: auditDraftFieldReviews.draftId,
            fieldKey: auditDraftFieldReviews.fieldKey,
            draftRevision: auditDraftFieldReviews.draftRevision,
            decision: auditDraftFieldReviews.decision,
            replacementValue: auditDraftFieldReviews.replacementValue,
            reasonCode: auditDraftFieldReviews.reasonCode,
            scope: auditDraftFieldReviews.scope,
            note: auditDraftFieldReviews.note,
            actorMembershipId: auditDraftFieldReviews.actorMembershipId,
            recordedAt: auditDraftFieldReviews.recordedAt,
            caseId: auditFormDrafts.caseId,
            family: auditFormDrafts.family,
            modelVersion: auditFormDrafts.modelVersion,
            declaredClient: auditFormDrafts.declaredClient,
            declaredModel: auditFormDrafts.declaredModel,
            ruleSetFingerprint: auditFormDrafts.ruleSetFingerprint,
          })
          .from(auditDraftFieldReviews)
          .innerJoin(
            auditFormDrafts,
            and(
              eq(
                auditFormDrafts.workspaceId,
                auditDraftFieldReviews.workspaceId,
              ),
              eq(auditFormDrafts.companyId, auditDraftFieldReviews.companyId),
              eq(auditFormDrafts.id, auditDraftFieldReviews.draftId),
            ),
          )
          .where(
            and(
              eq(auditDraftFieldReviews.workspaceId, actor.workspaceId),
              eq(auditDraftFieldReviews.companyId, companyId),
              inArray(auditFormDrafts.family, families),
            ),
          )
          .orderBy(
            desc(auditDraftFieldReviews.recordedAt),
            desc(auditDraftFieldReviews.id),
          )
          .limit(OBSERVATION_SOURCE_LIMIT);
        const checks = await this.database.connection
          .select({
            parameters: auditImprovementRules.parameters,
            sourceReviewIds: auditImprovementRules.sourceReviewIds,
          })
          .from(auditImprovementRules)
          .where(
            and(
              eq(auditImprovementRules.workspaceId, actor.workspaceId),
              eq(auditImprovementRules.companyId, companyId),
              eq(auditImprovementRules.kind, 'automatic_check'),
              inArray(auditImprovementRules.family, families),
            ),
          );
        // Corrections a source rule (a cited piece category) was derived from.
        const derived = new Set<string>();
        for (const check of checks) {
          const parsed = parseRuleParameters(
            'automatic_check',
            check.parameters,
          );
          if (
            parsed?.kind === 'automatic_check' &&
            parsed.parameters.check === 'cite_piece_category'
          )
            for (const id of check.sourceReviewIds) derived.add(id);
        }
        const person = await this.receipts.peopleWithinTransaction(
          actor,
          rows.map((row) => row.actorMembershipId),
        );
        return { groups: improvementObservations(rows, person, derived) };
      },
      { isolationLevel: 'repeatable read' },
    );
  }

  rules(actor: ActorContext): Promise<ImprovementRules> {
    return this.database.transaction(
      async () => {
        const { companyId, families } = await this.familiesOfAuthority(
          actor,
          false,
        );
        const scope = and(
          eq(auditImprovementRules.workspaceId, actor.workspaceId),
          eq(auditImprovementRules.companyId, companyId),
          inArray(auditImprovementRules.family, families),
        );
        // The bound never hides a suggestion still waiting for an answer:
        // those come first, then the others by latest activity.
        const lastActivity = sql`greatest(${auditImprovementRules.proposedAt}, (
          select max(${auditImprovementRuleDecisions.recordedAt})
          from ${auditImprovementRuleDecisions}
          where ${auditImprovementRuleDecisions.workspaceId} = ${auditImprovementRules.workspaceId}
            and ${auditImprovementRuleDecisions.companyId} = ${auditImprovementRules.companyId}
            and ${auditImprovementRuleDecisions.ruleId} = ${auditImprovementRules.id}
        ))`;
        const rows = await this.database.connection
          .select()
          .from(auditImprovementRules)
          .where(scope)
          .orderBy(
            desc(sql`${auditImprovementRules.status} = 'suggested'`),
            desc(lastActivity),
            asc(auditImprovementRules.lineageId),
            desc(auditImprovementRules.version),
          )
          .limit(RULE_LIST_LIMIT);
        const [stored] = await this.database.connection
          .select({ total: sql<number>`count(*)::int` })
          .from(auditImprovementRules)
          .where(scope);
        const total = stored?.total ?? rows.length;
        const ids = rows.map((row) => row.id);
        const answersOf = and(
          eq(auditImprovementRuleDecisions.workspaceId, actor.workspaceId),
          eq(auditImprovementRuleDecisions.companyId, companyId),
          inArray(auditImprovementRuleDecisions.ruleId, ids),
        );
        // Each rule lists its most recent answers only, however long it lived.
        const ranked = this.database.connection
          .select({
            id: auditImprovementRuleDecisions.id,
            recency:
              sql<number>`row_number() over (partition by ${auditImprovementRuleDecisions.ruleId} order by ${auditImprovementRuleDecisions.sequence} desc)`.as(
                'recency',
              ),
          })
          .from(auditImprovementRuleDecisions)
          .where(answersOf)
          .as('ranked_rule_decisions');
        const decisions: DecisionRow[] = ids.length
          ? await this.database.connection
              .select()
              .from(auditImprovementRuleDecisions)
              .where(
                and(
                  answersOf,
                  inArray(
                    auditImprovementRuleDecisions.id,
                    this.database.connection
                      .select({ id: ranked.id })
                      .from(ranked)
                      .where(lte(ranked.recency, RULE_HISTORY_LIMIT)),
                  ),
                ),
              )
              .orderBy(asc(auditImprovementRuleDecisions.sequence))
          : [];
        const answered = new Map(
          (ids.length
            ? await this.database.connection
                .select({
                  ruleId: auditImprovementRuleDecisions.ruleId,
                  total: sql<number>`count(*)::int`,
                })
                .from(auditImprovementRuleDecisions)
                .where(answersOf)
                .groupBy(auditImprovementRuleDecisions.ruleId)
            : []
          ).map((entry) => [entry.ruleId, entry.total]),
        );
        const origins = await this.originsWithinTransaction(
          actor,
          companyId,
          rows.flatMap((row) => row.sourceReviewIds),
        );
        const person = await this.receipts.peopleWithinTransaction(actor, [
          ...rows.map((row) => row.proposedBy),
          ...decisions.map((row) => row.actorMembershipId),
        ]);
        const history = new Map<string, DecisionRow[]>();
        for (const decision of decisions)
          history.set(decision.ruleId, [
            ...(history.get(decision.ruleId) ?? []),
            decision,
          ]);
        const activity = (row: RuleRow) =>
          Math.max(
            row.proposedAt.getTime(),
            ...(history.get(row.id) ?? []).map((entry) =>
              entry.recordedAt.getTime(),
            ),
          );
        const ordered = [...rows].sort(
          (a, b) =>
            activity(b) - activity(a) ||
            a.lineageId.localeCompare(b.lineageId) ||
            b.version - a.version,
        );
        const rules: RuleView[] = [];
        for (const row of ordered) {
          const parsed = parseRuleParameters(row.kind, row.parameters);
          // A stored rule outside the closed shapes is never shown or applied.
          if (parsed === null) continue;
          const listed = history.get(row.id) ?? [];
          const historyTotal = answered.get(row.id) ?? listed.length;
          rules.push({
            ruleId: row.id,
            lineageId: row.lineageId,
            version: row.version,
            kind: row.kind,
            family: row.family,
            fieldKey: row.fieldKey,
            parameters: parsed.parameters,
            instruction: row.instruction,
            severity: row.severity,
            status: row.status,
            sourceReviewIds: row.sourceReviewIds,
            proposed: {
              by: person(row.proposedBy),
              at: row.proposedAt.toISOString(),
            },
            origin: originOf(row, origins),
            history: listed.map((entry) => ({
              decision: entry.decision,
              channel: entry.channel,
              by: person(entry.actorMembershipId),
              at: entry.recordedAt.toISOString(),
              replacedBy: entry.replacedByRuleId,
            })),
            historyTotal,
            historyTruncated: historyTotal > listed.length,
            generatedInstruction: generatedInstructionOf(row, parsed),
          });
        }
        return {
          questions: questionsOf(rules, history),
          rules,
          total,
          truncated: total > rows.length,
        };
      },
      { isolationLevel: 'repeatable read' },
    );
  }

  /** The corrections named by rules, with the order reference of their Case. */
  private async originsWithinTransaction(
    actor: ActorContext,
    companyId: string,
    reviewIds: readonly string[],
  ): Promise<Map<string, RuleOrigin>> {
    const ids = [...new Set(reviewIds)];
    if (!ids.length) return new Map();
    const rows = await this.database.connection
      .select({
        reviewId: auditDraftFieldReviews.id,
        reasonCode: auditDraftFieldReviews.reasonCode,
        recordedAt: auditDraftFieldReviews.recordedAt,
        caseId: certificationCases.id,
        orderReference: certificationCases.orderReference,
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
      .innerJoin(
        certificationCases,
        and(
          eq(certificationCases.workspaceId, auditFormDrafts.workspaceId),
          eq(certificationCases.companyId, auditFormDrafts.companyId),
          eq(certificationCases.id, auditFormDrafts.caseId),
        ),
      )
      .where(
        and(
          eq(auditDraftFieldReviews.workspaceId, actor.workspaceId),
          eq(auditDraftFieldReviews.companyId, companyId),
          inArray(auditDraftFieldReviews.id, ids),
        ),
      );
    const origins = new Map<string, RuleOrigin>();
    for (const row of rows)
      if (row.reasonCode !== null)
        origins.set(row.reviewId, {
          reviewId: row.reviewId,
          caseId: row.caseId,
          orderReference: row.orderReference,
          reasonCode: row.reasonCode,
          recordedAt: row.recordedAt.toISOString(),
        });
    return origins;
  }

  /**
   * The questions of `rules`, for the agent channel: the same questions under
   * the same authority, each with its whole text in the requested language
   * and the three answers, at most AGENT_QUESTION_LIMIT; `ruleId` keeps only
   * the question that holds it.
   */
  agentQuestions(
    actor: ActorContext,
    labels: DeclaredAgentLabels,
    query: unknown,
  ): Promise<AgentRuleQuestions> {
    const trace = new InteractionTrace(actor, 'list_rule_questions', labels);
    return this.interactions.traced(trace, async () => {
      const parsed = parseQuestionQuery(query);
      if (parsed === null)
        throw refused(
          'invalid_query',
          'The questions accept only language=en, fr, ro or ru and a ruleId.',
        );
      const { language, ruleId } = parsed;
      if (ruleId !== null) trace.targets = { ruleId };
      const listed = await this.rules(actor);
      const byId = new Map(listed.rules.map((rule) => [rule.ruleId, rule]));
      const pending = listed.questions.filter(
        (question) => ruleId === null || question.ruleIds.includes(ruleId),
      );
      return {
        language,
        questions: pending.slice(0, AGENT_QUESTION_LIMIT).map((question) => ({
          ...question,
          text: ruleQuestionText(
            question,
            question.ruleIds.flatMap((id) => {
              const rule = byId.get(id);
              return rule ? [rule] : [];
            }),
            language,
          ),
          answers: ruleAnswers(language),
        })),
        truncated: pending.length > AGENT_QUESTION_LIMIT,
      };
    });
  }

  /**
   * A member's answer to one question, given in the agent conversation:
   * asked by their MCP client (elicited) or passed on by the agent (relayed).
   * It is recorded as the member's own decision with its channel, under the
   * authority the human channel requires. The rules named must be exactly
   * one pending question; a rule not suggested or not visible answers as
   * missing.
   */
  answerQuestion(
    actor: ActorContext,
    labels: DeclaredAgentLabels,
    body: unknown,
    keyValue: string | undefined,
  ): Promise<RuleDecisionReceipt> {
    const trace = new InteractionTrace(actor, 'answer_rule_question', labels);
    return this.interactions.traced(trace, async () => {
      const key = idempotencyKey(keyValue);
      const answer = parseRuleAnswer(body);
      if (answer === null)
        throw refused('invalid_answer', 'The answer is not well formed.');
      const [first] = answer.ruleIds;
      if (first !== undefined) trace.targets = { ruleId: first };
      return this.database.transaction(async () => {
        const result = await this.decideWithinTransaction(actor, {
          command: { decision: answer.decision, ruleIds: answer.ruleIds },
          key,
          channel: answer.channel,
          onReplay: () => {
            trace.outcome = 'replayed';
          },
        });
        await this.interactions.recordWithinTransaction(trace, {
          companyId: result.companyId,
        });
        return result.receipt;
      });
    });
  }

  propose(
    actor: ActorContext,
    body: unknown,
    keyValue: string | undefined,
  ): Promise<ProposedRule> {
    const key = idempotencyKey(keyValue);
    const proposal = parseRuleProposal(body);
    if (proposal === null)
      throw refused('invalid_rule', 'The rule is not well formed.');
    const fingerprint = commandFingerprint({
      operation: 'rule.proposed',
      proposal,
    });
    return this.database.transaction(async () => {
      const { companyId } = await this.authorization.requirePermissions(actor, {
        permissions: ['certification.read'],
        lock: true,
      });
      const event = {
        companyId,
        key,
        fingerprint,
        action: 'rule.proposed',
      } as const;
      // Checked before a replay too, so a member who lost the family's
      // authority gets the refusal a fresh request gets, never the receipt.
      const holds = await this.authorization.hasPermissions(actor, {
        permissions: [FAMILY_NATIVE_PERMISSION[proposal.family]],
        prerequisites: [{ permissions: ['certification.read'] }],
        lock: true,
      });
      if (!holds) throw new ForbiddenException();
      const replayed = await this.receipts.replayWithinTransaction(
        actor,
        event,
        proposedRuleReceipt,
      );
      if (replayed) return replayed;
      const parameters = await this.ruleParameters(actor, companyId, proposal);
      await this.requireSources(actor, companyId, proposal);
      const lineage = await this.lineage(actor, companyId, proposal);
      const ruleId = randomUUID();
      await this.database.connection.insert(auditImprovementRules).values({
        id: ruleId,
        workspaceId: actor.workspaceId,
        companyId,
        lineageId: lineage.lineageId,
        version: lineage.version,
        kind: proposal.kind,
        family: proposal.family,
        fieldKey: proposal.fieldKey,
        parameters,
        instruction: proposal.instruction,
        instructionOrigin: proposal.instruction === null ? null : 'member',
        severity: proposal.severity,
        status: 'suggested',
        sourceReviewIds: [...proposal.sourceReviewIds],
        proposedBy: actor.workspaceMembershipId,
        proposedAt: this.clock.now(),
      });
      const result: ProposedRule = {
        ruleId,
        lineageId: lineage.lineageId,
        version: lineage.version,
        status: 'suggested',
      };
      await this.receipts.recordWithinTransaction(actor, {
        ...event,
        targetId: ruleId,
        receipt: result,
      });
      return result;
    });
  }

  /** Parameters of the proposal's kind that name only this family's form and this Company's Cases. */
  private async ruleParameters(
    actor: ActorContext,
    companyId: string,
    proposal: RuleProposal,
  ): Promise<object> {
    const invalid = () =>
      refused('invalid_rule', 'The rule parameters are not valid.');
    const model = currentFormModel(proposal.family);
    const field = model.fields.find((entry) => entry.key === proposal.fieldKey);
    if (!field || field.evidence !== 'cited') throw invalid();
    const parsed = parseRuleParameters(proposal.kind, proposal.parameters);
    if (parsed === null || parsed.kind !== proposal.kind) throw invalid();
    switch (parsed.kind) {
      case 'automatic_check': {
        const check = parsed.parameters;
        if (
          check.check === 'match_native_field' &&
          !currentFormModel(check.family).fields.some(
            (entry) => entry.key === check.fieldKey,
          )
        )
          throw invalid();
        return check;
      }
      case 'agent_guidance':
        return parsed.parameters;
      case 'regression_case': {
        const regression = parsed.parameters;
        const [known] = await this.database.connection
          .select({ id: certificationCases.id })
          .from(certificationCases)
          .where(
            and(
              eq(certificationCases.workspaceId, actor.workspaceId),
              eq(certificationCases.companyId, companyId),
              eq(certificationCases.id, regression.caseId),
            ),
          );
        if (!known) throw invalid();
        if ('expectedValue' in regression) {
          const expectedValue = normalizeValue(field, regression.expectedValue);
          if (expectedValue === null || expectedValue.length > field.maxLength)
            throw invalid();
          return { caseId: regression.caseId, expectedValue };
        }
        return regression;
      }
    }
  }

  /**
   * Every source is a reject or correct of this family and field in the
   * Company, and a regression case states only what a source decision of its
   * own Case supports: that correction's normalized value, or `to_complete`
   * for a rejection.
   */
  private async requireSources(
    actor: ActorContext,
    companyId: string,
    proposal: RuleProposal,
  ): Promise<void> {
    const sources = await this.database.connection
      .select({
        id: auditDraftFieldReviews.id,
        decision: auditDraftFieldReviews.decision,
        replacementValue: auditDraftFieldReviews.replacementValue,
        fieldKey: auditDraftFieldReviews.fieldKey,
        family: auditFormDrafts.family,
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
          eq(auditDraftFieldReviews.companyId, companyId),
          inArray(auditDraftFieldReviews.id, [...proposal.sourceReviewIds]),
        ),
      );
    if (
      sources.length !== proposal.sourceReviewIds.length ||
      sources.some(
        (source) =>
          source.decision === 'accept' ||
          source.family !== proposal.family ||
          source.fieldKey !== proposal.fieldKey,
      )
    )
      throw refused(
        'invalid_sources',
        'Every source is a rejected or corrected review of this field.',
      );
    if (!regressionSupported(proposal, sources))
      throw refused(
        'invalid_sources',
        'A regression case needs a source decision of its own Case with the same value.',
      );
  }

  /** A new lineage, or the next version of one of the same kind, family and field. */
  private async lineage(
    actor: ActorContext,
    companyId: string,
    proposal: RuleProposal,
  ): Promise<{ lineageId: string; version: number }> {
    if (proposal.lineageId === null)
      return { lineageId: randomUUID(), version: 1 };
    await this.lockLineage(actor, companyId, proposal.lineageId);
    const versions = await this.lineageRows(
      actor,
      companyId,
      proposal.lineageId,
    );
    const [latest] = versions;
    if (!latest) throw new NotFoundException();
    if (
      latest.kind !== proposal.kind ||
      latest.family !== proposal.family ||
      latest.fieldKey !== proposal.fieldKey
    )
      throw refused(
        'invalid_rule',
        'A new version keeps the kind, family and field of its lineage.',
      );
    return { lineageId: proposal.lineageId, version: latest.version + 1 };
  }

  /** The versions of one lineage of the Company, newest first, locked until the transaction ends. */
  private lineageRows(
    actor: ActorContext,
    companyId: string,
    lineageId: string,
  ): Promise<RuleRow[]> {
    return this.database.connection
      .select()
      .from(auditImprovementRules)
      .where(
        and(
          eq(auditImprovementRules.workspaceId, actor.workspaceId),
          eq(auditImprovementRules.companyId, companyId),
          eq(auditImprovementRules.lineageId, lineageId),
        ),
      )
      .orderBy(desc(auditImprovementRules.version))
      .for('update');
  }

  /**
   * Serializes every version change and decision of one lineage, so two
   * commands never compute the same next version or both activate a version.
   */
  private lockLineage(
    actor: ActorContext,
    companyId: string,
    lineageId: string,
  ): Promise<void> {
    return advisoryTransactionLock(this.database.connection, [
      'audit-improvement-lineage',
      actor.workspaceId,
      companyId,
      lineageId,
    ]);
  }

  /**
   * The named rules of the Company within the given families: their fields
   * locked first, as derivation locks them, then their lineages, then the
   * rows.
   */
  private async namedRulesWithinTransaction(
    actor: ActorContext,
    companyId: string,
    families: readonly AuditFormFamily[],
    ruleIds: readonly string[],
  ): Promise<RuleRow[]> {
    const scope = and(
      eq(auditImprovementRules.workspaceId, actor.workspaceId),
      eq(auditImprovementRules.companyId, companyId),
      inArray(auditImprovementRules.family, [...families]),
      inArray(auditImprovementRules.id, [...ruleIds]),
    );
    const fields = await this.database.connection
      .selectDistinct({
        family: auditImprovementRules.family,
        fieldKey: auditImprovementRules.fieldKey,
      })
      .from(auditImprovementRules)
      .where(scope);
    // One order for every command, so two never wait on each other.
    for (const { family, fieldKey } of [...fields].sort(
      (a, b) =>
        a.family.localeCompare(b.family) ||
        a.fieldKey.localeCompare(b.fieldKey),
    ))
      await advisoryTransactionLock(this.database.connection, [
        'audit-improvement-field',
        actor.workspaceId,
        companyId,
        family,
        fieldKey,
      ]);
    const lineages = await this.database.connection
      .selectDistinct({ lineageId: auditImprovementRules.lineageId })
      .from(auditImprovementRules)
      .where(scope);
    for (const { lineageId } of [...lineages].sort((a, b) =>
      a.lineageId.localeCompare(b.lineageId),
    ))
      await this.lockLineage(actor, companyId, lineageId);
    return this.database.connection
      .select()
      .from(auditImprovementRules)
      .where(scope)
      .for('update');
  }

  /**
   * One answer for the rules of a question, or for one rule, under the
   * native authority of each rule's family: confirm, postpone or dismiss
   * suggestions; disable or re-enable rules. The member who made the
   * correction may confirm it. A rule of another family answers as missing.
   * Each answer is recorded with its channel, actor and time. Activating a
   * rule disables the active version of its lineage and, for a regression
   * case, the active regression case of the same Case field, recording the
   * rule that replaced each.
   */
  decide(
    actor: ActorContext,
    body: unknown,
    keyValue: string | undefined,
  ): Promise<RuleDecisionReceipt> {
    const key = idempotencyKey(keyValue);
    const command = parseRuleDecision(body);
    if (command === null)
      throw refused('invalid_decision', 'The decision is not well formed.');
    return this.database.transaction(async () => {
      const { receipt } = await this.decideWithinTransaction(actor, {
        command,
        key,
        channel: 'human_channel',
      });
      return receipt;
    });
  }

  /**
   * One answer under the live authority of the rules' families, recorded
   * with its channel. The agent channel answers one pending question only: a
   * rule there that is not suggested answers as missing, and rules that are
   * not exactly one question are refused (409 `question_changed`).
   */
  private async decideWithinTransaction(
    actor: ActorContext,
    input: Readonly<{
      command: RuleDecisionCommand;
      key: string;
      channel: RuleDecisionChannel;
      onReplay?: () => void;
    }>,
  ): Promise<{ companyId: string; receipt: RuleDecisionReceipt }> {
    const { command, key, channel } = input;
    const fingerprint = commandFingerprint({
      operation: 'rule.decided',
      command,
      channel,
    });
    const { companyId, families } = await this.familiesOfAuthority(actor, true);
    const event = {
      companyId,
      key,
      fingerprint,
      action: 'rule.decided',
    } as const;
    const replayed = await this.receipts.replayWithinTransaction(
      actor,
      event,
      ruleDecisionReceipt,
    );
    if (replayed) {
      // The stored receipt only while every named rule is still within the
      // families of the member's authority, rechecked above under share
      // locks; otherwise the refusal a fresh request gets. A rule's family
      // never changes and rules are never deleted, so a plain read is
      // enough, and their states are not rechecked, so a retry replays.
      const visible = await this.database.connection
        .select({ id: auditImprovementRules.id })
        .from(auditImprovementRules)
        .where(
          and(
            eq(auditImprovementRules.workspaceId, actor.workspaceId),
            eq(auditImprovementRules.companyId, companyId),
            inArray(auditImprovementRules.family, families),
            inArray(auditImprovementRules.id, [...command.ruleIds]),
          ),
        );
      if (visible.length !== command.ruleIds.length)
        throw new NotFoundException();
      input.onReplay?.();
      return { companyId, receipt: replayed };
    }
    const named = await this.namedRulesWithinTransaction(
      actor,
      companyId,
      families,
      command.ruleIds,
    );
    if (named.length !== command.ruleIds.length) throw new NotFoundException();
    if (channel !== 'human_channel')
      await this.requireOneQuestion(actor, companyId, named);
    const transition = TRANSITIONS[command.decision];
    if (named.some((rule) => rule.status !== transition.from))
      throw conflict(
        'rule_state_changed',
        'A rule changed since it was shown; reload the rules.',
      );
    const scoped = (id: string) =>
      and(
        eq(auditImprovementRules.workspaceId, actor.workspaceId),
        eq(auditImprovementRules.companyId, companyId),
        eq(auditImprovementRules.id, id),
      );
    const answered: {
      ruleId: string;
      decision: RuleDecision;
      replacedBy: string | null;
    }[] = [];
    const statusAfter = new Map<string, RuleStatus>();
    // One order whatever the request's: the oldest proposal first, so a
    // newer version, or the latest regression case of a Case field, is the
    // one left active when one answer activates several.
    const ordered = [...named].sort(
      (a, b) =>
        a.proposedAt.getTime() - b.proposedAt.getTime() ||
        a.version - b.version ||
        a.id.localeCompare(b.id),
    );
    for (const rule of ordered) {
      if (transition.to === 'active') {
        // One active version per lineage. A newer active version is never
        // overridden by an older one; an older active version is replaced.
        const replaced = await this.database.connection
          .select({
            id: auditImprovementRules.id,
            version: auditImprovementRules.version,
          })
          .from(auditImprovementRules)
          .where(
            and(
              eq(auditImprovementRules.workspaceId, actor.workspaceId),
              eq(auditImprovementRules.companyId, companyId),
              eq(auditImprovementRules.lineageId, rule.lineageId),
              eq(auditImprovementRules.status, 'active'),
              ne(auditImprovementRules.id, rule.id),
            ),
          )
          .for('update');
        if (replaced.some((other) => other.version > rule.version))
          throw conflict(
            'newer_version_active',
            'A newer version of this rule is active; disable it first.',
          );
        // At most one active regression case per Case field: the one
        // confirmed replaces the other.
        const caseId = regressionCaseOf(rule);
        const sameCase =
          caseId === null
            ? []
            : await this.database.connection
                .select({ id: auditImprovementRules.id })
                .from(auditImprovementRules)
                .where(
                  and(
                    eq(auditImprovementRules.workspaceId, actor.workspaceId),
                    eq(auditImprovementRules.companyId, companyId),
                    eq(auditImprovementRules.family, rule.family),
                    eq(auditImprovementRules.fieldKey, rule.fieldKey),
                    eq(auditImprovementRules.kind, 'regression_case'),
                    eq(auditImprovementRules.status, 'active'),
                    ne(auditImprovementRules.id, rule.id),
                    sql`${auditImprovementRules.parameters} ->> 'caseId' = ${caseId}`,
                  ),
                )
                .for('update');
        const previous = new Set([
          ...replaced.map((other) => other.id),
          ...sameCase.map((other) => other.id),
        ]);
        for (const id of previous) {
          await this.database.connection
            .update(auditImprovementRules)
            .set({ status: 'disabled' })
            .where(scoped(id));
          answered.push({
            ruleId: id,
            decision: 'disable',
            replacedBy: rule.id,
          });
          statusAfter.set(id, 'disabled');
        }
      }
      if (transition.to !== rule.status)
        await this.database.connection
          .update(auditImprovementRules)
          .set({ status: transition.to })
          .where(scoped(rule.id));
      answered.push({
        ruleId: rule.id,
        decision: command.decision,
        replacedBy: null,
      });
      statusAfter.set(rule.id, transition.to);
    }
    const now = this.clock.now();
    await this.database.connection.insert(auditImprovementRuleDecisions).values(
      answered.map((entry) => ({
        id: randomUUID(),
        workspaceId: actor.workspaceId,
        companyId,
        ruleId: entry.ruleId,
        decision: entry.decision,
        channel,
        actorMembershipId: actor.workspaceMembershipId,
        recordedAt: now,
        replacedByRuleId: entry.replacedBy,
      })),
    );
    // Each rule in the request's order, with the status the answer left it
    // in: a version activated and then replaced by a newer one of the same
    // answer is disabled.
    const result: RuleDecisionReceipt = {
      decision: command.decision,
      channel,
      rules: command.ruleIds.map((ruleId) => ({
        ruleId,
        status: statusAfter.get(ruleId) ?? transition.to,
      })),
    };
    const [target] = command.ruleIds;
    if (target === undefined) throw new NotFoundException();
    await this.receipts.recordWithinTransaction(actor, {
      ...event,
      targetId: target,
      receipt: result,
    });
    return { companyId, receipt: result };
  }

  /**
   * Rules named in the agent conversation are exactly one question as the
   * human channel asks it: every rule suggested (otherwise missing, 404), and
   * all the suggested rules of one field in the order and the slices of
   * `questionsOf` (otherwise 409 `question_changed`), so an answer never
   * decides a rule its question did not show. The field is locked by
   * `namedRulesWithinTransaction`.
   */
  private async requireOneQuestion(
    actor: ActorContext,
    companyId: string,
    named: readonly RuleRow[],
  ): Promise<void> {
    const [first] = named;
    if (!first || named.some((rule) => rule.status !== 'suggested'))
      throw new NotFoundException();
    const changed = () =>
      conflict(
        'question_changed',
        'The question changed since it was listed; list the questions again.',
      );
    if (
      named.some(
        (rule) =>
          rule.family !== first.family || rule.fieldKey !== first.fieldKey,
      )
    )
      throw changed();
    const suggested = (
      await this.database.connection
        .select()
        .from(auditImprovementRules)
        .where(
          and(
            eq(auditImprovementRules.workspaceId, actor.workspaceId),
            eq(auditImprovementRules.companyId, companyId),
            eq(auditImprovementRules.family, first.family),
            eq(auditImprovementRules.fieldKey, first.fieldKey),
            eq(auditImprovementRules.status, 'suggested'),
          ),
        )
    )
      .filter(
        (rule) => parseRuleParameters(rule.kind, rule.parameters) !== null,
      )
      .sort(
        (a, b) =>
          RULE_KINDS.indexOf(a.kind) - RULE_KINDS.indexOf(b.kind) ||
          a.proposedAt.getTime() - b.proposedAt.getTime() ||
          a.id.localeCompare(b.id),
      );
    const ids = new Set(named.map((rule) => rule.id));
    for (
      let start = 0;
      start < suggested.length;
      start += RULE_DECISION_LIMIT
    ) {
      const slice = suggested.slice(start, start + RULE_DECISION_LIMIT);
      if (slice.length === ids.size && slice.every((rule) => ids.has(rule.id)))
        return;
    }
    throw changed();
  }
}

/**
 * Whether a regression case states what a source decision of its own Case
 * says: a correction with the same value, compared as validation compares
 * it, or a rejection for `to_complete`. Other kinds need no such support.
 */
function regressionSupported(
  proposal: RuleProposal,
  sources: readonly Readonly<{
    decision: 'accept' | 'reject' | 'correct';
    replacementValue: string | null;
    caseId: string;
  }>[],
): boolean {
  const parsed = parseRuleParameters(proposal.kind, proposal.parameters);
  if (parsed?.kind !== 'regression_case') return true;
  const regression = parsed.parameters;
  const ownCase = sources.filter(
    (source) => source.caseId === regression.caseId,
  );
  if (!('expectedValue' in regression))
    return ownCase.some((source) => source.decision === 'reject');
  const field = currentFormModel(proposal.family).fields.find(
    (entry) => entry.key === proposal.fieldKey,
  );
  if (!field) return false;
  const expected = normalizeValue(field, regression.expectedValue);
  return ownCase.some(
    (source) =>
      source.decision === 'correct' &&
      source.replacementValue !== null &&
      expected !== null &&
      normalizeValue(field, source.replacementValue) === expected,
  );
}

/**
 * The facts of a guidance PRISMA generated: one preferred category and the
 * instruction it writes for them. Who wrote the instruction is stored with
 * the rule; a member's own instruction states none, whatever its words.
 */
function generatedInstructionOf(
  row: RuleRow,
  parsed: NonNullable<ReturnType<typeof parseRuleParameters>>,
): GeneratedInstruction | null {
  if (parsed.kind !== 'agent_guidance') return null;
  const categories = parsed.parameters.preferPieceCategories;
  const [category] = categories;
  if (
    row.instructionOrigin !== 'generated' ||
    categories.length !== 1 ||
    category === undefined
  )
    return null;
  return {
    template: 'take_field_from_category',
    fieldKey: row.fieldKey,
    categories: [category],
  };
}

/** The rule's corrections PRISMA still knows, newest first. */
function originOf(
  row: RuleRow,
  origins: ReadonlyMap<string, RuleOrigin>,
): RuleOrigin[] {
  return row.sourceReviewIds
    .flatMap((id) => {
      const origin = origins.get(id);
      return origin ? [origin] : [];
    })
    .sort(
      (a, b) =>
        b.recordedAt.localeCompare(a.recordedAt) ||
        a.reviewId.localeCompare(b.reviewId),
    );
}

/**
 * One question per field with suggested rules, split so one answer decides
 * at most RULE_DECISION_LIMIT of them: the corrections behind them, the
 * dossiers by order reference, the reasons, and the derived source.
 * Postponed questions come last.
 */
function questionsOf(
  rules: readonly RuleView[],
  history: ReadonlyMap<string, readonly DecisionRow[]>,
): RuleQuestion[] {
  const groups = new Map<string, RuleView[]>();
  for (const rule of rules) {
    if (rule.status !== 'suggested') continue;
    const key = JSON.stringify([rule.family, rule.fieldKey]);
    groups.set(key, [...(groups.get(key) ?? []), rule]);
  }
  const questions: { question: RuleQuestion; askedAt: string }[] = [];
  const chunks: RuleView[][] = [];
  for (const group of groups.values()) {
    const sorted = [...group].sort(
      (a, b) =>
        RULE_KINDS.indexOf(a.kind) - RULE_KINDS.indexOf(b.kind) ||
        a.proposed.at.localeCompare(b.proposed.at) ||
        a.ruleId.localeCompare(b.ruleId),
    );
    for (let start = 0; start < sorted.length; start += RULE_DECISION_LIMIT)
      chunks.push(sorted.slice(start, start + RULE_DECISION_LIMIT));
  }
  for (const ordered of chunks) {
    const [first] = ordered;
    if (!first) continue;
    const origins = new Map<string, RuleOrigin>();
    for (const rule of ordered)
      for (const origin of rule.origin) origins.set(origin.reviewId, origin);
    const corrections = [...origins.values()];
    let sourceCategory: string | null = null;
    for (const rule of ordered)
      if (
        sourceCategory === null &&
        rule.kind === 'automatic_check' &&
        'check' in rule.parameters &&
        rule.parameters.check === 'cite_piece_category' &&
        rule.parameters.categories.length === 1
      )
        sourceCategory = rule.parameters.categories[0] ?? null;
    let postponedAt: string | null = null;
    for (const rule of ordered) {
      const latest = history.get(rule.ruleId)?.at(-1);
      if (latest?.decision === 'postpone') {
        const at = latest.recordedAt.toISOString();
        if (postponedAt === null || at > postponedAt) postponedAt = at;
      }
    }
    questions.push({
      question: {
        family: first.family,
        fieldKey: first.fieldKey,
        ruleIds: ordered.map((rule) => rule.ruleId),
        corrections: corrections.length,
        orderReferences: [
          ...new Set(corrections.map((entry) => entry.orderReference)),
        ].sort(),
        reasonCodes: REASON_CODES.filter((code) =>
          corrections.some((entry) => entry.reasonCode === code),
        ),
        sourceCategory,
        postponedAt,
      },
      askedAt: ordered
        .map((rule) => rule.proposed.at)
        .reduce((a, b) => (a > b ? a : b)),
    });
  }
  return questions
    .sort(
      (a, b) =>
        Number(a.question.postponedAt !== null) -
          Number(b.question.postponedAt !== null) ||
        b.askedAt.localeCompare(a.askedAt) ||
        a.question.family.localeCompare(b.question.family) ||
        a.question.fieldKey.localeCompare(b.question.fieldKey),
    )
    .map((entry) => entry.question);
}
