import { describe, expect, it } from 'vitest';
import { casePieces, improvementRules } from './agent-review-response';

// Fictional pieces of one Case; no real Client data.
const CASE_ID = '00000000-0000-4000-8000-000000005801';

function piece(index: number) {
  return {
    pieceId: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    documentTitle: `Fictional piece ${index}`,
    category: 'document:questionnaire',
    versionNumber: 1,
    kind: 'pdf',
    state: 'readable',
    unitsTotal: 1,
    unitsReadable: 1,
    sha256: 'a'.repeat(64),
    provenance: 'as_uploaded',
    origin: 'received',
    approval: 'official',
    declarations: [],
  };
}

function dossier(count: number) {
  return {
    caseId: CASE_ID,
    originalsEstablished: false,
    canDeclare: true,
    pieces: Array.from({ length: count }, (_, index) => piece(index + 1)),
  };
}

describe('Case pieces reader', () => {
  it('reads a dossier of as many pieces as the server lists, 1000', () => {
    expect(casePieces(dossier(1000)).pieces).toHaveLength(1000);
  });

  it('refuses a list longer than the server ever sends', () => {
    expect(() => casePieces(dossier(1001))).toThrow();
  });
});

// Fictional suggested rules of one field; no real Client data.
const PERSON = {
  membershipId: CASE_ID,
  displayName: 'Ion Popescu (fictional)',
};

function uuid(prefix: string, index: number) {
  return `00000000-0000-4000-${prefix}-${String(index).padStart(12, '0')}`;
}

/** A suggested rule resting on as many corrections as one rule stores, 100. */
function suggestedRule(index: number) {
  const origin = Array.from({ length: 100 }, (_, source) => ({
    reviewId: uuid('9000', index * 100 + source),
    caseId: CASE_ID,
    orderReference: `FICT-${String(index * 100 + source).padStart(4, '0')}`,
    reasonCode: 'unsupported_value',
    recordedAt: '2026-11-05T10:00:00.000Z',
  }));
  return {
    ruleId: uuid('8000', index),
    lineageId: uuid('8000', index),
    version: 1,
    kind: 'agent_guidance',
    family: 'certification-application',
    fieldKey: 'declaredLegalName',
    parameters: { preferPieceCategories: ['case:questionnaire'] },
    instruction: 'Fictional guidance.',
    severity: null,
    status: 'suggested',
    decisionRevision: 'a'.repeat(64),
    sourceReviewIds: origin.map((entry) => entry.reviewId),
    proposed: { by: PERSON, at: '2026-11-05T10:00:00.000Z' },
    origin,
    history: [],
    generatedInstruction: null,
  };
}

/** One question deciding `count` rules, citing every dossier they rest on. */
function rulesAsked(count: number) {
  const rules = Array.from({ length: count }, (_, index) =>
    suggestedRule(index),
  );
  return {
    questions: [
      {
        family: 'certification-application',
        fieldKey: 'declaredLegalName',
        ruleIds: rules.map((entry) => entry.ruleId),
        corrections: count * 100,
        orderReferences: rules.flatMap((entry) =>
          entry.origin.map((origin) => origin.orderReference),
        ),
        reasonCodes: ['unsupported_value'],
        sourceCategory: null,
        postponedAt: null,
      },
    ],
    rules,
    total: count,
    truncated: false,
  };
}

describe('Improvement rules reader', () => {
  it('reads a question about as many rules and dossiers as the server groups, 20 rules of 100 corrections', () => {
    const [question] = improvementRules(rulesAsked(20)).questions;
    expect(question?.orderReferences).toHaveLength(2000);
  });

  it('withholds only a question longer than the server ever groups, keeping its rules', () => {
    const asked = rulesAsked(20);
    const [question] = asked.questions;
    const read = improvementRules({
      ...asked,
      questions: [
        {
          ...question,
          orderReferences: [...(question?.orderReferences ?? []), 'FICT-EXTRA'],
        },
      ],
    });
    expect(read.questions).toHaveLength(0);
    expect(read.unreadableQuestions).toBe(1);
    expect(read.rules).toHaveLength(20);
  });

  it('withholds only an unreadable rule, by its identifier when valid', () => {
    const asked = rulesAsked(2);
    const [first, second] = asked.rules;
    const read = improvementRules({
      questions: [],
      rules: [first, { ...second, severity: 'fictional' }, { ruleId: 'x' }],
      total: 3,
      truncated: false,
    });
    expect(read.rules.map((entry) => entry.ruleId)).toEqual([first?.ruleId]);
    expect(read.unreadableRules).toEqual([second?.ruleId, null]);
  });

  it('withholds a rule answered on a channel the server never names', () => {
    const [answered] = rulesAsked(1).rules;
    const read = improvementRules({
      questions: [],
      rules: [
        {
          ...answered,
          status: 'active',
          history: [
            {
              decision: 'confirm',
              channel: 'fictional_channel',
              by: PERSON,
              at: '2026-11-06T10:00:00.000Z',
              replacedBy: null,
            },
          ],
        },
      ],
      total: 1,
      truncated: false,
    });
    expect(read.rules).toHaveLength(0);
    expect(read.unreadableRules).toEqual([answered?.ruleId]);
  });
});
