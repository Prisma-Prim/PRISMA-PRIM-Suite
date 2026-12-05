import type { ClarityTone } from '../components/ClarityBadge';
import {
  codeKey,
  fieldLabelKey,
  type AgentReviewMessageKey,
} from './agent-review.copy';
import type {
  DraftField,
  FormFamily,
  NativeStep,
  PieceApproval,
  PieceOrigin,
  PieceProvenance,
  PieceReadingState,
  ReasonCode,
  ReviewDecision,
  RuleDecision,
  RuleKind,
  RuleStatus,
} from './agent-review-response';

type Copy = (key: AgentReviewMessageKey) => string;

export function familyLabel(copy: Copy, family: FormFamily): string {
  switch (family) {
    case 'certification-application':
      return copy('familyApplication');
    case 'stage-1-plan':
      return copy('familyStage1Plan');
    case 'stage-2-plan':
      return copy('familyStage2Plan');
    case 'stage-1-report':
      return copy('familyStage1Report');
    case 'stage-2-report':
      return copy('familyStage2Report');
    case 'certificate-data':
      return copy('familyCertificateData');
    case 'certification-agreement':
      return copy('familyAgreement');
  }
  return unexpected(family);
}

/** A field's localized label, or its key when the catalogue does not know it. */
export function fieldLabel(copy: Copy, labelKey: string): string {
  const key = fieldLabelKey(labelKey);
  return key === undefined ? labelKey : copy(key);
}

export function reasonLabel(copy: Copy, reason: ReasonCode): string {
  return copy(`reason_${reason}`);
}

export function decisionLabel(copy: Copy, decision: ReviewDecision): string {
  switch (decision) {
    case 'accept':
      return copy('decisionAccept');
    case 'reject':
      return copy('decisionReject');
    case 'correct':
      return copy('decisionCorrect');
  }
  return unexpected(decision);
}

export function ruleKindLabel(copy: Copy, kind: RuleKind): string {
  return copy(`kind_${kind}`);
}

export function ruleStatusLabel(copy: Copy, status: RuleStatus): string {
  return copy(`status_${status}`);
}

export function ruleStatusTone(status: RuleStatus): ClarityTone {
  switch (status) {
    case 'suggested':
      return 'info';
    case 'active':
      return 'success';
    case 'disabled':
    case 'dismissed':
      return 'neutral';
  }
  return unexpected(status);
}

export function ruleDecisionLabel(copy: Copy, decision: RuleDecision): string {
  return copy(`ruleDecision_${decision}`);
}

/** Where an answer was given; a channel this screen does not name yet is shown as recorded. */
export function channelLabel(copy: Copy, channel: string): string {
  return channel === 'human_channel' ? copy('channel_human_channel') : channel;
}

export function outcomeTone(outcome: DraftField['outcome']): ClarityTone {
  switch (outcome) {
    case 'accepted':
      return 'success';
    case 'flagged':
      return 'warning';
    case 'rejected':
      return 'danger';
  }
  return unexpected(outcome);
}

export function outcomeLabel(
  copy: Copy,
  outcome: DraftField['outcome'],
): string {
  switch (outcome) {
    case 'accepted':
      return copy('outcomeAccepted');
    case 'flagged':
      return copy('outcomeFlagged');
    case 'rejected':
      return copy('outcomeRejected');
  }
  return unexpected(outcome);
}

const MORE_CODES = /^more_codes:([1-9][0-9]*)$/u;

/**
 * A validation code in plain language; `more_codes:<n>` states how many codes
 * were left out, and an unknown code is named as it is.
 */
export function codeText(
  copy: Copy,
  format: (template: string, values: Record<string, string>) => string,
  code: string,
): string {
  const more = MORE_CODES.exec(code);
  if (more?.[1] !== undefined)
    return format(copy('code_more_codes'), { count: more[1] });
  // A malformed count is no count: the code is named as received.
  const key = code.startsWith('more_codes') ? undefined : codeKey(code);
  return key === undefined ? format(copy('code_unknown'), { code }) : copy(key);
}

export function provenanceLabel(
  copy: Copy,
  provenance: PieceProvenance,
): string {
  switch (provenance) {
    case 'as_uploaded':
      return copy('provenance_as_uploaded');
    case 'declared_original':
      return copy('provenance_declared_original');
    case 'declared_technical_copy':
      return copy('provenance_declared_technical_copy');
    case 'declared_generated':
      return copy('provenance_declared_generated');
  }
  return unexpected(provenance);
}

export function provenanceTone(provenance: PieceProvenance): ClarityTone {
  switch (provenance) {
    case 'as_uploaded':
      return 'neutral';
    case 'declared_original':
      return 'success';
    case 'declared_technical_copy':
      return 'warning';
    case 'declared_generated':
      return 'danger';
  }
  return unexpected(provenance);
}

export function originLabel(copy: Copy, origin: PieceOrigin): string {
  return origin === 'generated'
    ? copy('origin_generated')
    : copy('origin_received');
}

export function approvalLabel(copy: Copy, approval: PieceApproval): string {
  switch (approval) {
    case 'official':
      return copy('approval_official');
    case 'draft':
      return copy('approval_draft');
    case 'superseded':
      return copy('approval_superseded');
  }
  return unexpected(approval);
}

/** How PRISMA read a piece, in words; a partial reading says how much. */
export function readingLabel(
  copy: Copy,
  format: (template: string, values: Record<string, string>) => string,
  piece: Readonly<{
    state: PieceReadingState;
    unitsTotal: number;
    unitsReadable: number;
  }>,
): string {
  switch (piece.state) {
    case 'pending':
      return copy('reading_pending');
    case 'readable':
      return copy('reading_readable');
    case 'partial':
      return format(copy('reading_partial'), {
        readable: String(piece.unitsReadable),
        total: String(piece.unitsTotal),
      });
    case 'unreadable':
      return copy('reading_unreadable');
    case 'failed':
      return copy('reading_failed');
    case 'not_evaluated':
      return copy('reading_not_evaluated');
  }
  return unexpected(piece.state);
}

export function readingTone(state: PieceReadingState): ClarityTone {
  switch (state) {
    case 'readable':
      return 'success';
    case 'partial':
    case 'pending':
      return 'warning';
    case 'unreadable':
    case 'failed':
      return 'danger';
    case 'not_evaluated':
      return 'neutral';
  }
  return unexpected(state);
}

/** The native step in plain words: recorded is never presented as validated. */
export function nativeStepLabel(copy: Copy, step: NativeStep): string {
  switch (step.state) {
    case 'not_recorded':
      return copy('step_not_recorded');
    case 'recorded':
      return copy('step_recorded');
    case 'validated':
      return copy('step_validated');
  }
  return unexpected(step.state);
}

export function nativeStepTone(step: NativeStep): ClarityTone {
  switch (step.state) {
    case 'not_recorded':
      return 'neutral';
    case 'recorded':
      return 'warning';
    case 'validated':
      return 'success';
  }
  return unexpected(step.state);
}

export function validationActLabel(copy: Copy, step: NativeStep): string {
  switch (step.validationAct) {
    case 'application_review_accepted':
      return copy('act_application_review_accepted');
    case 'stage_report_certification_body_approval':
      return copy('act_stage_report_certification_body_approval');
    case 'certificate_draft_approved':
      return copy('act_certificate_draft_approved');
    case 'no_validation_act':
      return copy('act_no_validation_act');
  }
  return unexpected(step.validationAct);
}

function unexpected(value: never): never {
  throw new Error(`Unexpected agent review value: ${String(value)}`);
}
