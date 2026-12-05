import { describe, expect, it } from 'vitest';
import type { StepRow } from '../certification/certification-case-versions.js';
import {
  appliedValues,
  mergedNativeBody,
  type FieldDecision,
} from './apply-payload.js';
import { presentsAgentAudience } from './audit-assistance-web.controller.js';
import { currentFormModel } from './form-models.js';
import { nativeStep } from './native-records.js';
import {
  improvementObservations,
  type ObservationSource,
} from './improvement-observations.js';
import {
  parseProvenanceCommand,
  parseReviewCommand,
  parseRuleProposal,
} from './review-contract.js';

// Fictional identifiers only; no real Client data.
const REVIEW_A = '00000000-0000-4000-8000-00000000a001';
const REVIEW_B = '00000000-0000-4000-8000-00000000a002';
const ATTACHMENT = '00000000-0000-4000-8000-00000000f001';
const APPROVAL = {
  actedBy: 'Ana Fictiv',
  actedByFunction: 'Certification manager',
  actedOn: '2026-11-02',
  formAttachmentId: null,
};

function step(
  kind: StepRow['step'],
  caseRevision: number,
  payload: unknown,
): StepRow {
  return {
    id: `00000000-0000-4000-8000-${String(caseRevision).padStart(12, '0')}`,
    workspaceId: '00000000-0000-4000-8000-000000004001',
    companyId: '00000000-0000-4000-8000-000000001001',
    caseId: '00000000-0000-4000-8000-000000005001',
    step: kind,
    version: 1,
    caseRevision,
    payload,
    reason: null,
    actorMembershipId: '00000000-0000-4000-8000-000000003001',
    actorInternalUserId: '00000000-0000-4000-8000-000000002001',
    actorDisplayName: 'Ana Fictiv',
    recordedAt: new Date('2026-11-01T08:00:00.000Z'),
  };
}

function stage1Report(approved: boolean) {
  return {
    reportDate: '2026-11-01',
    documentReviewCompleted: true,
    conclusion: 'ready',
    conclusionNote: 'Fictional conclusion.',
    reportAttachmentId: ATTACHMENT,
    participantListAttachmentId: null,
    certificationBodyApproval: approved ? APPROVAL : null,
  } as const;
}

describe('review command decoder', () => {
  const accept = {
    expectedRevision: 2,
    fieldKey: 'declaredLegalName',
    decision: 'accept',
    scope: 'case_exception',
  };

  it('accepts only as a case exception without reason or replacement', () => {
    expect(parseReviewCommand(accept)).toEqual({ ...accept, note: null });
    expect(parseReviewCommand({ ...accept, scope: 'recurring' })).toBeNull();
    expect(
      parseReviewCommand({ ...accept, reasonCode: 'wrong_source' }),
    ).toBeNull();
    expect(parseReviewCommand({ ...accept, replacementValue: 'X' })).toBeNull();
  });

  it('refuses unknown keys, blank notes and a rejection carrying a value', () => {
    expect(parseReviewCommand({ ...accept, actor: 'someone' })).toBeNull();
    expect(parseReviewCommand({ ...accept, note: '   ' })).toBeNull();
    expect(
      parseReviewCommand({
        ...accept,
        decision: 'reject',
        reasonCode: 'wrong_source',
        replacementValue: 'X',
      }),
    ).toBeNull();
    expect(
      parseReviewCommand({
        ...accept,
        decision: 'correct',
        reasonCode: 'wrong_format',
        replacementValue: 'Fictional SRL',
        scope: 'recurring',
        note: '  Seen twice.  ',
      }),
    ).toEqual({
      expectedRevision: 2,
      fieldKey: 'declaredLegalName',
      decision: 'correct',
      reasonCode: 'wrong_format',
      replacementValue: 'Fictional SRL',
      scope: 'recurring',
      note: 'Seen twice.',
    });
  });
});

describe('provenance command decoder', () => {
  it('requires the reason of a technical copy and lowercases its original hash', () => {
    expect(parseProvenanceCommand({ kind: 'declared_technical_copy' })).toBe(
      null,
    );
    expect(
      parseProvenanceCommand({
        kind: 'declared_technical_copy',
        originalSha256: 'B'.repeat(64),
        note: '  Scanned from paper.  ',
      }),
    ).toEqual({
      kind: 'declared_technical_copy',
      originalSha256: 'b'.repeat(64),
      note: 'Scanned from paper.',
    });
  });

  it('names an original hash only for a technical copy and bounds the note', () => {
    expect(
      parseProvenanceCommand({
        kind: 'declared_original',
        originalSha256: 'b'.repeat(64),
      }),
    ).toBeNull();
    expect(
      parseProvenanceCommand({
        kind: 'declared_generated',
        note: 'x'.repeat(501),
      }),
    ).toBeNull();
    expect(parseProvenanceCommand({ kind: 'as_uploaded' })).toBeNull();
    expect(parseProvenanceCommand({ kind: 'declared_generated' })).toEqual({
      kind: 'declared_generated',
      originalSha256: null,
      note: null,
    });
  });
});

describe('rule proposal decoder', () => {
  const withoutSeverity = {
    kind: 'automatic_check',
    family: 'certification-application',
    fieldKey: 'declaredLegalName',
    parameters: { check: 'leave_empty_on_conflict' },
    sourceReviewIds: [REVIEW_A],
  };
  const proposal = { ...withoutSeverity, severity: 'flag' };

  it('ties severity to automatic checks and instructions to guidance', () => {
    expect(parseRuleProposal(proposal)?.severity).toBe('flag');
    expect(parseRuleProposal(withoutSeverity)).toBeNull();
    expect(
      parseRuleProposal({
        ...withoutSeverity,
        kind: 'agent_guidance',
        parameters: { preferPieceCategories: [] },
      }),
    ).toBeNull();
    expect(
      parseRuleProposal({
        ...withoutSeverity,
        kind: 'agent_guidance',
        parameters: { preferPieceCategories: [] },
        instruction: ' Prefer the signed questionnaire. ',
      })?.instruction,
    ).toBe('Prefer the signed questionnaire.');
  });

  it('refuses duplicate or malformed source reviews', () => {
    expect(
      parseRuleProposal({ ...proposal, sourceReviewIds: [REVIEW_A, REVIEW_A] }),
    ).toBeNull();
    expect(
      parseRuleProposal({ ...proposal, sourceReviewIds: ['not-a-review'] }),
    ).toBeNull();
    expect(parseRuleProposal({ ...proposal, sourceReviewIds: [] })).toBeNull();
  });
});

describe('apply payload', () => {
  const report = currentFormModel('stage-1-report');

  it('writes accepted and corrected cited values only', () => {
    const application = currentFormModel('certification-application');
    const values = appliedValues(
      application,
      new Map<string, FieldDecision>([
        [
          'declaredLegalName',
          { decision: 'accept', proposedValue: 'Fictional SRL' },
        ],
        [
          'requestedScope',
          { decision: 'correct', replacementValue: 'Fictional bakery' },
        ],
        ['totalHeadcount', { decision: 'reject' }],
      ]),
    );
    expect(values.map(({ field, value }) => [field.key, value])).toEqual([
      ['declaredLegalName', 'Fictional SRL'],
      ['requestedScope', 'Fictional bakery'],
    ]);
  });

  it('never carries a Stage report approval to the applied version', () => {
    const values = appliedValues(
      report,
      new Map<string, FieldDecision>([
        ['reportDate', { decision: 'accept', proposedValue: '2026-11-04' }],
        ['conclusion', { decision: 'accept', proposedValue: 'not_ready' }],
      ]),
    );
    expect(values.map(({ field }) => field.key)).toEqual(['reportDate']);
    const body = mergedNativeBody({
      record: { family: 'stage-1-report', value: stage1Report(true) },
      values,
      expectedRevision: 7,
      reason: 'Reviewed agent draft.',
    });
    expect(body).toEqual({
      ...stage1Report(false),
      expectedRevision: 7,
      reason: 'Reviewed agent draft.',
      reportDate: '2026-11-04',
    });
  });

  it('records a first version without a correction reason', () => {
    const body = mergedNativeBody({
      record: { family: 'stage-1-report', value: null },
      values: [],
      expectedRevision: 3,
      reason: 'Reviewed agent draft.',
    });
    expect(body).toEqual({
      expectedRevision: 3,
      certificationBodyApproval: null,
    });
  });
});

describe('applied native step', () => {
  it('records an applied Stage report without its earlier approval: recorded, not validated', () => {
    const approved = step('stage_1_report', 4, stage1Report(true));
    expect(nativeStep([approved], 'stage-1-report')).toEqual({
      state: 'validated',
      validationAct: 'stage_report_certification_body_approval',
    });
    const report = currentFormModel('stage-1-report');
    const { expectedRevision, reason, ...payload } = mergedNativeBody({
      record: { family: 'stage-1-report', value: stage1Report(true) },
      values: appliedValues(
        report,
        new Map<string, FieldDecision>([
          ['reportDate', { decision: 'accept', proposedValue: '2026-11-04' }],
        ]),
      ),
      expectedRevision: 4,
      reason: 'Reviewed agent draft.',
    });
    expect([expectedRevision, reason]).toEqual([4, 'Reviewed agent draft.']);
    expect(
      nativeStep(
        [approved, step('stage_1_report', 5, payload)],
        'stage-1-report',
      ),
    ).toEqual({
      state: 'recorded',
      validationAct: 'stage_report_certification_body_approval',
    });
  });
});

describe('improvement observations', () => {
  function source(overrides: Partial<ObservationSource>): ObservationSource {
    return {
      reviewId: REVIEW_A,
      draftId: '00000000-0000-4000-8000-00000000b001',
      fieldKey: 'declaredLegalName',
      draftRevision: 1,
      decision: 'reject',
      replacementValue: null,
      reasonCode: 'wrong_source',
      scope: 'case_exception',
      note: 'Cited the cover letter.',
      actorMembershipId: '00000000-0000-4000-8000-000000003001',
      recordedAt: new Date('2026-11-01T08:00:00.000Z'),
      caseId: '00000000-0000-4000-8000-000000005001',
      family: 'certification-application',
      modelVersion: 'prisma-iso22000-2018-application/v2',
      declaredClient: 'fictional-client',
      declaredModel: 'fictional-model',
      ruleSetFingerprint: 'f'.repeat(64),
      ...overrides,
    };
  }
  const person = (membershipId: string) => ({
    membershipId,
    displayName: 'Ana Fictiv',
  });

  it('keeps each field’s current decision and recurs across two Cases', () => {
    const groups = improvementObservations(
      [
        source({}),
        // A later accept of the same draft field retires the rejection.
        source({
          reviewId: REVIEW_B,
          draftRevision: 2,
          decision: 'accept',
          reasonCode: null,
        }),
        source({
          reviewId: '00000000-0000-4000-8000-00000000a003',
          draftId: '00000000-0000-4000-8000-00000000b002',
          caseId: '00000000-0000-4000-8000-000000005002',
        }),
        source({
          reviewId: '00000000-0000-4000-8000-00000000a004',
          draftId: '00000000-0000-4000-8000-00000000b003',
          caseId: '00000000-0000-4000-8000-000000005003',
        }),
        source({
          reviewId: '00000000-0000-4000-8000-00000000a005',
          draftId: '00000000-0000-4000-8000-00000000b004',
          fieldKey: 'requestedScope',
          reasonCode: 'omission',
          decision: 'correct',
          replacementValue: 'Fictional bakery',
          scope: 'recurring',
        }),
      ],
      person,
    );
    expect(
      groups.map((group) => [
        group.fieldKey,
        group.reasonCode,
        group.caseCount,
        group.reviewCount,
        group.recurring,
        group.markedRecurring,
      ]),
    ).toEqual([
      ['declaredLegalName', 'wrong_source', 2, 2, true, false],
      ['requestedScope', 'omission', 1, 1, true, true],
    ]);
  });
});

describe('agent audience refusal', () => {
  const token = (claims: unknown) =>
    `Bearer e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;

  it('recognizes the agent audience as a string or in a list', () => {
    expect(presentsAgentAudience(token({ aud: 'agent' }), 'agent')).toBe(true);
    expect(
      presentsAgentAudience(token({ aud: ['web', 'agent'] }), 'agent'),
    ).toBe(true);
  });

  it('lets other tokens through to the ordinary verification', () => {
    expect(presentsAgentAudience(token({ aud: 'web' }), 'agent')).toBe(false);
    expect(presentsAgentAudience(token({ aud: 'agent' }), undefined)).toBe(
      false,
    );
    expect(presentsAgentAudience('Bearer not-a-jwt', 'agent')).toBe(false);
    expect(presentsAgentAudience(undefined, 'agent')).toBe(false);
  });
});
