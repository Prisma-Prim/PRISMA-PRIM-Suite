import { randomUUID } from 'node:crypto';
import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, eq, inArray } from 'drizzle-orm';
import type { ActorContext } from '../access/access.types.js';
import { CompanyContextAuthorization } from '../access/company-context-authorization.js';
import { SERVER_CLOCK, type ServerClock } from '../clock/server-clock.js';
import { commandFingerprint } from '../command/idempotent-command.js';
import { DatabaseContext } from '../database/database-context.js';
import {
  auditDraftFieldReviews,
  auditFormDrafts,
  auditImprovementRules,
} from '../database/schema/audit-assistance.js';
import { certificationCases } from '../database/schema/certification.js';
import { normalizeValue } from './draft-validation.js';
import {
  AUDIT_FORM_FAMILIES,
  FAMILY_NATIVE_PERMISSION,
  currentFormModel,
  type AuditFormFamily,
} from './form-models.js';
import {
  improvementObservations,
  type ObservationSource,
} from './improvement-observations.js';
import { parseRuleParameters } from './rule-parameters.js';
import {
  parseRuleDecision,
  parseRuleProposal,
  proposedRuleReceipt,
  ruleDecisionReceipt,
  type ImprovementRules,
  type ObservationGroups,
  type ProposedRule,
  type RuleDecisionReceipt,
  type RuleProposal,
  type RuleView,
} from './review-contract.js';
import { AuditAssistanceReceipts } from './review-receipts.js';
import { conflict, idempotencyKey, pathId, refused } from './review-http.js';
import { AuditDraftReviews } from './review.service.js';

const OBSERVATION_SOURCE_LIMIT = 2000;
const RULE_LIST_LIMIT = 500;

type RuleRow = typeof auditImprovementRules.$inferSelect;

/**
 * The improvement loop of one Company (agent audit assistance PRD §10):
 * observations grouped from human decisions, and versioned rules that a
 * different member approves or revokes. Nothing crosses Companies.
 */
@Injectable()
export class AuditImprovement {
  constructor(
    private readonly database: DatabaseContext,
    private readonly authorization: CompanyContextAuthorization,
    private readonly reviews: AuditDraftReviews,
    private readonly receipts: AuditAssistanceReceipts,
    @Inject(SERVER_CLOCK) private readonly clock: ServerClock,
  ) {}

  /** Every family for a Company administrator, else the families of the actor's native authority. */
  private async readableFamilies(
    actor: ActorContext,
  ): Promise<{ companyId: string; families: AuditFormFamily[] }> {
    const { companyId } = await this.authorization.requirePermissions(actor, {
      permissions: ['certification.read'],
      lock: false,
    });
    let administrator = false;
    try {
      administrator =
        (await this.authorization.requireCompanyAssignmentAdministration(
          actor,
          { lock: false },
        )) === companyId;
    } catch (error) {
      if (!(error instanceof ForbiddenException)) throw error;
    }
    const families = administrator
      ? [...AUDIT_FORM_FAMILIES]
      : await this.reviews.authorizedFamiliesWithinTransaction(actor, false);
    if (!families.length) throw new ForbiddenException();
    return { companyId, families };
  }

  observations(actor: ActorContext): Promise<ObservationGroups> {
    return this.database.transaction(
      async () => {
        const { companyId, families } = await this.readableFamilies(actor);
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
        const person = await this.receipts.peopleWithinTransaction(
          actor,
          rows.map((row) => row.actorMembershipId),
        );
        return { groups: improvementObservations(rows, person) };
      },
      { isolationLevel: 'repeatable read' },
    );
  }

  rules(actor: ActorContext): Promise<ImprovementRules> {
    return this.database.transaction(
      async () => {
        const { companyId, families } = await this.readableFamilies(actor);
        const rows = await this.database.connection
          .select()
          .from(auditImprovementRules)
          .where(
            and(
              eq(auditImprovementRules.workspaceId, actor.workspaceId),
              eq(auditImprovementRules.companyId, companyId),
              inArray(auditImprovementRules.family, families),
            ),
          )
          .orderBy(desc(auditImprovementRules.proposedAt))
          .limit(RULE_LIST_LIMIT);
        const person = await this.receipts.peopleWithinTransaction(
          actor,
          rows.flatMap((row) => [
            row.proposedBy,
            ...(row.decidedBy ? [row.decidedBy] : []),
            ...(row.revokedBy ? [row.revokedBy] : []),
          ]),
        );
        const activity = new Map<string, number>();
        for (const row of rows) {
          const latest = Math.max(
            row.proposedAt.getTime(),
            row.decidedAt?.getTime() ?? 0,
            row.revokedAt?.getTime() ?? 0,
          );
          activity.set(
            row.lineageId,
            Math.max(activity.get(row.lineageId) ?? 0, latest),
          );
        }
        const ordered = [...rows].sort(
          (a, b) =>
            (activity.get(b.lineageId) ?? 0) -
              (activity.get(a.lineageId) ?? 0) ||
            a.lineageId.localeCompare(b.lineageId) ||
            b.version - a.version,
        );
        const rules: RuleView[] = [];
        for (const row of ordered) {
          const parsed = parseRuleParameters(row.kind, row.parameters);
          // A stored rule outside the closed shapes is never shown or applied.
          if (parsed === null) continue;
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
            decided:
              row.decidedBy && row.decidedAt
                ? { by: person(row.decidedBy), at: row.decidedAt.toISOString() }
                : null,
            revoked:
              row.revokedBy && row.revokedAt
                ? { by: person(row.revokedBy), at: row.revokedAt.toISOString() }
                : null,
          });
        }
        return { rules };
      },
      { isolationLevel: 'repeatable read' },
    );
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
      const replayed = await this.receipts.replayWithinTransaction(
        actor,
        event,
        proposedRuleReceipt,
      );
      if (replayed) return replayed;
      const holds = await this.authorization.hasPermissions(actor, {
        permissions: [FAMILY_NATIVE_PERMISSION[proposal.family]],
        prerequisites: [{ permissions: ['certification.read'] }],
        lock: true,
      });
      if (!holds) throw new ForbiddenException();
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
        severity: proposal.severity,
        status: 'proposed',
        sourceReviewIds: [...proposal.sourceReviewIds],
        proposedBy: actor.workspaceMembershipId,
        proposedAt: this.clock.now(),
      });
      const result: ProposedRule = {
        ruleId,
        lineageId: lineage.lineageId,
        version: lineage.version,
        status: 'proposed',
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

  /** Every source is a reject or correct of this family and field in the Company. */
  private async requireSources(
    actor: ActorContext,
    companyId: string,
    proposal: RuleProposal,
  ): Promise<void> {
    const sources = await this.database.connection
      .select({
        id: auditDraftFieldReviews.id,
        decision: auditDraftFieldReviews.decision,
        fieldKey: auditDraftFieldReviews.fieldKey,
        family: auditFormDrafts.family,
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
  }

  /** A new lineage, or the next version of one of the same kind, family and field. */
  private async lineage(
    actor: ActorContext,
    companyId: string,
    proposal: RuleProposal,
  ): Promise<{ lineageId: string; version: number }> {
    if (proposal.lineageId === null)
      return { lineageId: randomUUID(), version: 1 };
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

  decide(
    actor: ActorContext,
    ruleIdValue: unknown,
    body: unknown,
    keyValue: string | undefined,
  ): Promise<RuleDecisionReceipt> {
    const ruleId = pathId(ruleIdValue);
    const key = idempotencyKey(keyValue);
    const command = parseRuleDecision(body);
    if (command === null)
      throw refused('invalid_decision', 'The decision is not well formed.');
    const action =
      command.decision === 'approve' ? 'rule.approved' : 'rule.revoked';
    const fingerprint = commandFingerprint({ operation: action, ruleId });
    return this.database.transaction(async () => {
      const companyId =
        await this.authorization.requireCompanyAssignmentAdministration(actor, {
          lock: true,
        });
      const event = { companyId, key, fingerprint, action } as const;
      const replayed = await this.receipts.replayWithinTransaction(
        actor,
        event,
        ruleDecisionReceipt,
      );
      if (replayed) return replayed;
      const [found] = await this.database.connection
        .select({ lineageId: auditImprovementRules.lineageId })
        .from(auditImprovementRules)
        .where(
          and(
            eq(auditImprovementRules.workspaceId, actor.workspaceId),
            eq(auditImprovementRules.companyId, companyId),
            eq(auditImprovementRules.id, ruleId),
          ),
        );
      if (!found) throw new NotFoundException();
      // Lock the whole lineage: approval supersedes its approved version.
      const lineage = await this.lineageRows(actor, companyId, found.lineageId);
      const rule = lineage.find((row) => row.id === ruleId);
      if (!rule) throw new NotFoundException();
      const now = this.clock.now();
      const scoped = (id: string) =>
        and(
          eq(auditImprovementRules.workspaceId, actor.workspaceId),
          eq(auditImprovementRules.companyId, companyId),
          eq(auditImprovementRules.id, id),
        );
      let status: RuleDecisionReceipt['status'];
      if (command.decision === 'approve') {
        if (rule.status !== 'proposed')
          throw conflict(
            'not_proposed',
            'Only a proposed version is approved.',
          );
        if (rule.proposedBy === actor.workspaceMembershipId)
          throw conflict(
            'approver_is_proposer',
            'Another member approves the rule you proposed.',
          );
        for (const previous of lineage)
          if (previous.id !== rule.id && previous.status === 'approved')
            await this.database.connection
              .update(auditImprovementRules)
              .set({ status: 'superseded' })
              .where(scoped(previous.id));
        await this.database.connection
          .update(auditImprovementRules)
          .set({
            status: 'approved',
            decidedBy: actor.workspaceMembershipId,
            decidedAt: now,
          })
          .where(scoped(rule.id));
        status = 'approved';
      } else {
        if (rule.status !== 'approved')
          throw conflict('not_approved', 'Only an approved rule is revoked.');
        await this.database.connection
          .update(auditImprovementRules)
          .set({
            status: 'revoked',
            revokedBy: actor.workspaceMembershipId,
            revokedAt: now,
          })
          .where(scoped(rule.id));
        status = 'revoked';
      }
      const result: RuleDecisionReceipt = { ruleId, status };
      await this.receipts.recordWithinTransaction(actor, {
        ...event,
        targetId: ruleId,
        receipt: result,
      });
      return result;
    });
  }
}
