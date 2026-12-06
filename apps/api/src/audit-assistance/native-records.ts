import { Injectable } from '@nestjs/common';
import { and, asc, eq } from 'drizzle-orm';
import type { ActorContext } from '../access/access.types.js';
import {
  agreementVersion,
  applicationVersion,
  certificateDataVersion,
  certificateDraftApprovalVersion,
  clientOpinionVersion,
  latest,
  reviewVersion,
  stage1Version,
  stage2Version,
  stagePlanVersion,
  type StepRow,
} from '../certification/certification-case-versions.js';
import { approvalNeedsRenewal } from '../certification/certification-release.js';
import { DatabaseContext } from '../database/database-context.js';
import { certificationStepVersions } from '../database/schema/certification.js';
import {
  AUDIT_FORM_FAMILIES,
  nativeFieldValues,
  type AuditFormFamily,
  type NativeFormRecord,
} from './form-models.js';

/** The latest recorded native value of each family, decoded by the certification read model. */
export function nativeRecord(
  steps: readonly StepRow[],
  family: AuditFormFamily,
): NativeFormRecord {
  switch (family) {
    case 'certification-application': {
      const row = latest(steps, 'application');
      return { family, value: row ? applicationVersion(row).value : null };
    }
    case 'stage-1-plan': {
      const row = latest(steps, 'stage_1_plan');
      return { family, value: row ? stagePlanVersion(row).value : null };
    }
    case 'stage-2-plan': {
      const row = latest(steps, 'stage_2_plan');
      return { family, value: row ? stagePlanVersion(row).value : null };
    }
    case 'stage-1-report': {
      const row = latest(steps, 'stage_1_report');
      return { family, value: row ? stage1Version(row).value : null };
    }
    case 'stage-2-report': {
      const row = latest(steps, 'stage_2_report');
      return { family, value: row ? stage2Version(row).value : null };
    }
    case 'certificate-data': {
      const row = latest(steps, 'certificate_data');
      return { family, value: row ? certificateDataVersion(row).value : null };
    }
    case 'certification-agreement': {
      const row = latest(steps, 'agreement');
      return { family, value: row ? agreementVersion(row).value : null };
    }
  }
}

export type NativeValues = ReadonlyMap<
  AuditFormFamily,
  Record<string, string | null>
>;

/** PRD §6.1: whether a family's native step is recorded, and validated by its native act. */
export interface NativeStep {
  state: 'not_recorded' | 'recorded' | 'validated';
  validationAct:
    | 'application_review_accepted'
    | 'stage_report_certification_body_approval'
    | 'certificate_draft_approved'
    | 'no_validation_act';
}

/** Reads the native validation act; a draft application only ever produces `recorded`. */
export function nativeStep(
  steps: readonly StepRow[],
  family: AuditFormFamily,
): NativeStep {
  switch (family) {
    case 'certification-application': {
      const validationAct = 'application_review_accepted';
      const application = latest(steps, 'application');
      if (!application) return { state: 'not_recorded', validationAct };
      const review = latest(steps, 'application_review');
      // Only an accepted review of the latest application version validates it.
      const validated =
        review !== undefined &&
        review.caseRevision > application.caseRevision &&
        reviewVersion(review).value.outcome === 'accepted';
      return { state: validated ? 'validated' : 'recorded', validationAct };
    }
    case 'stage-1-plan':
    case 'stage-2-plan': {
      const plan = latest(
        steps,
        family === 'stage-1-plan' ? 'stage_1_plan' : 'stage_2_plan',
      );
      return {
        state: plan ? 'recorded' : 'not_recorded',
        validationAct: 'no_validation_act',
      };
    }
    // The signed agreement is recorded as signed; no later act validates it.
    case 'certification-agreement':
      return {
        state: latest(steps, 'agreement') ? 'recorded' : 'not_recorded',
        validationAct: 'no_validation_act',
      };
    case 'stage-1-report':
    case 'stage-2-report': {
      const validationAct = 'stage_report_certification_body_approval';
      const report = latest(
        steps,
        family === 'stage-1-report' ? 'stage_1_report' : 'stage_2_report',
      );
      if (!report) return { state: 'not_recorded', validationAct };
      const approval =
        family === 'stage-1-report'
          ? stage1Version(report).value.certificationBodyApproval
          : stage2Version(report).value.certificationBodyApproval;
      return { state: approval ? 'validated' : 'recorded', validationAct };
    }
    case 'certificate-data': {
      const validationAct = 'certificate_draft_approved';
      const data = latest(steps, 'certificate_data');
      if (!data) return { state: 'not_recorded', validationAct };
      const draft = latest(steps, 'certificate_draft');
      const row = latest(steps, 'certificate_draft_approval');
      const approval = row ? certificateDraftApprovalVersion(row) : undefined;
      // The latest client opinion on the current draft, as the native release
      // view reads it: one recorded after the approval needs a new approval.
      const opinion = steps
        .filter((step) => step.step === 'client_opinion')
        .map(clientOpinionVersion)
        .filter((entry) => entry.value.draftVersionId === draft?.id)
        .at(-1);
      // The approval of the current draft, itself made after the latest data.
      const validated =
        draft !== undefined &&
        approval !== undefined &&
        draft.caseRevision > data.caseRevision &&
        approval.value.draftVersionId === draft.id &&
        !approvalNeedsRenewal({ approval, opinion });
      return { state: validated ? 'validated' : 'recorded', validationAct };
    }
  }
}

/** Native values of a Case the caller has already authorized, in the caller's transaction. */
@Injectable()
export class AuditNativeRecords {
  constructor(private readonly database: DatabaseContext) {}

  async valuesWithinTransaction(
    actor: ActorContext,
    input: { companyId: string; caseId: string },
  ): Promise<NativeValues> {
    return nativeValues(await this.stepsWithinTransaction(actor, input));
  }

  /** Recorded values and the native step state of every family. */
  async snapshotWithinTransaction(
    actor: ActorContext,
    input: { companyId: string; caseId: string },
  ): Promise<{
    values: NativeValues;
    steps: ReadonlyMap<AuditFormFamily, NativeStep>;
  }> {
    const steps = await this.stepsWithinTransaction(actor, input);
    return {
      values: nativeValues(steps),
      steps: new Map(
        AUDIT_FORM_FAMILIES.map((family) => [
          family,
          nativeStep(steps, family),
        ]),
      ),
    };
  }

  private async stepsWithinTransaction(
    actor: ActorContext,
    input: { companyId: string; caseId: string },
  ): Promise<StepRow[]> {
    return this.database.connection
      .select()
      .from(certificationStepVersions)
      .where(
        and(
          eq(certificationStepVersions.workspaceId, actor.workspaceId),
          eq(certificationStepVersions.companyId, input.companyId),
          eq(certificationStepVersions.caseId, input.caseId),
        ),
      )
      .orderBy(asc(certificationStepVersions.caseRevision));
  }
}

function nativeValues(steps: readonly StepRow[]): NativeValues {
  return new Map(
    AUDIT_FORM_FAMILIES.map((family) => [
      family,
      nativeFieldValues(nativeRecord(steps, family)),
    ]),
  );
}
