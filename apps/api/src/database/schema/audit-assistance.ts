import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { companies, workspaceMemberships } from './core.js';
import { certificationCases } from './certification.js';
import { documentPdfs } from './document-pdfs.js';
import { documentVersions } from './documents.js';
import { dossierAnalysisSources } from './dossier-analysis.js';
import { projects } from './project.js';

/** The closed native form families an agent may draft (agent audit assistance PRD §7). */
export const AUDIT_FORM_FAMILIES = [
  'certification-application',
  'stage-1-plan',
  'stage-2-plan',
  'stage-1-report',
  'stage-2-report',
  'certificate-data',
  'certification-agreement',
] as const;
export type AuditFormFamily = (typeof AUDIT_FORM_FAMILIES)[number];

export const AUDIT_PIECE_READING_STATES = [
  'readable',
  'partial',
  'unreadable',
  'failed',
] as const;

/** Human declarations of a preserved piece's nature (PRD §6.1); none means `as_uploaded`. */
export const AUDIT_PROVENANCE_KINDS = [
  'declared_original',
  'declared_technical_copy',
  'declared_generated',
] as const;
export type AuditProvenanceKind = (typeof AUDIT_PROVENANCE_KINDS)[number];

export const AUDIT_AGENT_OPERATIONS = [
  'list_dossiers',
  'select_dossier',
  'get_pieces',
  'read_pieces',
  'get_findings',
  'read_passage',
  'list_passages',
  'search_text',
  'get_form_model',
  'submit_draft',
  'get_drafts',
  'get_preparation_brief',
  'list_rule_questions',
  'answer_rule_question',
] as const;
export type AuditAgentOperation = (typeof AUDIT_AGENT_OPERATIONS)[number];

/**
 * Where a rule decision was given: in PRISMA, or in the agent conversation,
 * asked by the MCP client (elicited) or passed on by the agent (relayed).
 * Every one is a member's own answer; an agent never decides.
 */
export const AUDIT_RULE_DECISION_CHANNELS = [
  'human_channel',
  'agent_elicited',
  'agent_relayed',
] as const;
export type AuditRuleDecisionChannel =
  (typeof AUDIT_RULE_DECISION_CHANNELS)[number];

const FAMILY_CHECK = sql.raw(
  AUDIT_FORM_FAMILIES.map((family) => `'${family}'`).join(','),
);
const LABEL_PATTERN = sql.raw(`'^[A-Za-z0-9._:/-]{1,64}$'`);

/** An attributed, expiring choice of one Certification Case; the row is its own command receipt. */
export const auditAgentSelections = pgTable(
  'audit_agent_selections',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    companyId: uuid('company_id').notNull(),
    projectId: uuid('project_id').notNull(),
    caseId: uuid('case_id').notNull(),
    actorMembershipId: uuid('actor_membership_id').notNull(),
    declaredClient: text('declared_client'),
    declaredModel: text('declared_model'),
    idempotencyKey: text('idempotency_key').notNull(),
    fingerprint: text('fingerprint').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    uniqueIndex('audit_agent_selections_actor_key_unique').on(
      t.workspaceId,
      t.actorMembershipId,
      t.idempotencyKey,
    ),
    uniqueIndex('audit_agent_selections_scope_unique').on(
      t.workspaceId,
      t.companyId,
      t.id,
    ),
    foreignKey({
      name: 'audit_agent_selections_case_fk',
      columns: [t.workspaceId, t.companyId, t.caseId],
      foreignColumns: [
        certificationCases.workspaceId,
        certificationCases.companyId,
        certificationCases.id,
      ],
    }),
    foreignKey({
      name: 'audit_agent_selections_project_fk',
      columns: [t.workspaceId, t.companyId, t.projectId],
      foreignColumns: [projects.workspaceId, projects.companyId, projects.id],
    }),
    foreignKey({
      name: 'audit_agent_selections_actor_fk',
      columns: [t.workspaceId, t.actorMembershipId],
      foreignColumns: [
        workspaceMemberships.workspaceId,
        workspaceMemberships.id,
      ],
    }),
    check(
      'audit_agent_selections_shape_check',
      sql`${t.fingerprint} ~ '^[a-f0-9]{64}$' AND length(${t.idempotencyKey}) BETWEEN 1 AND 200 AND (${t.declaredClient} IS NULL OR ${t.declaredClient} ~ ${LABEL_PATTERN}) AND (${t.declaredModel} IS NULL OR ${t.declaredModel} ~ ${LABEL_PATTERN}) AND ${t.expiresAt} = ${t.createdAt} + interval '24 hours'`,
    ),
  ],
);

/** Persistent bounded reading progress of one Case dossier; the lease serializes steps. */
export const auditReadingJobs = pgTable(
  'audit_reading_jobs',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    companyId: uuid('company_id').notNull(),
    projectId: uuid('project_id').notNull(),
    caseId: uuid('case_id').notNull(),
    revision: integer('revision').notNull(),
    leaseId: uuid('lease_id'),
    leaseExpiresAt: timestamp('lease_expires_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    uniqueIndex('audit_reading_jobs_case_unique').on(t.companyId, t.caseId),
    uniqueIndex('audit_reading_jobs_scope_unique').on(
      t.workspaceId,
      t.companyId,
      t.id,
    ),
    foreignKey({
      name: 'audit_reading_jobs_case_fk',
      columns: [t.workspaceId, t.companyId, t.caseId],
      foreignColumns: [
        certificationCases.workspaceId,
        certificationCases.companyId,
        certificationCases.id,
      ],
    }),
    foreignKey({
      name: 'audit_reading_jobs_project_fk',
      columns: [t.workspaceId, t.companyId, t.projectId],
      foreignColumns: [projects.workspaceId, projects.companyId, projects.id],
    }),
    check(
      'audit_reading_jobs_lease_check',
      sql`${t.revision} >= 0 AND (${t.leaseId} IS NULL) = (${t.leaseExpiresAt} IS NULL) AND ${t.updatedAt} >= ${t.createdAt}`,
    ),
  ],
);

/**
 * Deterministic native-text reading of one exact piece at one parser version.
 * Derived and rebuildable, never a fact; one id per piece and parser version.
 * A transient failure is read once more in place (`attempts` 2), its only
 * permitted rewrite: a failed reading has no passage a citation could name.
 */
export const auditPieceReadings = pgTable(
  'audit_piece_readings',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    companyId: uuid('company_id').notNull(),
    projectId: uuid('project_id').notNull(),
    documentId: uuid('document_id').notNull(),
    versionId: uuid('version_id').notNull(),
    representationId: uuid('representation_id'),
    docxSourceId: uuid('docx_source_id'),
    sha256: text('sha256').notNull(),
    parserVersion: text('parser_version').notNull(),
    state: text('state', { enum: AUDIT_PIECE_READING_STATES }).notNull(),
    unitsTotal: integer('units_total').notNull(),
    unitsReadable: integer('units_readable').notNull(),
    issues: jsonb('issues').$type<unknown>().notNull(),
    passages: jsonb('passages').$type<unknown>().notNull(),
    readAt: timestamp('read_at', { withTimezone: true }).notNull(),
    attempts: integer('attempts').notNull().default(1),
  },
  (t) => [
    uniqueIndex('audit_piece_readings_identity_unique').on(
      t.companyId,
      t.projectId,
      t.versionId,
      sql`coalesce(${t.representationId}, '00000000-0000-0000-0000-000000000000'::uuid)`,
      sql`coalesce(${t.docxSourceId}, '00000000-0000-0000-0000-000000000000'::uuid)`,
      t.sha256,
      t.parserVersion,
    ),
    foreignKey({
      name: 'audit_piece_readings_project_fk',
      columns: [t.workspaceId, t.companyId, t.projectId],
      foreignColumns: [projects.workspaceId, projects.companyId, projects.id],
    }),
    foreignKey({
      name: 'audit_piece_readings_version_fk',
      columns: [t.workspaceId, t.companyId, t.documentId, t.versionId],
      foreignColumns: [
        documentVersions.workspaceId,
        documentVersions.companyId,
        documentVersions.documentId,
        documentVersions.id,
      ],
    }),
    foreignKey({
      name: 'audit_piece_readings_pdf_fk',
      columns: [
        t.workspaceId,
        t.companyId,
        t.documentId,
        t.versionId,
        t.representationId,
      ],
      foreignColumns: [
        documentPdfs.workspaceId,
        documentPdfs.companyId,
        documentPdfs.documentId,
        documentPdfs.versionId,
        documentPdfs.id,
      ],
    }),
    foreignKey({
      name: 'audit_piece_readings_docx_source_fk',
      columns: [t.workspaceId, t.companyId, t.projectId, t.docxSourceId],
      foreignColumns: [
        dossierAnalysisSources.workspaceId,
        dossierAnalysisSources.companyId,
        dossierAnalysisSources.projectId,
        dossierAnalysisSources.id,
      ],
    }),
    check(
      'audit_piece_readings_shape_check',
      sql`(${t.representationId} IS NULL) <> (${t.docxSourceId} IS NULL) AND ${t.sha256} ~ '^[a-f0-9]{64}$' AND length(${t.parserVersion}) BETWEEN 1 AND 100 AND ${t.unitsTotal} >= 0 AND ${t.unitsReadable} BETWEEN 0 AND ${t.unitsTotal} AND jsonb_typeof(${t.issues}) = 'array' AND jsonb_typeof(${t.passages}) = 'array' AND octet_length(${t.passages}::text) <= 3145728`,
    ),
    check(
      'audit_piece_readings_attempts_check',
      sql`${t.attempts} BETWEEN 1 AND 2`,
    ),
  ],
);

/**
 * Attributed human declarations that a preserved piece is an original, a
 * technical copy or a PRISMA-generated document. Append-only; the latest
 * declaration (highest sequence) for the exact piece identity of the Case applies.
 */
export const auditPieceProvenanceDeclarations = pgTable(
  'audit_piece_provenance_declarations',
  {
    id: uuid('id').primaryKey(),
    sequence: integer('sequence').generatedAlwaysAsIdentity(),
    workspaceId: uuid('workspace_id').notNull(),
    companyId: uuid('company_id').notNull(),
    projectId: uuid('project_id').notNull(),
    caseId: uuid('case_id').notNull(),
    documentId: uuid('document_id').notNull(),
    versionId: uuid('version_id').notNull(),
    representationId: uuid('representation_id'),
    docxSourceId: uuid('docx_source_id'),
    sha256: text('sha256').notNull(),
    kind: text('kind', { enum: AUDIT_PROVENANCE_KINDS }).notNull(),
    originalSha256: text('original_sha256'),
    note: text('note'),
    actorMembershipId: uuid('actor_membership_id').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    fingerprint: text('fingerprint').notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    uniqueIndex('audit_piece_provenance_declarations_actor_key_unique').on(
      t.workspaceId,
      t.actorMembershipId,
      t.idempotencyKey,
    ),
    index('audit_piece_provenance_declarations_case_idx').on(
      t.companyId,
      t.caseId,
      t.sequence,
    ),
    foreignKey({
      name: 'audit_piece_provenance_declarations_case_fk',
      columns: [t.workspaceId, t.companyId, t.caseId],
      foreignColumns: [
        certificationCases.workspaceId,
        certificationCases.companyId,
        certificationCases.id,
      ],
    }),
    foreignKey({
      name: 'audit_piece_provenance_declarations_project_fk',
      columns: [t.workspaceId, t.companyId, t.projectId],
      foreignColumns: [projects.workspaceId, projects.companyId, projects.id],
    }),
    foreignKey({
      name: 'audit_piece_provenance_declarations_version_fk',
      columns: [t.workspaceId, t.companyId, t.documentId, t.versionId],
      foreignColumns: [
        documentVersions.workspaceId,
        documentVersions.companyId,
        documentVersions.documentId,
        documentVersions.id,
      ],
    }),
    foreignKey({
      name: 'audit_piece_provenance_declarations_pdf_fk',
      columns: [
        t.workspaceId,
        t.companyId,
        t.documentId,
        t.versionId,
        t.representationId,
      ],
      foreignColumns: [
        documentPdfs.workspaceId,
        documentPdfs.companyId,
        documentPdfs.documentId,
        documentPdfs.versionId,
        documentPdfs.id,
      ],
    }),
    foreignKey({
      name: 'audit_piece_provenance_declarations_docx_source_fk',
      columns: [t.workspaceId, t.companyId, t.projectId, t.docxSourceId],
      foreignColumns: [
        dossierAnalysisSources.workspaceId,
        dossierAnalysisSources.companyId,
        dossierAnalysisSources.projectId,
        dossierAnalysisSources.id,
      ],
    }),
    foreignKey({
      name: 'audit_piece_provenance_declarations_actor_fk',
      columns: [t.workspaceId, t.actorMembershipId],
      foreignColumns: [
        workspaceMemberships.workspaceId,
        workspaceMemberships.id,
      ],
    }),
    check(
      'audit_piece_provenance_declarations_shape_check',
      sql`(${t.representationId} IS NULL) <> (${t.docxSourceId} IS NULL) AND ${t.sha256} ~ '^[a-f0-9]{64}$' AND ${t.kind} IN ('declared_original', 'declared_technical_copy', 'declared_generated') AND (${t.originalSha256} IS NULL OR (${t.kind} = 'declared_technical_copy' AND ${t.originalSha256} ~ '^[a-f0-9]{64}$')) AND (${t.note} IS NULL OR length(${t.note}) BETWEEN 1 AND 500) AND length(${t.idempotencyKey}) BETWEEN 1 AND 200 AND ${t.fingerprint} ~ '^[a-f0-9]{64}$'`,
    ),
  ],
);

/** Exact replay receipts of reading steps, per job, member and key. */
export const auditReadingStepReceipts = pgTable(
  'audit_reading_step_receipts',
  {
    workspaceId: uuid('workspace_id').notNull(),
    companyId: uuid('company_id').notNull(),
    jobId: uuid('job_id').notNull(),
    actorMembershipId: uuid('actor_membership_id').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    fingerprint: text('fingerprint').notNull(),
    receipt: jsonb('receipt').$type<unknown>().notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    primaryKey({
      name: 'audit_reading_step_receipts_pk',
      columns: [t.jobId, t.actorMembershipId, t.idempotencyKey],
    }),
    foreignKey({
      name: 'audit_reading_step_receipts_job_fk',
      columns: [t.workspaceId, t.companyId, t.jobId],
      foreignColumns: [
        auditReadingJobs.workspaceId,
        auditReadingJobs.companyId,
        auditReadingJobs.id,
      ],
    }),
    foreignKey({
      name: 'audit_reading_step_receipts_actor_fk',
      columns: [t.workspaceId, t.actorMembershipId],
      foreignColumns: [
        workspaceMemberships.workspaceId,
        workspaceMemberships.id,
      ],
    }),
    check(
      'audit_reading_step_receipts_shape_check',
      sql`${t.fingerprint} ~ '^[a-f0-9]{64}$' AND length(${t.idempotencyKey}) BETWEEN 1 AND 200 AND jsonb_typeof(${t.receipt}) = 'object' AND octet_length(${t.receipt}::text) <= 65536`,
    ),
  ],
);

/** An immutable agent submission for one family and model version; never a native record. */
export const auditFormDrafts = pgTable(
  'audit_form_drafts',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    companyId: uuid('company_id').notNull(),
    projectId: uuid('project_id').notNull(),
    caseId: uuid('case_id').notNull(),
    selectionId: uuid('selection_id').notNull(),
    family: text('family', { enum: AUDIT_FORM_FAMILIES }).notNull(),
    modelVersion: text('model_version').notNull(),
    caseRevision: integer('case_revision').notNull(),
    readingSnapshotHash: text('reading_snapshot_hash').notNull(),
    ruleSetFingerprint: text('rule_set_fingerprint').notNull(),
    actorMembershipId: uuid('actor_membership_id').notNull(),
    declaredClient: text('declared_client'),
    declaredModel: text('declared_model'),
    idempotencyKey: text('idempotency_key').notNull(),
    fingerprint: text('fingerprint').notNull(),
    revision: integer('revision').notNull().default(1),
    status: text('status', {
      enum: ['in_review', 'applied', 'superseded'],
    }).notNull(),
    appliedCaseRevision: integer('applied_case_revision'),
    appliedAt: timestamp('applied_at', { withTimezone: true }),
    appliedBy: uuid('applied_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    uniqueIndex('audit_form_drafts_actor_key_unique').on(
      t.workspaceId,
      t.actorMembershipId,
      t.idempotencyKey,
    ),
    uniqueIndex('audit_form_drafts_scope_unique').on(
      t.workspaceId,
      t.companyId,
      t.id,
    ),
    index('audit_form_drafts_case_idx').on(
      t.workspaceId,
      t.companyId,
      t.caseId,
      t.createdAt,
    ),
    foreignKey({
      name: 'audit_form_drafts_case_fk',
      columns: [t.workspaceId, t.companyId, t.caseId],
      foreignColumns: [
        certificationCases.workspaceId,
        certificationCases.companyId,
        certificationCases.id,
      ],
    }),
    foreignKey({
      name: 'audit_form_drafts_project_fk',
      columns: [t.workspaceId, t.companyId, t.projectId],
      foreignColumns: [projects.workspaceId, projects.companyId, projects.id],
    }),
    foreignKey({
      name: 'audit_form_drafts_selection_fk',
      columns: [t.workspaceId, t.companyId, t.selectionId],
      foreignColumns: [
        auditAgentSelections.workspaceId,
        auditAgentSelections.companyId,
        auditAgentSelections.id,
      ],
    }),
    foreignKey({
      name: 'audit_form_drafts_actor_fk',
      columns: [t.workspaceId, t.actorMembershipId],
      foreignColumns: [
        workspaceMemberships.workspaceId,
        workspaceMemberships.id,
      ],
    }),
    foreignKey({
      name: 'audit_form_drafts_applied_by_fk',
      columns: [t.workspaceId, t.appliedBy],
      foreignColumns: [
        workspaceMemberships.workspaceId,
        workspaceMemberships.id,
      ],
    }),
    check(
      'audit_form_drafts_shape_check',
      sql`${t.family} IN (${FAMILY_CHECK}) AND length(${t.modelVersion}) BETWEEN 1 AND 100 AND ${t.caseRevision} >= 1 AND ${t.readingSnapshotHash} ~ '^[a-f0-9]{64}$' AND ${t.ruleSetFingerprint} ~ '^[a-f0-9]{64}$' AND ${t.fingerprint} ~ '^[a-f0-9]{64}$' AND length(${t.idempotencyKey}) BETWEEN 1 AND 200 AND ${t.revision} >= 1 AND (${t.declaredClient} IS NULL OR ${t.declaredClient} ~ ${LABEL_PATTERN}) AND (${t.declaredModel} IS NULL OR ${t.declaredModel} ~ ${LABEL_PATTERN}) AND ((${t.status} = 'applied') = (${t.appliedCaseRevision} IS NOT NULL AND ${t.appliedAt} IS NOT NULL AND ${t.appliedBy} IS NOT NULL)) AND ((${t.status} = 'applied') OR (${t.appliedCaseRevision} IS NULL AND ${t.appliedAt} IS NULL AND ${t.appliedBy} IS NULL))`,
    ),
  ],
);

/** Per-field proposal and validation outcome of one draft. Immutable. */
export const auditFormDraftFields = pgTable(
  'audit_form_draft_fields',
  {
    workspaceId: uuid('workspace_id').notNull(),
    companyId: uuid('company_id').notNull(),
    draftId: uuid('draft_id').notNull(),
    fieldKey: text('field_key').notNull(),
    status: text('status', { enum: ['proposed', 'to_complete'] }).notNull(),
    value: text('value'),
    citations: jsonb('citations').$type<unknown>().notNull(),
    rationale: text('rationale'),
    outcome: text('outcome', {
      enum: ['accepted', 'flagged', 'rejected'],
    }).notNull(),
    codes: text('codes').array().notNull(),
  },
  (t) => [
    primaryKey({
      name: 'audit_form_draft_fields_pk',
      columns: [t.draftId, t.fieldKey],
    }),
    uniqueIndex('audit_form_draft_fields_scope_unique').on(
      t.workspaceId,
      t.companyId,
      t.draftId,
      t.fieldKey,
    ),
    foreignKey({
      name: 'audit_form_draft_fields_draft_fk',
      columns: [t.workspaceId, t.companyId, t.draftId],
      foreignColumns: [
        auditFormDrafts.workspaceId,
        auditFormDrafts.companyId,
        auditFormDrafts.id,
      ],
    }),
    check(
      'audit_form_draft_fields_shape_check',
      sql`${t.fieldKey} ~ '^[a-zA-Z][a-zA-Z0-9]{0,63}$' AND ((${t.status} = 'proposed' AND ${t.value} IS NOT NULL AND length(${t.value}) BETWEEN 1 AND 4000) OR (${t.status} = 'to_complete' AND ${t.value} IS NULL)) AND jsonb_typeof(${t.citations}) = 'array' AND jsonb_array_length(${t.citations}) <= 10 AND (${t.rationale} IS NULL OR length(${t.rationale}) BETWEEN 1 AND 2000) AND cardinality(${t.codes}) <= 40 AND ((${t.outcome} = 'accepted') = (cardinality(${t.codes}) = 0))`,
    ),
  ],
);

/** A human decision on one draft field (human channel). Append-only. */
export const auditDraftFieldReviews = pgTable(
  'audit_draft_field_reviews',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    companyId: uuid('company_id').notNull(),
    draftId: uuid('draft_id').notNull(),
    fieldKey: text('field_key').notNull(),
    draftRevision: integer('draft_revision').notNull(),
    decision: text('decision', {
      enum: ['accept', 'reject', 'correct'],
    }).notNull(),
    replacementValue: text('replacement_value'),
    reasonCode: text('reason_code', {
      enum: [
        'wrong_source',
        'unsupported_value',
        'wrong_format',
        'missed_contradiction',
        'omission',
        'other',
      ],
    }),
    scope: text('scope', { enum: ['case_exception', 'recurring'] }).notNull(),
    note: text('note'),
    actorMembershipId: uuid('actor_membership_id').notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    uniqueIndex('audit_draft_field_reviews_revision_unique').on(
      t.draftId,
      t.draftRevision,
    ),
    foreignKey({
      name: 'audit_draft_field_reviews_field_fk',
      columns: [t.workspaceId, t.companyId, t.draftId, t.fieldKey],
      foreignColumns: [
        auditFormDraftFields.workspaceId,
        auditFormDraftFields.companyId,
        auditFormDraftFields.draftId,
        auditFormDraftFields.fieldKey,
      ],
    }),
    foreignKey({
      name: 'audit_draft_field_reviews_actor_fk',
      columns: [t.workspaceId, t.actorMembershipId],
      foreignColumns: [
        workspaceMemberships.workspaceId,
        workspaceMemberships.id,
      ],
    }),
    check(
      'audit_draft_field_reviews_shape_check',
      sql`${t.draftRevision} >= 1 AND ((${t.decision} = 'accept' AND ${t.replacementValue} IS NULL) OR (${t.decision} = 'reject' AND ${t.replacementValue} IS NULL AND ${t.reasonCode} IS NOT NULL) OR (${t.decision} = 'correct' AND ${t.replacementValue} IS NOT NULL AND length(btrim(${t.replacementValue})) BETWEEN 1 AND 4000 AND ${t.reasonCode} IS NOT NULL)) AND (${t.note} IS NULL OR length(${t.note}) BETWEEN 1 AND 2000)`,
    ),
  ],
);

/**
 * Who wrote a guidance rule's instruction: PRISMA, from a recurring correction
 * (`generated`), or a member in a proposal (`member`). Stored when the rule
 * is made, never inferred from the words.
 */
export const AUDIT_RULE_INSTRUCTION_ORIGINS = ['generated', 'member'] as const;
export type AuditRuleInstructionOrigin =
  (typeof AUDIT_RULE_INSTRUCTION_ORIGINS)[number];

/**
 * Company-scoped, versioned improvement rules. PRISMA derives them from human
 * corrections as suggestions; a member with the native authority of the
 * rule's family confirms one before it applies, and may later disable and
 * re-enable it.
 */
export const auditImprovementRules = pgTable(
  'audit_improvement_rules',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    companyId: uuid('company_id').notNull(),
    lineageId: uuid('lineage_id').notNull(),
    version: integer('version').notNull(),
    kind: text('kind', {
      enum: ['automatic_check', 'agent_guidance', 'regression_case'],
    }).notNull(),
    family: text('family', { enum: AUDIT_FORM_FAMILIES }).notNull(),
    fieldKey: text('field_key').notNull(),
    parameters: jsonb('parameters').$type<unknown>().notNull(),
    instruction: text('instruction'),
    /** Null exactly when the rule has no instruction. */
    instructionOrigin: text('instruction_origin', {
      enum: AUDIT_RULE_INSTRUCTION_ORIGINS,
    }),
    severity: text('severity', { enum: ['block', 'flag'] }),
    status: text('status', {
      enum: ['suggested', 'active', 'disabled', 'dismissed'],
    }).notNull(),
    sourceReviewIds: uuid('source_review_ids').array().notNull(),
    /** The member whose correction, or proposal, the suggestion came from. */
    proposedBy: uuid('proposed_by').notNull(),
    proposedAt: timestamp('proposed_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    uniqueIndex('audit_improvement_rules_lineage_version_unique').on(
      t.lineageId,
      t.version,
    ),
    uniqueIndex('audit_improvement_rules_scope_unique').on(
      t.workspaceId,
      t.companyId,
      t.id,
    ),
    index('audit_improvement_rules_family_idx').on(
      t.workspaceId,
      t.companyId,
      t.family,
      t.status,
    ),
    foreignKey({
      name: 'audit_improvement_rules_company_fk',
      columns: [t.workspaceId, t.companyId],
      foreignColumns: [companies.workspaceId, companies.id],
    }),
    foreignKey({
      name: 'audit_improvement_rules_proposer_fk',
      columns: [t.workspaceId, t.proposedBy],
      foreignColumns: [
        workspaceMemberships.workspaceId,
        workspaceMemberships.id,
      ],
    }),
    check(
      'audit_improvement_rules_shape_check',
      sql`${t.version} >= 1 AND ${t.fieldKey} ~ '^[a-zA-Z][a-zA-Z0-9]{0,63}$' AND jsonb_typeof(${t.parameters}) = 'object' AND octet_length(${t.parameters}::text) <= 8192 AND (${t.instruction} IS NULL OR (${t.instruction} = btrim(${t.instruction}) AND length(${t.instruction}) BETWEEN 1 AND 600)) AND ((${t.instruction} IS NULL) = (${t.instructionOrigin} IS NULL)) AND (${t.instructionOrigin} IS NULL OR ${t.instructionOrigin} IN ('generated', 'member')) AND ((${t.kind} = 'automatic_check') = (${t.severity} IS NOT NULL)) AND (${t.kind} = 'agent_guidance' OR ${t.instruction} IS NULL) AND cardinality(${t.sourceReviewIds}) BETWEEN 1 AND 100`,
    ),
  ],
);

/**
 * Every human answer to an improvement rule: confirm, postpone or dismiss a
 * suggestion, disable or re-enable a rule. The channel names where the
 * member gave the answer (AUDIT_RULE_DECISION_CHANNELS).
 * Append-only; a rule's history reads in sequence order.
 */
export const auditImprovementRuleDecisions = pgTable(
  'audit_improvement_rule_decisions',
  {
    id: uuid('id').primaryKey(),
    sequence: integer('sequence').generatedAlwaysAsIdentity(),
    workspaceId: uuid('workspace_id').notNull(),
    companyId: uuid('company_id').notNull(),
    ruleId: uuid('rule_id').notNull(),
    decision: text('decision', {
      enum: ['confirm', 'postpone', 'dismiss', 'disable', 'enable'],
    }).notNull(),
    channel: text('channel', { enum: AUDIT_RULE_DECISION_CHANNELS }).notNull(),
    actorMembershipId: uuid('actor_membership_id').notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull(),
    /** The rule whose confirmation or newer suggestion dismissed or disabled this one. */
    replacedByRuleId: uuid('replaced_by_rule_id'),
  },
  (t) => [
    index('audit_improvement_rule_decisions_rule_idx').on(
      t.workspaceId,
      t.companyId,
      t.ruleId,
      t.sequence,
    ),
    foreignKey({
      name: 'audit_improvement_rule_decisions_rule_fk',
      columns: [t.workspaceId, t.companyId, t.ruleId],
      foreignColumns: [
        auditImprovementRules.workspaceId,
        auditImprovementRules.companyId,
        auditImprovementRules.id,
      ],
    }),
    foreignKey({
      name: 'audit_improvement_rule_decisions_actor_fk',
      columns: [t.workspaceId, t.actorMembershipId],
      foreignColumns: [
        workspaceMemberships.workspaceId,
        workspaceMemberships.id,
      ],
    }),
    foreignKey({
      name: 'audit_improvement_rule_decisions_replaced_by_fk',
      columns: [t.workspaceId, t.companyId, t.replacedByRuleId],
      foreignColumns: [
        auditImprovementRules.workspaceId,
        auditImprovementRules.companyId,
        auditImprovementRules.id,
      ],
    }),
    check(
      'audit_improvement_rule_decisions_shape_check',
      sql`${t.channel} IN ('human_channel', 'agent_elicited', 'agent_relayed') AND (${t.replacedByRuleId} IS NULL OR (${t.decision} IN ('disable', 'dismiss') AND ${t.replacedByRuleId} <> ${t.ruleId}))`,
    ),
  ],
);

/** Human-channel command receipts of the audit assistance loop. Append-only. */
export const auditAssistanceEvents = pgTable(
  'audit_assistance_events',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    companyId: uuid('company_id').notNull(),
    actorMembershipId: uuid('actor_membership_id').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    fingerprint: text('fingerprint').notNull(),
    action: text('action', {
      enum: [
        'draft.reviewed',
        'draft.applied',
        'rule.proposed',
        'rule.decided',
      ],
    }).notNull(),
    targetId: uuid('target_id').notNull(),
    receipt: jsonb('receipt').$type<unknown>().notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    uniqueIndex('audit_assistance_events_command_unique').on(
      t.workspaceId,
      t.actorMembershipId,
      t.idempotencyKey,
    ),
    foreignKey({
      name: 'audit_assistance_events_company_fk',
      columns: [t.workspaceId, t.companyId],
      foreignColumns: [companies.workspaceId, companies.id],
    }),
    foreignKey({
      name: 'audit_assistance_events_actor_fk',
      columns: [t.workspaceId, t.actorMembershipId],
      foreignColumns: [
        workspaceMemberships.workspaceId,
        workspaceMemberships.id,
      ],
    }),
    check(
      'audit_assistance_events_shape_check',
      sql`${t.fingerprint} ~ '^[a-f0-9]{64}$' AND length(${t.idempotencyKey}) BETWEEN 1 AND 200 AND jsonb_typeof(${t.receipt}) = 'object'`,
    ),
  ],
);

/** Attributed agent-channel trace: no passage text, value, query, token or file content. Append-only. */
export const auditAgentInteractions = pgTable(
  'audit_agent_interactions',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id').notNull(),
    companyId: uuid('company_id').notNull(),
    actorMembershipId: uuid('actor_membership_id').notNull(),
    operation: text('operation', { enum: AUDIT_AGENT_OPERATIONS }).notNull(),
    capabilityVersion: text('capability_version').notNull(),
    caseId: uuid('case_id'),
    declaredClient: text('declared_client'),
    declaredModel: text('declared_model'),
    outcome: text('outcome').notNull(),
    targetIds: jsonb('target_ids').$type<unknown>().notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    index('audit_agent_interactions_actor_idx').on(
      t.workspaceId,
      t.companyId,
      t.actorMembershipId,
      t.recordedAt,
    ),
    foreignKey({
      name: 'audit_agent_interactions_company_fk',
      columns: [t.workspaceId, t.companyId],
      foreignColumns: [companies.workspaceId, companies.id],
    }),
    foreignKey({
      name: 'audit_agent_interactions_case_fk',
      columns: [t.workspaceId, t.companyId, t.caseId],
      foreignColumns: [
        certificationCases.workspaceId,
        certificationCases.companyId,
        certificationCases.id,
      ],
    }),
    foreignKey({
      name: 'audit_agent_interactions_actor_fk',
      columns: [t.workspaceId, t.actorMembershipId],
      foreignColumns: [
        workspaceMemberships.workspaceId,
        workspaceMemberships.id,
      ],
    }),
    check(
      'audit_agent_interactions_shape_check',
      sql`${t.capabilityVersion} = 'audit-agent/v1' AND ${t.outcome} ~ '^[a-z_]{1,40}$' AND (${t.declaredClient} IS NULL OR ${t.declaredClient} ~ ${LABEL_PATTERN}) AND (${t.declaredModel} IS NULL OR ${t.declaredModel} ~ ${LABEL_PATTERN}) AND jsonb_typeof(${t.targetIds}) = 'object' AND octet_length(${t.targetIds}::text) <= 1024`,
    ),
  ],
);
