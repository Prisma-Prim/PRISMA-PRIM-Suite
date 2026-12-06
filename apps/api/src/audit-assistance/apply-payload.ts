import {
  nativeValue,
  type FormField,
  type FormModelVersion,
  type NativeFormRecord,
} from './form-models.js';
import type { NativeFormValue, ReviewDecision } from './review-contract.js';

/** One reviewed value to write: an accepted proposal or a human correction. */
export interface AppliedValue {
  field: FormField;
  value: string;
}

/** The latest decision on one field, as the apply command reads it. */
export type FieldDecision =
  | { decision: 'accept'; proposedValue: string | null }
  | { decision: 'correct'; replacementValue: string }
  | { decision: 'reject' };

/** Interpret one recorded review against the still-admissible proposal. */
export function fieldDecision(
  review: { decision: ReviewDecision; replacementValue: string | null },
  proposedValue: string | null,
): FieldDecision {
  if (review.decision === 'accept')
    return { decision: 'accept', proposedValue };
  if (review.decision === 'correct' && review.replacementValue !== null)
    return { decision: 'correct', replacementValue: review.replacementValue };
  return { decision: 'reject' };
}

/** The native Application command represents a used consultant explicitly. */
export function nativeFormValue(
  field: FormField,
  value: string,
): NativeFormValue {
  return field.target.record === 'ApplicationFacts' &&
    field.target.property === 'consultant'
    ? { used: true, name: value }
    : nativeValue(field, value);
}

/**
 * The values an apply writes: the latest accept (the proposed value) or
 * correct (the replacement) of each cited field. Human-only fields, rejected
 * fields and undecided fields are never written.
 */
export function appliedValues(
  model: FormModelVersion,
  decisions: ReadonlyMap<string, FieldDecision>,
): AppliedValue[] {
  const values: AppliedValue[] = [];
  for (const field of model.fields) {
    if (field.evidence !== 'cited') continue;
    const decision = decisions.get(field.key);
    if (!decision) continue;
    switch (decision.decision) {
      case 'accept':
        if (decision.proposedValue !== null)
          values.push({ field, value: decision.proposedValue });
        break;
      case 'correct':
        values.push({ field, value: decision.replacementValue });
        break;
      case 'reject':
        break;
    }
  }
  return values;
}

/**
 * The native command body of a family: the current native payload with the
 * applied values merged over it. A first record carries no reason; a new
 * version states `reason`. A Stage report's certification body approval is
 * never carried to the new version: applying only ever records (PRD §6.1).
 * The native command validates the result itself.
 */
export function mergedNativeBody(input: {
  record: NativeFormRecord;
  values: readonly AppliedValue[];
  expectedRevision: number;
  reason: string;
}): Record<string, unknown> {
  const { record, values } = input;
  const command = {
    expectedRevision: input.expectedRevision,
    ...(record.value === null ? {} : { reason: input.reason }),
  };
  switch (record.family) {
    case 'certification-application': {
      const facts: Record<string, unknown> = { ...(record.value ?? {}) };
      for (const { field, value } of values) {
        if (field.target.record !== 'ApplicationFacts') continue;
        facts[field.target.property] = nativeFormValue(field, value);
      }
      return { ...command, facts };
    }
    case 'stage-1-plan':
    case 'stage-2-plan': {
      const payload: Record<string, unknown> = { ...(record.value ?? {}) };
      for (const { field, value } of values)
        if (field.target.record === 'StagePlan')
          payload[field.target.property] = nativeValue(field, value);
      return { ...command, ...payload };
    }
    case 'stage-1-report': {
      const payload: Record<string, unknown> = { ...(record.value ?? {}) };
      for (const { field, value } of values)
        if (field.target.record === 'Stage1Report')
          payload[field.target.property] = nativeValue(field, value);
      // The certification body approved the earlier version, not this one.
      payload.certificationBodyApproval = null;
      return { ...command, ...payload };
    }
    case 'stage-2-report': {
      const payload: Record<string, unknown> = { ...(record.value ?? {}) };
      for (const { field, value } of values)
        if (field.target.record === 'Stage2Report')
          payload[field.target.property] = nativeValue(field, value);
      // The certification body approved the earlier version, not this one.
      payload.certificationBodyApproval = null;
      return { ...command, ...payload };
    }
    case 'certificate-data': {
      const base = record.value;
      const payload: Record<string, unknown> = base
        ? {
            agreedOn: base.agreedOn,
            agreementAttachmentId: base.agreementAttachmentId,
          }
        : {};
      // A draft covers the first recorded agreement language (form model).
      const [first, ...rest] = base?.texts ?? [];
      const text: Record<string, unknown> = { ...(first ?? {}) };
      let textChanged = false;
      for (const { field, value } of values) {
        if (field.target.record === 'CertificateText') {
          text[field.target.property] = nativeValue(field, value);
          textChanged = true;
        } else if (field.target.record === 'CertificateData')
          payload[field.target.property] = nativeValue(field, value);
      }
      payload.texts = first !== undefined || textChanged ? [text, ...rest] : [];
      return { ...command, ...payload };
    }
    case 'certification-agreement': {
      const payload: Record<string, unknown> = { ...(record.value ?? {}) };
      for (const { field, value } of values)
        if (field.target.record === 'CertificationAgreement')
          payload[field.target.property] = nativeValue(field, value);
      return { ...command, ...payload };
    }
  }
}
