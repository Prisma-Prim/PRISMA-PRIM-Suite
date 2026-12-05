import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, eq } from 'drizzle-orm';
import type { ActorContext } from '../access/access.types.js';
import { CertificationAuditService } from '../certification/certification-audit.service.js';
import { CertificationDecisionService } from '../certification/certification-decision.service.js';
import { CertificationService } from '../certification/certification.service.js';
import { SERVER_CLOCK, type ServerClock } from '../clock/server-clock.js';
import { commandFingerprint } from '../command/idempotent-command.js';
import { DatabaseContext } from '../database/database-context.js';
import { auditFormDrafts } from '../database/schema/audit-assistance.js';
import { certificationStepVersions } from '../database/schema/certification.js';
import { idempotencyConflict } from './audit-agent.service.js';
import {
  appliedValues,
  mergedNativeBody,
  type FieldDecision,
} from './apply-payload.js';
import { normalizeValue } from './draft-validation.js';
import { nativeFieldValues, type AuditFormFamily } from './form-models.js';
import { nativeRecord } from './native-records.js';
import {
  applyReceipt,
  parseApplyCommand,
  type ApplyReceipt,
} from './review-contract.js';
import { AuditAssistanceReceipts } from './review-receipts.js';
import { conflict, idempotencyKey, pathId, refused } from './review-http.js';
import {
  AuditDraftReviews,
  latestReviews,
  type DraftRow,
} from './review.service.js';

/** The failure a native command states, as its own code and message. */
function nativeFailure(error: HttpException): {
  code: string | null;
  message: string | null;
} {
  const response = error.getResponse();
  if (typeof response === 'string') return { code: null, message: response };
  const map = new Map(Object.entries(response));
  const code = map.get('code');
  const message = map.get('message');
  return {
    code: typeof code === 'string' ? code : null,
    message: typeof message === 'string' ? message : null,
  };
}

/** The Case revision a native certification command answers with. */
function caseRevision(response: unknown): number | null {
  if (!response || typeof response !== 'object' || Array.isArray(response))
    return null;
  const revision = new Map(Object.entries(response)).get('revision');
  return typeof revision === 'number' && Number.isSafeInteger(revision)
    ? revision
    : null;
}

/**
 * Applies the reviewed values of one draft through the family's native
 * certification command (agent audit assistance PRD §9). One transaction on
 * one connection holds the draft lock, the native command (which rechecks its
 * own authority and the bound Case revision, records its Activity event and
 * keeps its own receipt under a key derived from the apply key), the draft's
 * applied state and the apply receipt: they commit or roll back together.
 */
@Injectable()
export class AuditDraftApplication {
  constructor(
    private readonly database: DatabaseContext,
    private readonly reviews: AuditDraftReviews,
    private readonly receipts: AuditAssistanceReceipts,
    private readonly certification: CertificationService,
    private readonly audit: CertificationAuditService,
    private readonly decision: CertificationDecisionService,
    @Inject(SERVER_CLOCK) private readonly clock: ServerClock,
  ) {}

  apply(
    actor: ActorContext,
    draftIdValue: unknown,
    body: unknown,
    keyValue: string | undefined,
  ): Promise<ApplyReceipt> {
    const draftId = pathId(draftIdValue);
    const key = idempotencyKey(keyValue);
    const command = parseApplyCommand(body);
    if (command === null)
      throw refused('invalid_apply', 'The apply command is not well formed.');
    const fingerprint = commandFingerprint({
      operation: 'draft.applied',
      draftId,
      command,
    });
    // No share lock on the Case or its grants here: the native command, in
    // this same transaction, takes the Case for update and rechecks its
    // authority under share locks.
    return this.database.transaction(async () => {
      const companyId = await this.reviews.companyWithinTransaction(
        actor,
        false,
      );
      const event = {
        companyId,
        key,
        fingerprint,
        action: 'draft.applied',
      } as const;
      const replayed = await this.receipts.replayWithinTransaction(
        actor,
        event,
        applyReceipt,
      );
      if (replayed) return replayed;
      const { draft, model, scope } = await this.reviews.draftWithinTransaction(
        actor,
        { companyId, draftId, lock: false, lockDraft: true },
      );
      if (draft.status !== 'in_review')
        throw conflict('draft_closed', 'The draft is no longer in review.');
      if (draft.revision !== command.expectedRevision)
        throw conflict('stale_draft', 'The draft changed; reload it.');
      const steps = await this.database.connection
        .select()
        .from(certificationStepVersions)
        .where(
          and(
            eq(certificationStepVersions.workspaceId, actor.workspaceId),
            eq(certificationStepVersions.companyId, companyId),
            eq(certificationStepVersions.caseId, draft.caseId),
          ),
        )
        .orderBy(asc(certificationStepVersions.caseRevision));
      const record = nativeRecord(steps, draft.family);
      // The first record of a form needs fields only a person fills in, and
      // apply never writes those: that record is made in the native form.
      if (record.value === null)
        throw conflict(
          'first_record_needed',
          'The first record of this form must be made in the native form, because it needs fields only a person fills in; nothing was written.',
        );
      const { fields, reviews } = await this.reviews.fieldsWithinTransaction(
        actor,
        { companyId, draftIds: [draftId] },
      );
      const decisions = new Map<string, FieldDecision>();
      for (const [fieldKey, review] of latestReviews(reviews)) {
        const row = fields.find((field) => field.fieldKey === fieldKey);
        if (review.decision === 'accept')
          decisions.set(fieldKey, {
            decision: 'accept',
            proposedValue:
              row && row.status === 'proposed' && row.outcome !== 'rejected'
                ? row.value
                : null,
          });
        else if (
          review.decision === 'correct' &&
          review.replacementValue !== null
        )
          decisions.set(fieldKey, {
            decision: 'correct',
            replacementValue: review.replacementValue,
          });
        else decisions.set(fieldKey, { decision: 'reject' });
      }
      const values = appliedValues(model, decisions);
      if (!values.length)
        throw conflict(
          'nothing_to_apply',
          'Accept or correct at least one field before applying.',
        );
      // Values the native record already holds would only add false history,
      // and for a Stage report clear its certification body approval. Only on
      // the bound Case revision: the native command refuses a changed Case as
      // stale, whatever the values.
      const current = nativeFieldValues(record);
      if (
        scope.caseRow.revision === draft.caseRevision &&
        values.every(({ field, value }) => {
          const native = current[field.key] ?? null;
          return native !== null && normalizeValue(field, native) === value;
        })
      )
        throw conflict(
          'nothing_to_apply',
          'The reviewed values already match the native record; nothing was written.',
        );
      const nativeBody = mergedNativeBody({
        record,
        values,
        expectedRevision: draft.caseRevision,
        reason: `Reviewed agent proposals applied (draft ${draft.id}).`,
      });
      const response = await this.nativeCommand(actor, draft, {
        body: nativeBody,
        key: createHash('sha256')
          .update(JSON.stringify(['audit-assistance-apply', draft.id, key]))
          .digest('hex'),
      });
      const appliedCaseRevision = caseRevision(response);
      if (appliedCaseRevision === null)
        throw new InternalServerErrorException();
      const updated = await this.database.connection
        .update(auditFormDrafts)
        .set({
          status: 'applied',
          appliedCaseRevision,
          appliedAt: this.clock.now(),
          appliedBy: actor.workspaceMembershipId,
        })
        .where(
          and(
            eq(auditFormDrafts.workspaceId, actor.workspaceId),
            eq(auditFormDrafts.companyId, companyId),
            eq(auditFormDrafts.id, draft.id),
            eq(auditFormDrafts.status, 'in_review'),
          ),
        )
        .returning({ id: auditFormDrafts.id });
      if (updated.length !== 1) throw new InternalServerErrorException();
      const result: ApplyReceipt = { draftId, appliedCaseRevision };
      await this.receipts.recordWithinTransaction(actor, {
        ...event,
        targetId: draftId,
        receipt: result,
      });
      return result;
    });
  }

  /** The family's native command; its refusals become the human channel's. */
  private async nativeCommand(
    actor: ActorContext,
    draft: DraftRow,
    input: { body: Record<string, unknown>; key: string },
  ): Promise<unknown> {
    try {
      return await this.dispatch(actor, draft.family, {
        caseId: draft.caseId,
        ...input,
      });
    } catch (error) {
      if (error instanceof NotFoundException) throw new NotFoundException();
      if (
        error instanceof ConflictException ||
        error instanceof BadRequestException ||
        error instanceof ForbiddenException
      ) {
        const failure = nativeFailure(error);
        if (failure.code === 'STALE_VERSION')
          throw conflict(
            'stale_case',
            'The Case changed since the agent drafted; nothing was written.',
          );
        if (failure.code === 'IDEMPOTENCY_CONFLICT')
          throw idempotencyConflict();
        // The native record already holds the reviewed values: the native
        // command refuses a correction that would only add false history.
        if (failure.code === 'CERTIFICATION_CORRECTION_UNCHANGED')
          throw conflict(
            'nothing_to_apply',
            'The reviewed values already match the native record; nothing was written.',
          );
        throw new ConflictException({
          code: 'native_refused',
          message: 'The native form refused the reviewed values.',
          failures: [
            error instanceof ForbiddenException
              ? {
                  code: 'native_forbidden',
                  message: 'Your role cannot record this native form.',
                }
              : failure,
          ],
        });
      }
      throw error;
    }
  }

  /** The family's native command, in the apply's own transaction. */
  private dispatch(
    actor: ActorContext,
    family: AuditFormFamily,
    input: { caseId: string; body: Record<string, unknown>; key: string },
  ): Promise<unknown> {
    const command = { actor, ...input };
    switch (family) {
      case 'certification-application':
        return this.certification.recordApplicationWithinTransaction(command);
      case 'stage-1-plan':
        return this.audit.planStageWithinTransaction({
          ...command,
          stage: 'stage_1',
        });
      case 'stage-2-plan':
        return this.audit.planStageWithinTransaction({
          ...command,
          stage: 'stage_2',
        });
      case 'stage-1-report':
        return this.audit.reportStageWithinTransaction({
          ...command,
          stage: 'stage_1',
        });
      case 'stage-2-report':
        return this.audit.reportStageWithinTransaction({
          ...command,
          stage: 'stage_2',
        });
      case 'certificate-data':
        return this.decision.recordCertificateDataWithinTransaction(command);
    }
  }
}
