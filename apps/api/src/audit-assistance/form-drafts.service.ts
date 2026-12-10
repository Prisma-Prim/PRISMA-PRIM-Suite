import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import {
  requireBoundedIdempotencyKey,
  requireUuid,
} from '../access/access-command-validation.js';
import type { ActorContext } from '../access/access.types.js';
import { CompanyContextAuthorization } from '../access/company-context-authorization.js';
import { CertificationAuditService } from '../certification/certification-audit.service.js';
import { CertificationService } from '../certification/certification.service.js';
import { SERVER_CLOCK, type ServerClock } from '../clock/server-clock.js';
import { commandFingerprint } from '../command/idempotent-command.js';
import { DatabaseContext } from '../database/database-context.js';
import {
  auditDraftFieldReviews,
  auditFormDraftFields,
  auditFormDrafts,
} from '../database/schema/audit-assistance.js';
import type { DeclaredAgentLabels } from './audit-agent-identity.js';
import {
  AuditAgentScope,
  hidden,
  type SelectionScope,
} from './audit-agent-scope.js';
import { draftFreshness } from './draft-freshness.js';
import { idempotencyConflict } from './audit-agent.service.js';
import { AuditDossierPieces, type DossierView } from './dossier-pieces.js';
import {
  checkDraftKeys,
  parseDraftSubmission,
  validateDraft,
  type CitablePiece,
  type ConcordanceValue,
} from './draft-validation.js';
import { dossierFindings, engineEvidence } from './findings.js';
import { fieldContract } from './form-model-contract.js';
import {
  FAMILY_NATIVE_PERMISSION,
  currentFormModel,
  formFamily,
  knownFormModel,
  type AuditFormFamily,
  type FormModelVersion,
} from './form-models.js';
import { AuditAgentInteractions, InteractionTrace } from './interactions.js';
import { AuditNativeRecords, type NativeValues } from './native-records.js';
import { AuditDraftReviews, latestReviews } from './review.service.js';
import { preparationCoverage, preparationFamily } from './preparation-brief.js';
import { AuditRuleSet } from './rule-set.js';

const DRAFT_LIST_LIMIT = 50;

/** Why a member may not draft a family at the Case step (PRD §7). */
type NotDraftableReason = 'no_family_authority' | 'not_at_case_step';

/** A family the member may not draft at the Case step. */
function notDraftable() {
  return conflict(
    'not_draftable',
    'This form is not draftable at the Case step.',
  );
}

function conflict(
  code: 'stale_case' | 'stale_model' | 'stale_reading' | 'not_draftable',
  message: string,
) {
  return new ConflictException({ code, message });
}

function optionalSubmissionKey(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.includes('\u0000'))
    throw new BadRequestException('Invalid submission key.');
  return requireBoundedIdempotencyKey(value, 200);
}

type FieldRow = typeof auditFormDraftFields.$inferSelect;

function inModelOrder<T extends { key: string }>(
  model: FormModelVersion | null,
  fields: readonly T[],
): T[] {
  const order = (key: string) =>
    model?.fields.findIndex((field) => field.key === key) ?? -1;
  return [...fields].sort(
    (a, b) => order(a.key) - order(b.key) || a.key.localeCompare(b.key),
  );
}

function previewOf(fields: readonly FieldRow[]): Record<string, string> {
  const preview: Record<string, string> = {};
  for (const field of fields)
    if (
      field.status === 'proposed' &&
      field.outcome !== 'rejected' &&
      field.value !== null
    )
      preview[field.fieldKey] = field.value;
  return preview;
}

function citablePieces(view: DossierView): Map<string, CitablePiece> {
  const pieces = new Map<string, CitablePiece>();
  for (const piece of view.pieces) {
    const reading = piece.reading;
    if (
      reading === null ||
      (reading.state !== 'readable' && reading.state !== 'partial')
    )
      continue;
    pieces.set(piece.pieceId, {
      pieceId: piece.pieceId,
      category: piece.category,
      provenance: piece.provenance,
      passages: new Map(
        reading.passages.map((passage) => [passage.locator, passage.text]),
      ),
    });
  }
  return pieces;
}

/** Form models, draft submission and draft reads of the agent channel (PRD §§7–8). */
@Injectable()
export class AuditFormDrafts {
  constructor(
    private readonly database: DatabaseContext,
    private readonly scope: AuditAgentScope,
    private readonly dossierPieces: AuditDossierPieces,
    private readonly native: AuditNativeRecords,
    private readonly ruleSet: AuditRuleSet,
    private readonly authorization: CompanyContextAuthorization,
    private readonly certification: CertificationService,
    private readonly audit: CertificationAuditService,
    private readonly interactions: AuditAgentInteractions,
    private readonly reviews: AuditDraftReviews,
    @Inject(SERVER_CLOCK) private readonly clock: ServerClock,
  ) {}

  private read<T>(work: () => Promise<T>) {
    return this.database.transaction(work, {
      isolationLevel: 'repeatable read',
    });
  }

  formModel(
    actor: ActorContext,
    labels: DeclaredAgentLabels,
    selectionIdValue: unknown,
    familyValue: unknown,
  ) {
    const trace = new InteractionTrace(actor, 'get_form_model', labels);
    return this.interactions.traced(trace, () => {
      const selectionId = requireUuid(selectionIdValue);
      const family = formFamily(familyValue);
      if (family === null) throw new BadRequestException('Unknown family.');
      trace.targets = { selectionId, family };
      const model = currentFormModel(family);
      return this.read(async () => {
        const scope = await this.scope.selectionWithinTransaction(
          actor,
          selectionId,
          { lock: false, dossierWrite: false },
        );
        trace.caseId = scope.caseRow.id;
        const view = await hidden(() =>
          this.dossierPieces.listWithinTransaction(actor, scope, false),
        );
        const natives = await this.native.snapshotWithinTransaction(actor, {
          companyId: scope.companyId,
          caseId: scope.caseRow.id,
        });
        const notDraftableReason = await this.notDraftableReason(
          actor,
          scope,
          family,
          natives.values,
          false,
        );
        const rules =
          notDraftableReason === 'no_family_authority'
            ? null
            : await this.ruleSet.forFamilyWithinTransaction(actor, {
                companyId: scope.companyId,
                family,
              });
        await this.interactions.recordWithinTransaction(trace, {
          companyId: scope.companyId,
        });
        return {
          family,
          modelVersion: model.modelVersion,
          // Whether a draft of this family would be refused `not_draftable`
          // now, and why: the agent need not submit to find out.
          draftable: notDraftableReason === null,
          notDraftableReason,
          certificationBodyLayout: model.certificationBodyLayout,
          caseRevision: scope.caseRow.revision,
          readingSnapshotHash: view.readingSnapshotHash,
          ruleSetFingerprint: rules?.fingerprint ?? null,
          fields: model.fields.map((field) => ({
            key: field.key,
            type: field.type,
            maxLength: field.maxLength,
            evidence: field.evidence,
            enumValues: field.type === 'enum' ? field.enumValues : null,
            engineField: field.engineField,
            // The format, bounds and validation codes to write a value PRISMA
            // accepts, from the definition the draft is validated against.
            ...fieldContract(field),
          })),
          nativeValues: natives.values.get(family) ?? {},
          nativeStep: natives.steps.get(family) ?? null,
          guidance: rules?.guidance ?? [],
        };
      });
    });
  }

  submit(
    actor: ActorContext,
    labels: DeclaredAgentLabels,
    selectionIdValue: unknown,
    body: unknown,
    keyValue: string | undefined,
  ) {
    const trace = new InteractionTrace(actor, 'submit_draft', labels);
    return this.interactions.traced(trace, () => {
      const selectionId = requireUuid(selectionIdValue);
      const key = requireBoundedIdempotencyKey(keyValue, 200);
      const parsed = parseDraftSubmission(body);
      if (!parsed.ok)
        throw new BadRequestException({
          code: 'invalid_draft',
          message: parsed.reason,
        });
      const submission = parsed.value;
      const fingerprint = commandFingerprint({
        operation: 'submit_draft',
        selectionId,
        submission,
      });
      trace.targets = { selectionId, family: submission.family };
      return this.database.transaction(async () => {
        const scope = await this.scope.selectionWithinTransaction(
          actor,
          selectionId,
          { lock: true, dossierWrite: false },
        );
        trace.caseId = scope.caseRow.id;
        const lockKey = JSON.stringify([
          'audit-form-draft',
          actor.workspaceId,
          actor.workspaceMembershipId,
          key,
        ]);
        await this.database.connection.execute(
          sql`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`,
        );
        const [existing] = await this.database.connection
          .select()
          .from(auditFormDrafts)
          .where(
            and(
              eq(auditFormDrafts.workspaceId, actor.workspaceId),
              eq(
                auditFormDrafts.actorMembershipId,
                actor.workspaceMembershipId,
              ),
              eq(auditFormDrafts.idempotencyKey, key),
            ),
          );
        if (existing) {
          if (
            existing.fingerprint !== fingerprint ||
            existing.companyId !== scope.companyId ||
            existing.selectionId !== selectionId
          )
            throw idempotencyConflict();
          // The stored receipt only for a member who may still draft this
          // family; otherwise the refusal a fresh request gets. The bound
          // revisions are not rechecked, so an authorized retry replays.
          if (!(await this.holdsFamilyAuthority(actor, existing.family, true)))
            throw notDraftable();
          const fields = await this.database.connection
            .select()
            .from(auditFormDraftFields)
            .where(
              and(
                eq(auditFormDraftFields.workspaceId, actor.workspaceId),
                eq(auditFormDraftFields.companyId, scope.companyId),
                eq(auditFormDraftFields.draftId, existing.id),
              ),
            );
          trace.outcome = 'replayed';
          trace.targets = { ...trace.targets, draftId: existing.id };
          await this.interactions.recordWithinTransaction(trace, {
            companyId: scope.companyId,
          });
          return {
            draftId: existing.id,
            revision: 1,
            fields: inModelOrder(
              knownFormModel(existing.family, existing.modelVersion),
              fields.map((field) => ({
                key: field.fieldKey,
                status: field.status,
                outcome: field.outcome,
                codes: field.codes,
              })),
            ),
            nativePayloadPreview: previewOf(fields),
          };
        }

        const model = currentFormModel(submission.family);
        if (submission.modelVersion !== model.modelVersion)
          throw conflict(
            'stale_model',
            `The current model is ${model.modelVersion}; reload the form model.`,
          );
        const keys = checkDraftKeys(model, submission.fields);
        if (!keys.ok)
          throw new BadRequestException({
            code: 'invalid_draft',
            message: keys.reason,
          });
        if (scope.caseRow.revision !== submission.caseRevision)
          throw conflict(
            'stale_case',
            'The Case changed; reload the form model.',
          );
        // The draft records outcomes validated against these pieces. The read
        // share-locks the grants that show them, so their withdrawal either
        // precedes it or waits for this transaction. It locks grant rows only,
        // never another Case of the Project, after this Case.
        const view = await hidden(() =>
          this.dossierPieces.listUnder(actor, scope, 'locked-read'),
        );
        if (view.readingSnapshotHash !== submission.readingSnapshotHash)
          throw conflict(
            'stale_reading',
            'The dossier readings changed; reload the findings and form model.',
          );
        const natives = await this.native.valuesWithinTransaction(actor, {
          companyId: scope.companyId,
          caseId: scope.caseRow.id,
        });
        await this.requireDraftable(actor, scope, submission.family, natives);
        const rules = await this.ruleSet.forFamilyWithinTransaction(actor, {
          companyId: scope.companyId,
          family: submission.family,
        });
        const concordance = [
          ...nativeConcordance(natives),
          ...(await this.draftConcordance(actor, scope, submission.family)),
        ];
        const validated = validateDraft({
          model,
          fields: submission.fields,
          caseId: scope.caseRow.id,
          pieces: citablePieces(view),
          engine: engineEvidence(dossierFindings(view)),
          concordance,
          nativeValue: ({ family, fieldKey }) =>
            natives.get(family)?.[fieldKey] ?? null,
          rules: rules.rules,
        });
        const draftId = randomUUID();
        const now = this.clock.now();
        await this.database.connection.insert(auditFormDrafts).values({
          id: draftId,
          workspaceId: actor.workspaceId,
          companyId: scope.companyId,
          projectId: scope.project.id,
          caseId: scope.caseRow.id,
          selectionId,
          family: submission.family,
          modelVersion: model.modelVersion,
          caseRevision: scope.caseRow.revision,
          readingSnapshotHash: view.readingSnapshotHash,
          ruleSetFingerprint: rules.fingerprint,
          actorMembershipId: actor.workspaceMembershipId,
          declaredClient: labels.client,
          declaredModel: labels.model,
          idempotencyKey: key,
          fingerprint,
          revision: 1,
          status: 'in_review',
          createdAt: now,
        });
        await this.database.connection.insert(auditFormDraftFields).values(
          validated.fields.map((field) => ({
            workspaceId: actor.workspaceId,
            companyId: scope.companyId,
            draftId,
            fieldKey: field.key,
            status: field.status,
            value: field.value,
            citations: field.citations,
            rationale: field.rationale,
            outcome: field.outcome,
            codes: field.codes,
          })),
        );
        trace.targets = { ...trace.targets, draftId };
        await this.interactions.recordWithinTransaction(trace, {
          companyId: scope.companyId,
        });
        return {
          draftId,
          revision: 1,
          fields: inModelOrder(
            model,
            validated.fields.map((field) => ({
              key: field.key,
              status: field.status,
              outcome: field.outcome,
              codes: field.codes,
            })),
          ),
          nativePayloadPreview: validated.nativePayloadPreview,
        };
      });
    });
  }

  /** The family's native authority, with the certification read it needs. */
  private holdsFamilyAuthority(
    actor: ActorContext,
    family: AuditFormFamily,
    lock: boolean,
  ) {
    return this.authorization.hasPermissions(actor, {
      permissions: [FAMILY_NATIVE_PERMISSION[family]],
      prerequisites: [{ permissions: ['certification.read'] }],
      lock,
    });
  }

  /**
   * Why the member may not draft the family at the Case step, or null when it
   * may: the family's native authority, then the native draft context. Reads
   * pass `lock: false` in their snapshot; a draft rechecks under share locks.
   */
  private async notDraftableReason(
    actor: ActorContext,
    scope: SelectionScope,
    family: AuditFormFamily,
    natives: NativeValues,
    lock: boolean,
  ): Promise<NotDraftableReason | null> {
    if (!(await this.holdsFamilyAuthority(actor, family, lock)))
      return 'no_family_authority';
    const context = {
      actor,
      projectId: scope.project.id,
      caseId: scope.caseRow.id,
      expectedRevision: scope.caseRow.revision,
    };
    try {
      switch (family) {
        case 'certification-application':
          await this.certification.applicationDraftContextWithinTransaction(
            context,
          );
          return null;
        case 'stage-1-plan':
          await this.audit.stageDraftContextWithinTransaction({
            ...context,
            step: 'stage_1_plan',
          });
          return null;
        case 'stage-2-plan':
          await this.audit.stageDraftContextWithinTransaction({
            ...context,
            step: 'stage_2_plan',
          });
          return null;
        case 'stage-1-report':
          await this.audit.stageDraftContextWithinTransaction({
            ...context,
            step: 'stage_1_report',
          });
          return null;
        case 'stage-2-report':
          await this.audit.stageDraftContextWithinTransaction({
            ...context,
            step: 'stage_2_report',
          });
          return null;
        case 'certificate-data':
          // The native command: an open or certified Case after the Stage 2 report.
          return (scope.caseRow.status !== 'open' &&
            scope.caseRow.status !== 'certified') ||
            (natives.get('stage-2-report')?.reportDate ?? null) === null
            ? 'not_at_case_step'
            : null;
        case 'certification-agreement':
          await this.audit.agreementDraftContextWithinTransaction(context);
          return null;
      }
    } catch (error) {
      if (
        error instanceof ConflictException ||
        error instanceof ForbiddenException
      )
        return 'not_at_case_step';
      throw error;
    }
  }

  /** Refuses a family the member may not draft at the Case step. */
  private async requireDraftable(
    actor: ActorContext,
    scope: SelectionScope,
    family: AuditFormFamily,
    natives: NativeValues,
  ) {
    if (
      (await this.notDraftableReason(actor, scope, family, natives, true)) !==
      null
    )
      throw notDraftable();
  }

  /**
   * Values that carry a concordance key in the latest draft of each other
   * family, when that draft is still in review: an older draft is superseded,
   * an applied one is compared through its native record. A field a person
   * rejected is skipped, and a corrected field compares the person's value,
   * also when the agent left it to complete.
   */
  private async draftConcordance(
    actor: ActorContext,
    scope: SelectionScope,
    family: AuditFormFamily,
  ): Promise<ConcordanceValue[]> {
    const latest = await this.database.connection
      .selectDistinctOn([auditFormDrafts.family], {
        id: auditFormDrafts.id,
        family: auditFormDrafts.family,
        modelVersion: auditFormDrafts.modelVersion,
        status: auditFormDrafts.status,
      })
      .from(auditFormDrafts)
      .where(
        and(
          eq(auditFormDrafts.workspaceId, actor.workspaceId),
          eq(auditFormDrafts.companyId, scope.companyId),
          eq(auditFormDrafts.caseId, scope.caseRow.id),
          ne(auditFormDrafts.family, family),
        ),
      )
      .orderBy(
        auditFormDrafts.family,
        desc(auditFormDrafts.createdAt),
        desc(auditFormDrafts.id),
      );
    const others = latest.filter((draft) => draft.status === 'in_review');
    if (!others.length) return [];
    const { fields, reviews } = await this.reviews.fieldsWithinTransaction(
      actor,
      { companyId: scope.companyId, draftIds: others.map((draft) => draft.id) },
    );
    const values: ConcordanceValue[] = [];
    for (const draft of others) {
      const model = knownFormModel(draft.family, draft.modelVersion);
      const decided = latestReviews(
        reviews.filter((review) => review.draftId === draft.id),
      );
      for (const field of fields) {
        if (field.draftId !== draft.id) continue;
        // The person's latest decision first: a rejection drops the field and
        // a correction gives its value, even for a field the agent left to
        // complete or PRISMA rejected. Otherwise the agent's proposal counts
        // unless PRISMA rejected it.
        const review = decided.get(field.fieldKey);
        if (review?.decision === 'reject') continue;
        const value =
          review?.decision === 'correct' && review.replacementValue !== null
            ? review.replacementValue
            : field.status === 'proposed' && field.outcome !== 'rejected'
              ? field.value
              : null;
        if (value === null) continue;
        const concordanceKey =
          model?.fields.find((entry) => entry.key === field.fieldKey)
            ?.concordanceKey ?? null;
        if (concordanceKey !== null)
          values.push({
            concordanceKey,
            family: draft.family,
            fieldKey: field.fieldKey,
            value,
          });
      }
    }
    return values;
  }

  preparationBrief(
    actor: ActorContext,
    labels: DeclaredAgentLabels,
    selectionIdValue: unknown,
  ) {
    const trace = new InteractionTrace(actor, 'get_preparation_brief', labels);
    return this.interactions.traced(trace, () => {
      const selectionId = requireUuid(selectionIdValue);
      trace.targets = { selectionId };
      return this.read(async () => {
        const scope = await this.scope.selectionWithinTransaction(
          actor,
          selectionId,
          { lock: false, dossierWrite: false },
        );
        const caseId = scope.caseRow.id;
        trace.caseId = caseId;
        const families = await this.reviews.authorizedFamiliesWithinTransaction(
          actor,
          false,
        );
        const view = await hidden(() =>
          this.dossierPieces.listWithinTransaction(actor, scope, false),
        );
        const findings = dossierFindings(view);
        const pieces = new Map(
          view.pieces.map((piece) => [piece.pieceId, piece]),
        );
        const current = {
          caseRevision: scope.caseRow.revision,
          readingSnapshotHash: view.readingSnapshotHash,
        };
        const latest = families.length
          ? await this.database.connection
              .selectDistinctOn([auditFormDrafts.family])
              .from(auditFormDrafts)
              .where(
                and(
                  eq(auditFormDrafts.workspaceId, actor.workspaceId),
                  eq(auditFormDrafts.companyId, scope.companyId),
                  eq(auditFormDrafts.caseId, caseId),
                  inArray(auditFormDrafts.family, families),
                ),
              )
              .orderBy(
                auditFormDrafts.family,
                desc(auditFormDrafts.createdAt),
                desc(auditFormDrafts.id),
              )
          : [];
        const fieldKey = [
          auditFormDraftFields.draftId,
          auditFormDraftFields.fieldKey,
        ];
        const fields = latest.length
          ? await this.database.connection
              .selectDistinctOn(fieldKey, {
                draftId: auditFormDraftFields.draftId,
                fieldKey: auditFormDraftFields.fieldKey,
                status: auditFormDraftFields.status,
                outcome: auditFormDraftFields.outcome,
                value: auditFormDraftFields.value,
                citations: auditFormDraftFields.citations,
                review: auditDraftFieldReviews.decision,
              })
              .from(auditFormDraftFields)
              .leftJoin(
                auditDraftFieldReviews,
                and(
                  eq(
                    auditDraftFieldReviews.workspaceId,
                    auditFormDraftFields.workspaceId,
                  ),
                  eq(
                    auditDraftFieldReviews.companyId,
                    auditFormDraftFields.companyId,
                  ),
                  eq(
                    auditDraftFieldReviews.draftId,
                    auditFormDraftFields.draftId,
                  ),
                  eq(
                    auditDraftFieldReviews.fieldKey,
                    auditFormDraftFields.fieldKey,
                  ),
                ),
              )
              .where(
                and(
                  eq(auditFormDraftFields.workspaceId, actor.workspaceId),
                  eq(auditFormDraftFields.companyId, scope.companyId),
                  inArray(
                    auditFormDraftFields.draftId,
                    latest.map((draft) => draft.id),
                  ),
                ),
              )
              .orderBy(...fieldKey, desc(auditDraftFieldReviews.draftRevision))
          : [];
        const natives = await this.native.snapshotWithinTransaction(actor, {
          companyId: scope.companyId,
          caseId,
        });
        const briefs = [];
        for (const family of families) {
          const model = currentFormModel(family);
          const draft = latest.find((row) => row.family === family);
          const draftable =
            (await this.notDraftableReason(
              actor,
              scope,
              family,
              natives.values,
              false,
            )) === null;
          briefs.push(
            preparationFamily({
              model,
              draftable,
              nativeStep: natives.steps.get(family) ?? null,
              current,
              draft,
              fields: fields.filter((row) => row.draftId === draft?.id),
              findings,
              pieces,
            }),
          );
        }
        await this.interactions.recordWithinTransaction(trace, {
          companyId: scope.companyId,
        });
        return {
          caseId,
          ...current,
          coverage: preparationCoverage(view, findings),
          families: briefs,
        };
      });
    });
  }

  listDrafts(
    actor: ActorContext,
    labels: DeclaredAgentLabels,
    selectionIdValue: unknown,
    submissionKeyValue?: unknown,
  ) {
    const trace = new InteractionTrace(actor, 'get_drafts', labels);
    return this.interactions.traced(trace, () => {
      const selectionId = requireUuid(selectionIdValue);
      const submissionKey = optionalSubmissionKey(submissionKeyValue);
      trace.targets = { selectionId };
      return this.read(async () => {
        const scope = await this.scope.selectionWithinTransaction(
          actor,
          selectionId,
          { lock: false, dossierWrite: false },
        );
        trace.caseId = scope.caseRow.id;
        // As the human channel: only the families whose native authority the
        // actor holds, filtered before the limit, so a hidden family's drafts
        // and reviews are indistinguishable from absent ones.
        const families = await this.reviews.authorizedFamiliesWithinTransaction(
          actor,
          false,
        );
        const drafts = families.length
          ? await this.database.connection
              .select()
              .from(auditFormDrafts)
              .where(
                and(
                  eq(auditFormDrafts.workspaceId, actor.workspaceId),
                  eq(auditFormDrafts.companyId, scope.companyId),
                  eq(auditFormDrafts.caseId, scope.caseRow.id),
                  inArray(auditFormDrafts.family, families),
                  submissionKey === undefined
                    ? undefined
                    : and(
                        eq(
                          auditFormDrafts.actorMembershipId,
                          actor.workspaceMembershipId,
                        ),
                        eq(auditFormDrafts.idempotencyKey, submissionKey),
                      ),
                ),
              )
              .orderBy(
                desc(auditFormDrafts.createdAt),
                desc(auditFormDrafts.id),
              )
              .limit(DRAFT_LIST_LIMIT)
          : [];
        // An ordinary list keeps its bounded historical view. For an exact
        // recovery compare the immutable submission to the currently visible pieces.
        const currentReading =
          submissionKey !== undefined && drafts.length > 0
            ? await hidden(() =>
                this.dossierPieces.listWithinTransaction(actor, scope, false),
              )
            : null;
        const ids = drafts.map((draft) => draft.id);
        const fields = ids.length
          ? await this.database.connection
              .select()
              .from(auditFormDraftFields)
              .where(
                and(
                  eq(auditFormDraftFields.workspaceId, actor.workspaceId),
                  eq(auditFormDraftFields.companyId, scope.companyId),
                  inArray(auditFormDraftFields.draftId, ids),
                ),
              )
          : [];
        const reviews = ids.length
          ? await this.database.connection
              .select()
              .from(auditDraftFieldReviews)
              .where(
                and(
                  eq(auditDraftFieldReviews.workspaceId, actor.workspaceId),
                  eq(auditDraftFieldReviews.companyId, scope.companyId),
                  inArray(auditDraftFieldReviews.draftId, ids),
                ),
              )
              .orderBy(desc(auditDraftFieldReviews.draftRevision))
          : [];
        await this.interactions.recordWithinTransaction(trace, {
          companyId: scope.companyId,
        });
        return {
          drafts: drafts.map((draft) => ({
            draftId: draft.id,
            family: draft.family,
            modelVersion: draft.modelVersion,
            ...(currentReading && {
              recovery: {
                caseRevision: draft.caseRevision,
                readingSnapshotHash: draft.readingSnapshotHash,
                freshness: draftFreshness(draft, {
                  modelVersion: currentFormModel(draft.family).modelVersion,
                  caseRevision: scope.caseRow.revision,
                  readingSnapshotHash: currentReading.readingSnapshotHash,
                }),
              },
            }),
            status: draft.status,
            revision: draft.revision,
            createdAt: draft.createdAt.toISOString(),
            fields: inModelOrder(
              knownFormModel(draft.family, draft.modelVersion),
              fields
                .filter((field) => field.draftId === draft.id)
                .map((field) => {
                  // Reviews are ordered newest first: the first is the latest.
                  const review = reviews.find(
                    (entry) =>
                      entry.draftId === draft.id &&
                      entry.fieldKey === field.fieldKey,
                  );
                  return {
                    key: field.fieldKey,
                    status: field.status,
                    // The human channel's rule: what the agent proposed,
                    // unless validation rejected it.
                    proposedValue:
                      field.status === 'proposed' &&
                      field.outcome !== 'rejected'
                        ? field.value
                        : null,
                    outcome: field.outcome,
                    codes: field.codes,
                    review: review
                      ? {
                          decision: review.decision,
                          replacementValue:
                            review.decision === 'correct'
                              ? review.replacementValue
                              : null,
                          reasonCode: review.reasonCode,
                          scope: review.scope,
                        }
                      : null,
                  };
                }),
            ),
          })),
        };
      });
    });
  }
}

/** Recorded native values of every family that carry a concordance key. */
function nativeConcordance(natives: NativeValues): ConcordanceValue[] {
  const values: ConcordanceValue[] = [];
  for (const [family, recorded] of natives) {
    for (const field of currentFormModel(family).fields) {
      const value = recorded[field.key] ?? null;
      if (field.concordanceKey !== null && value !== null)
        values.push({
          concordanceKey: field.concordanceKey,
          family,
          fieldKey: field.key,
          value,
        });
    }
  }
  return values;
}
