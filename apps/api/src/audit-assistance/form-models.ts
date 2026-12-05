import type { ActAttribution } from '../certification/certification-attribution.js';
import type {
  CertificateData,
  CertificateText,
} from '../certification/certification-decision.js';
import type {
  Stage1Report,
  Stage2Report,
  StagePlan,
} from '../certification/certification-stages.js';
import {
  FOOD_CHAIN_SUBCATEGORIES,
  type ApplicationFacts,
  type CertificationAgreement,
} from '../certification/certification.types.js';
import {
  AUDIT_FORM_FAMILIES,
  type AuditFormFamily,
} from '../database/schema/audit-assistance.js';
import type { FieldName } from '../dossier-analysis-engine/index.js';

/**
 * PRISMA-owned registry of the native certification forms an agent may draft
 * (agent audit assistance PRD §7). PRISMA selects the current model version;
 * the agent cannot. No certification body layout is qualified here.
 */
export { AUDIT_FORM_FAMILIES, type AuditFormFamily };

export type FormFieldType =
  | 'text'
  | 'multiline'
  | 'date'
  | 'integer'
  | 'decimal'
  | 'enum'
  | 'language_list';

export type ConcordanceKey =
  'client.legalName' | 'client.address' | 'case.scope';

/** The exact native property a field proposes a value for. */
export type NativeTarget =
  | { record: 'ApplicationFacts'; property: keyof ApplicationFacts }
  | { record: 'StagePlan'; property: keyof StagePlan }
  | { record: 'Stage1Report'; property: keyof Stage1Report }
  | { record: 'Stage2Report'; property: keyof Stage2Report }
  | { record: 'CertificateText'; property: keyof CertificateText }
  | {
      record: 'CertificateData';
      property: Exclude<keyof CertificateData, 'texts'>;
    }
  | {
      record: 'CertificationAgreement';
      property: keyof CertificationAgreement;
    };

interface FieldBase {
  key: string;
  target: NativeTarget;
  maxLength: number;
  /** `cited`: the agent may propose with citations; `human`: the agent leaves it empty. */
  evidence: 'cited' | 'human';
  engineField: FieldName | null;
  concordanceKey: ConcordanceKey | null;
}

export type FormField = FieldBase &
  (
    | { type: 'text' | 'multiline' | 'date' | 'language_list' }
    | { type: 'integer'; minimum: number; maximum: number }
    | {
        type: 'decimal';
        minimum: number;
        maximum: number;
        maxDecimals: number;
        zeroAllowed: boolean;
      }
    | { type: 'enum'; enumValues: readonly string[] }
  );

export interface FormModelVersion {
  family: AuditFormFamily;
  modelVersion: string;
  status: 'current' | 'superseded';
  certificationBodyLayout: 'unqualified';
  fields: readonly FormField[];
}

export type NativePermission =
  'certification.programme.manage' | 'certification.audit.record';

/** Native authority of each family's command (PRD §5). */
export const FAMILY_NATIVE_PERMISSION = {
  'certification-application': 'certification.programme.manage',
  'stage-1-plan': 'certification.programme.manage',
  'stage-2-plan': 'certification.programme.manage',
  'stage-1-report': 'certification.audit.record',
  'stage-2-report': 'certification.audit.record',
  'certificate-data': 'certification.programme.manage',
  'certification-agreement': 'certification.programme.manage',
} as const satisfies Record<AuditFormFamily, NativePermission>;

type Common = Pick<FieldBase, 'evidence' | 'engineField' | 'concordanceKey'>;
const HUMAN: Common = {
  evidence: 'human',
  engineField: null,
  concordanceKey: null,
};
const CITED: Common = {
  evidence: 'cited',
  engineField: null,
  concordanceKey: null,
};

function field(
  key: string,
  target: NativeTarget,
  shape:
    | { type: 'text' | 'multiline'; maxLength: number }
    | { type: 'date' }
    | { type: 'language_list' }
    | { type: 'integer'; minimum: number; maximum: number }
    | {
        type: 'decimal';
        minimum: number;
        maximum: number;
        maxDecimals: number;
        zeroAllowed: boolean;
      }
    | { type: 'enum'; enumValues: readonly string[]; maxLength: number },
  common: Common,
): FormField {
  const base = { key, target, ...common };
  switch (shape.type) {
    case 'text':
    case 'multiline':
      return { ...base, type: shape.type, maxLength: shape.maxLength };
    case 'date':
      return { ...base, type: 'date', maxLength: 10 };
    case 'language_list':
      return { ...base, type: 'language_list', maxLength: 220 };
    case 'integer':
      return {
        ...base,
        type: 'integer',
        maxLength: String(shape.maximum).length,
        minimum: shape.minimum,
        maximum: shape.maximum,
      };
    case 'decimal':
      return {
        ...base,
        type: 'decimal',
        maxLength: String(shape.maximum).length + 1 + shape.maxDecimals,
        minimum: shape.minimum,
        maximum: shape.maximum,
        maxDecimals: shape.maxDecimals,
        zeroAllowed: shape.zeroAllowed,
      };
    case 'enum':
      return {
        ...base,
        type: 'enum',
        maxLength: shape.maxLength,
        enumValues: shape.enumValues,
      };
  }
}

const application = (property: keyof ApplicationFacts): NativeTarget => ({
  record: 'ApplicationFacts',
  property,
});
const plan = (property: keyof StagePlan): NativeTarget => ({
  record: 'StagePlan',
  property,
});
const stage1 = (property: keyof Stage1Report): NativeTarget => ({
  record: 'Stage1Report',
  property,
});
const stage2 = (property: keyof Stage2Report): NativeTarget => ({
  record: 'Stage2Report',
  property,
});
const certificateText = (property: keyof CertificateText): NativeTarget => ({
  record: 'CertificateText',
  property,
});

const APPLICATION_V1_FIELDS: readonly FormField[] = [
  field(
    'declaredLegalName',
    application('declaredLegalName'),
    { type: 'text', maxLength: 300 },
    { ...CITED, engineField: 'legalName', concordanceKey: 'client.legalName' },
  ),
  field(
    'declaredAddress',
    application('declaredAddress'),
    { type: 'multiline', maxLength: 500 },
    { ...CITED, engineField: 'address', concordanceKey: 'client.address' },
  ),
  field(
    'requestedScope',
    application('requestedScope'),
    { type: 'multiline', maxLength: 2000 },
    { ...CITED, engineField: 'scope', concordanceKey: 'case.scope' },
  ),
  field(
    'totalHeadcount',
    application('totalHeadcount'),
    { type: 'integer', minimum: 1, maximum: 100000 },
    CITED,
  ),
  field(
    'effectiveFte',
    application('effectiveFte'),
    {
      type: 'decimal',
      minimum: 0,
      maximum: 100000,
      maxDecimals: 1,
      zeroAllowed: false,
    },
    CITED,
  ),
  field(
    'shiftCount',
    application('shiftCount'),
    { type: 'integer', minimum: 1, maximum: 10 },
    CITED,
  ),
  field(
    'haccpStudyCount',
    application('haccpStudyCount'),
    { type: 'integer', minimum: 1, maximum: 999 },
    CITED,
  ),
  field(
    'auditLanguages',
    application('auditLanguages'),
    { type: 'language_list' },
    CITED,
  ),
  field(
    'otherCertifiedSystems',
    application('otherCertifiedSystems'),
    { type: 'multiline', maxLength: 1000 },
    CITED,
  ),
  field(
    'outsourcedProcesses',
    application('outsourcedProcesses'),
    { type: 'multiline', maxLength: 1000 },
    CITED,
  ),
  field(
    'consultantName',
    application('consultant'),
    { type: 'text', maxLength: 300 },
    CITED,
  ),
  field(
    'foodChainSubcategories',
    application('foodChainSubcategories'),
    { type: 'enum', enumValues: FOOD_CHAIN_SUBCATEGORIES, maxLength: 120 },
    HUMAN,
  ),
  field(
    'sites',
    application('sites'),
    { type: 'multiline', maxLength: 4000 },
    HUMAN,
  ),
  // Not named by PRD §7: kept human-only, the conservative default.
  field(
    'seasonalActivity',
    application('seasonalActivity'),
    { type: 'multiline', maxLength: 1000 },
    HUMAN,
  ),
  field(
    'preferredAuditPeriod',
    application('preferredAuditPeriod'),
    { type: 'text', maxLength: 200 },
    HUMAN,
  ),
];

const APPLICATION_V2_FIELDS: readonly FormField[] = [
  ...APPLICATION_V1_FIELDS.slice(0, 3),
  field('submittedOn', application('submittedOn'), { type: 'date' }, CITED),
  ...APPLICATION_V1_FIELDS.slice(3),
];

const STAGE_PLAN_FIELDS: readonly FormField[] = [
  field(
    'startDate',
    plan('startDate'),
    { type: 'date' },
    { ...CITED, engineField: 'auditDate' },
  ),
  field('endDate', plan('endDate'), { type: 'date' }, CITED),
  field(
    'onSiteDays',
    plan('onSiteDays'),
    {
      type: 'decimal',
      minimum: 0,
      maximum: 999,
      maxDecimals: 2,
      zeroAllowed: false,
    },
    { ...CITED, engineField: 'auditorDays' },
  ),
  field(
    'remoteDays',
    plan('remoteDays'),
    {
      type: 'decimal',
      minimum: 0,
      maximum: 999,
      maxDecimals: 2,
      zeroAllowed: true,
    },
    CITED,
  ),
  field(
    'scope',
    plan('scope'),
    { type: 'multiline', maxLength: 2000 },
    { ...CITED, engineField: 'scope', concordanceKey: 'case.scope' },
  ),
  field(
    'objectives',
    plan('objectives'),
    { type: 'multiline', maxLength: 2000 },
    HUMAN,
  ),
  field(
    'deviationNote',
    plan('deviationNote'),
    { type: 'multiline', maxLength: 2000 },
    HUMAN,
  ),
  field(
    'planAttachmentId',
    plan('planAttachmentId'),
    { type: 'text', maxLength: 36 },
    HUMAN,
  ),
  field('sentToClientOn', plan('sentToClientOn'), { type: 'date' }, HUMAN),
];

const STAGE_1_REPORT_FIELDS: readonly FormField[] = [
  field('reportDate', stage1('reportDate'), { type: 'date' }, CITED),
  field(
    'conclusion',
    stage1('conclusion'),
    { type: 'enum', enumValues: ['ready', 'not_ready'], maxLength: 9 },
    HUMAN,
  ),
  field(
    'conclusionNote',
    stage1('conclusionNote'),
    { type: 'multiline', maxLength: 4000 },
    HUMAN,
  ),
  field(
    'reportAttachmentId',
    stage1('reportAttachmentId'),
    { type: 'text', maxLength: 36 },
    HUMAN,
  ),
  field(
    'participantListAttachmentId',
    stage1('participantListAttachmentId'),
    { type: 'text', maxLength: 36 },
    HUMAN,
  ),
  field(
    'certificationBodyApproval',
    stage1('certificationBodyApproval'),
    { type: 'text', maxLength: 600 },
    HUMAN,
  ),
];

const STAGE_2_REPORT_FIELDS: readonly FormField[] = [
  field('reportDate', stage2('reportDate'), { type: 'date' }, CITED),
  field(
    'summary',
    stage2('summary'),
    { type: 'multiline', maxLength: 4000 },
    HUMAN,
  ),
  field(
    'reportAttachmentId',
    stage2('reportAttachmentId'),
    { type: 'text', maxLength: 36 },
    HUMAN,
  ),
  field(
    'participantListAttachmentId',
    stage2('participantListAttachmentId'),
    { type: 'text', maxLength: 36 },
    HUMAN,
  ),
  field(
    'annexAttachmentId',
    stage2('annexAttachmentId'),
    { type: 'text', maxLength: 36 },
    HUMAN,
  ),
  field(
    'certificationBodyApproval',
    stage2('certificationBodyApproval'),
    { type: 'text', maxLength: 600 },
    HUMAN,
  ),
];

const CERTIFICATE_DATA_FIELDS: readonly FormField[] = [
  // One agreement language per draft; which language is a human choice.
  field(
    'language',
    certificateText('language'),
    { type: 'text', maxLength: 10 },
    HUMAN,
  ),
  field(
    'holderName',
    certificateText('holderName'),
    { type: 'text', maxLength: 300 },
    { ...CITED, engineField: 'legalName', concordanceKey: 'client.legalName' },
  ),
  field(
    'address',
    certificateText('address'),
    { type: 'multiline', maxLength: 500 },
    { ...CITED, engineField: 'address', concordanceKey: 'client.address' },
  ),
  field(
    'scope',
    certificateText('scope'),
    { type: 'multiline', maxLength: 2000 },
    { ...CITED, engineField: 'scope', concordanceKey: 'case.scope' },
  ),
  field(
    'agreedOn',
    { record: 'CertificateData', property: 'agreedOn' },
    { type: 'date' },
    CITED,
  ),
  field(
    'agreementAttachmentId',
    { record: 'CertificateData', property: 'agreementAttachmentId' },
    { type: 'text', maxLength: 36 },
    HUMAN,
  ),
];

const agreement = (property: keyof CertificationAgreement): NativeTarget => ({
  record: 'CertificationAgreement',
  property,
});

/**
 * The signed certification agreement: its signature date is a fact the signed
 * agreement states; which attached document is that agreement is a person's
 * choice. The agent never signs: it only proposes the recorded date.
 */
const AGREEMENT_FIELDS: readonly FormField[] = [
  field('signedOn', agreement('signedOn'), { type: 'date' }, CITED),
  field(
    'agreementAttachmentId',
    agreement('attachmentId'),
    { type: 'text', maxLength: 36 },
    HUMAN,
  ),
];

const model = (
  family: AuditFormFamily,
  modelVersion: string,
  status: FormModelVersion['status'],
  fields: readonly FormField[],
): FormModelVersion => ({
  family,
  modelVersion,
  status,
  certificationBodyLayout: 'unqualified',
  fields,
});

export const FORM_MODELS: readonly FormModelVersion[] = [
  model(
    'certification-application',
    'prisma-iso22000-2018-application/v1',
    'superseded',
    APPLICATION_V1_FIELDS,
  ),
  model(
    'certification-application',
    'prisma-iso22000-2018-application/v2',
    'current',
    APPLICATION_V2_FIELDS,
  ),
  model(
    'stage-1-plan',
    'prisma-iso22000-2018-stage-plan/v1',
    'current',
    STAGE_PLAN_FIELDS,
  ),
  model(
    'stage-2-plan',
    'prisma-iso22000-2018-stage-plan/v1',
    'current',
    STAGE_PLAN_FIELDS,
  ),
  model(
    'stage-1-report',
    'prisma-iso22000-2018-stage1-report/v1',
    'current',
    STAGE_1_REPORT_FIELDS,
  ),
  model(
    'stage-2-report',
    'prisma-iso22000-2018-stage2-report/v1',
    'current',
    STAGE_2_REPORT_FIELDS,
  ),
  model(
    'certificate-data',
    'prisma-iso22000-2018-certificate-data/v1',
    'current',
    CERTIFICATE_DATA_FIELDS,
  ),
  model(
    'certification-agreement',
    'prisma-iso22000-2018-agreement/v1',
    'current',
    AGREEMENT_FIELDS,
  ),
];

export function formFamily(value: unknown): AuditFormFamily | null {
  return AUDIT_FORM_FAMILIES.find((family) => family === value) ?? null;
}

/** PRISMA's current model of a family; exactly one per family. */
export function currentFormModel(family: AuditFormFamily): FormModelVersion {
  const current = FORM_MODELS.filter(
    (entry) => entry.family === family && entry.status === 'current',
  );
  const [only] = current;
  if (current.length !== 1 || only === undefined)
    throw new Error(`Form family ${family} needs exactly one current model.`);
  return only;
}

/** Any registered model of a family, current or superseded. */
export function knownFormModel(
  family: AuditFormFamily,
  modelVersion: string,
): FormModelVersion | null {
  return (
    FORM_MODELS.find(
      (entry) => entry.family === family && entry.modelVersion === modelVersion,
    ) ?? null
  );
}

/** The latest recorded native value of a family's form, as recorded. */
export type NativeFormRecord =
  | { family: 'certification-application'; value: ApplicationFacts | null }
  | { family: 'stage-1-plan' | 'stage-2-plan'; value: StagePlan | null }
  | { family: 'stage-1-report'; value: Stage1Report | null }
  | { family: 'stage-2-report'; value: Stage2Report | null }
  | { family: 'certificate-data'; value: CertificateData | null }
  | {
      family: 'certification-agreement';
      value: CertificationAgreement | null;
    };

const list = (values: readonly string[]) => values.join(', ');
const approval = (act: ActAttribution | null) =>
  act === null
    ? null
    : `${act.actedBy} (${act.actedByFunction}), ${act.actedOn}`;

/**
 * Current native values keyed by the current model's field keys, as display
 * strings. Every key of the current model is present; unrecorded values are null.
 */
export function nativeFieldValues(
  record: NativeFormRecord,
): Record<string, string | null> {
  switch (record.family) {
    case 'certification-application': {
      const facts = record.value;
      return {
        declaredLegalName: facts?.declaredLegalName ?? null,
        declaredAddress: facts?.declaredAddress ?? null,
        requestedScope: facts?.requestedScope ?? null,
        submittedOn: facts?.submittedOn ?? null,
        totalHeadcount: facts ? String(facts.totalHeadcount) : null,
        effectiveFte: facts ? String(facts.effectiveFte) : null,
        shiftCount: facts ? String(facts.shiftCount) : null,
        haccpStudyCount: facts ? String(facts.haccpStudyCount) : null,
        auditLanguages: facts ? list(facts.auditLanguages) : null,
        otherCertifiedSystems: facts?.otherCertifiedSystems ?? null,
        outsourcedProcesses: facts?.outsourcedProcesses ?? null,
        consultantName: facts?.consultant.used ? facts.consultant.name : null,
        foodChainSubcategories: facts
          ? list(facts.foodChainSubcategories)
          : null,
        sites: facts
          ? facts.sites
              .map((site) => `${site.address} — ${site.activity}`)
              .join('\n')
          : null,
        seasonalActivity: facts?.seasonalActivity ?? null,
        preferredAuditPeriod: facts?.preferredAuditPeriod ?? null,
      };
    }
    case 'stage-1-plan':
    case 'stage-2-plan': {
      const value = record.value;
      return {
        startDate: value?.startDate ?? null,
        endDate: value?.endDate ?? null,
        onSiteDays: value?.onSiteDays ?? null,
        remoteDays: value?.remoteDays ?? null,
        scope: value?.scope ?? null,
        objectives: value?.objectives ?? null,
        deviationNote: value?.deviationNote ?? null,
        planAttachmentId: value?.planAttachmentId ?? null,
        sentToClientOn: value?.sentToClientOn ?? null,
      };
    }
    case 'stage-1-report': {
      const value = record.value;
      return {
        reportDate: value?.reportDate ?? null,
        conclusion: value?.conclusion ?? null,
        conclusionNote: value?.conclusionNote ?? null,
        reportAttachmentId: value?.reportAttachmentId ?? null,
        participantListAttachmentId: value?.participantListAttachmentId ?? null,
        certificationBodyApproval: approval(
          value?.certificationBodyApproval ?? null,
        ),
      };
    }
    case 'stage-2-report': {
      const value = record.value;
      return {
        reportDate: value?.reportDate ?? null,
        summary: value?.summary ?? null,
        reportAttachmentId: value?.reportAttachmentId ?? null,
        participantListAttachmentId: value?.participantListAttachmentId ?? null,
        annexAttachmentId: value?.annexAttachmentId ?? null,
        certificationBodyApproval: approval(
          value?.certificationBodyApproval ?? null,
        ),
      };
    }
    case 'certificate-data': {
      const value = record.value;
      // A draft covers one agreement language; the first recorded text is shown.
      const [text] = value?.texts ?? [];
      return {
        language: text?.language ?? null,
        holderName: text?.holderName ?? null,
        address: text?.address ?? null,
        scope: text?.scope ?? null,
        agreedOn: value?.agreedOn ?? null,
        agreementAttachmentId: value?.agreementAttachmentId ?? null,
      };
    }
    case 'certification-agreement':
      return {
        signedOn: record.value?.signedOn ?? null,
        agreementAttachmentId: record.value?.attachmentId ?? null,
      };
  }
}

/** The native command representation of one validated draft value. */
export function nativeValue(
  field: FormField,
  value: string,
): string | number | string[] {
  switch (field.type) {
    case 'integer':
      return Number(value);
    case 'decimal':
      // Application FTE is numeric; Stage plan auditor-days are decimal strings.
      return field.target.record === 'ApplicationFacts' ? Number(value) : value;
    case 'language_list':
      return languageList(value);
    case 'text':
    case 'multiline':
    case 'date':
    case 'enum':
      return value;
  }
}

/** Comma-separated audit languages, each trimmed and non-empty. */
export function languageList(value: string): string[] {
  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}
