import { describe, expect, it } from 'vitest';
import { AUDIT_FORM_FAMILIES } from '../database/schema/audit-assistance.js';
import {
  FORM_MODELS,
  currentFormModel,
  knownFormModel,
  nativeFieldValues,
  type NativeFormRecord,
} from './form-models.js';

function emptyRecord(
  family: (typeof AUDIT_FORM_FAMILIES)[number],
): NativeFormRecord {
  switch (family) {
    case 'certification-application':
      return { family, value: null };
    case 'stage-1-plan':
    case 'stage-2-plan':
      return { family, value: null };
    case 'stage-1-report':
      return { family, value: null };
    case 'stage-2-report':
      return { family, value: null };
    case 'certificate-data':
      return { family, value: null };
    case 'certification-agreement':
      return { family, value: null };
  }
}

describe('form model registry', () => {
  it.each(AUDIT_FORM_FAMILIES)(
    '%s has one current model whose keys are exactly its native values',
    (family) => {
      const model = currentFormModel(family);
      expect(model.certificationBodyLayout).toBe('unqualified');
      const keys = model.fields.map((field) => field.key);
      expect(new Set(keys).size).toBe(keys.length);
      expect(
        Object.keys(nativeFieldValues(emptyRecord(family))).sort(),
      ).toEqual([...keys].sort());
    },
  );

  it('keeps the superseded application model readable', () => {
    const v1 = knownFormModel(
      'certification-application',
      'prisma-iso22000-2018-application/v1',
    );
    expect(v1?.status).toBe('superseded');
    expect(v1?.fields.some((field) => field.key === 'submittedOn')).toBe(false);
    expect(currentFormModel('certification-application').modelVersion).toBe(
      'prisma-iso22000-2018-application/v2',
    );
  });

  it('never routes a human-judgement field through the engine', () => {
    for (const model of FORM_MODELS)
      for (const field of model.fields)
        if (field.evidence === 'human') expect(field.engineField).toBeNull();
  });
});
