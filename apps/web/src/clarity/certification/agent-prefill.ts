import type { ApplicationDraft } from '../../certification/certification-draft';
import type {
  FormFamily,
  NativeFormValue,
  PrefillField,
} from '../agent-review/agent-review-response';

/** The application draft's text inputs, each typed as the native value. */
const TEXT_PROPERTIES = [
  'submittedOn',
  'declaredLegalName',
  'declaredAddress',
  'requestedScope',
  'seasonalActivity',
  'otherCertifiedSystems',
  'outsourcedProcesses',
  'preferredAuditPeriod',
] as const;

/** The application draft's number inputs, which hold the number as typed. */
const NUMBER_PROPERTIES = [
  'haccpStudyCount',
  'totalHeadcount',
  'effectiveFte',
  'shiftCount',
] as const;

/**
 * The reviewed values of an application proposal as the application form's
 * own inputs, exactly as a person would type them. A value the form cannot
 * take as it stands is left out, so the person enters it.
 */
export function applicationDraftValues(
  fields: readonly PrefillField[],
): Partial<ApplicationDraft> {
  const values: Partial<ApplicationDraft> = {};
  for (const { target, nativeValue } of fields) {
    if (target.record !== 'ApplicationFacts') continue;
    const text = TEXT_PROPERTIES.find((key) => key === target.property);
    if (text !== undefined && typeof nativeValue === 'string') {
      values[text] = nativeValue;
      continue;
    }
    const count = NUMBER_PROPERTIES.find((key) => key === target.property);
    if (count !== undefined && typeof nativeValue === 'number') {
      values[count] = String(nativeValue);
      continue;
    }
    if (target.property === 'auditLanguages' && isList(nativeValue)) {
      values.auditLanguages = [...nativeValue];
      continue;
    }
    if (target.property === 'consultant' && isConsultant(nativeValue)) {
      values.consultantUsed = 'yes';
      values.consultantName = nativeValue.name;
    }
  }
  return values;
}

/** Whether the native form of a family can take its reviewed values here. */
export function fillableFamily(family: FormFamily): boolean {
  return family === 'certification-application';
}

function isList(value: NativeFormValue): value is readonly string[] {
  return Array.isArray(value);
}

function isConsultant(
  value: NativeFormValue,
): value is Readonly<{ used: true; name: string }> {
  return typeof value === 'object' && !Array.isArray(value);
}
