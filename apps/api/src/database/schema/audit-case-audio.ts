import { sql } from 'drizzle-orm';
import {
  check,
  customType,
  foreignKey,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { certificationCases } from './certification.js';
import { workspaceMemberships } from './core.js';

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
});

// The native Certification PDF register, Questionnaire content and agent reading
// snapshots never treat a pilot recording as a Document, approval or finding.
function receiptColumns() {
  return {
    workspaceId: uuid('workspace_id').notNull(),
    companyId: uuid('company_id').notNull(),
    caseId: uuid('case_id').notNull(),
    documentId: uuid('document_id').notNull(),
    versionId: uuid('version_id').notNull(),
    sha256: text('sha256').notNull(),
    actorMembershipId: uuid('actor_membership_id').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    fingerprint: text('fingerprint').notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull(),
  };
}

/** A single append-only track per Case, up to three immutable recordings. */
export const auditCaseAudioVersions = pgTable(
  'audit_case_audio_versions',
  {
    ...receiptColumns(),
    revision: integer('revision').notNull(),
    durationMs: integer('duration_ms').notNull(),
    content: bytea('content').notNull(),
    scanEngine: text('scan_engine').notNull(),
    scannedAt: timestamp('scanned_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    uniqueIndex('audio_version_unique').on(t.versionId),
    uniqueIndex('audio_case_revision').on(
      t.workspaceId,
      t.companyId,
      t.caseId,
      t.revision,
    ),
    uniqueIndex('audio_source_unique').on(
      t.workspaceId,
      t.companyId,
      t.caseId,
      t.documentId,
      t.versionId,
      t.sha256,
    ),
    uniqueIndex('audio_upload_key').on(
      t.workspaceId,
      t.companyId,
      t.caseId,
      t.actorMembershipId,
      t.idempotencyKey,
    ),
    foreignKey({
      name: 'audio_case_fk',
      columns: [t.workspaceId, t.companyId, t.caseId],
      foreignColumns: [
        certificationCases.workspaceId,
        certificationCases.companyId,
        certificationCases.id,
      ],
    }),
    foreignKey({
      name: 'audio_version_actor_fk',
      columns: [t.workspaceId, t.actorMembershipId],
      foreignColumns: [
        workspaceMemberships.workspaceId,
        workspaceMemberships.id,
      ],
    }),
    check(
      'audio_valid_version',
      sql`${t.revision} BETWEEN 1 AND 3 AND ${t.durationMs} BETWEEN 1 AND 1200000 AND octet_length(${t.content}) = 44 + 8 * ${t.durationMs} AND ${t.sha256} = encode(sha256(${t.content}), 'hex') AND ${t.scanEngine} LIKE 'ClamAV %' AND length(${t.idempotencyKey}) BETWEEN 1 AND 200 AND ${t.fingerprint} ~ '^[0-9a-f]{64}$'`,
    ),
  ],
);

/** Server-observed PCM spans. No transcript, approval or semantic assertion. */
export const auditCaseAudioInspections = pgTable(
  'audit_case_audio_inspections',
  {
    ...receiptColumns(),
    clipId: uuid('clip_id').primaryKey(),
    clipStartMs: integer('clip_start_ms').notNull(),
    clipDurationMs: integer('clip_duration_ms').notNull(),
    startMs: integer('start_ms').notNull(),
    endMs: integer('end_ms').notNull(),
    pcmSha256: text('pcm_sha256').notNull(),
  },
  (t) => [
    uniqueIndex('audio_inspection_key').on(
      t.workspaceId,
      t.companyId,
      t.caseId,
      t.actorMembershipId,
      t.idempotencyKey,
    ),
    foreignKey({
      name: 'audio_inspected_version_fk',
      columns: [
        t.workspaceId,
        t.companyId,
        t.caseId,
        t.documentId,
        t.versionId,
        t.sha256,
      ],
      foreignColumns: [
        auditCaseAudioVersions.workspaceId,
        auditCaseAudioVersions.companyId,
        auditCaseAudioVersions.caseId,
        auditCaseAudioVersions.documentId,
        auditCaseAudioVersions.versionId,
        auditCaseAudioVersions.sha256,
      ],
    }),
    foreignKey({
      name: 'audio_inspection_actor_fk',
      columns: [t.workspaceId, t.actorMembershipId],
      foreignColumns: [
        workspaceMemberships.workspaceId,
        workspaceMemberships.id,
      ],
    }),
    check(
      'audio_valid_inspection',
      sql`${t.clipStartMs} >= 0 AND ${t.clipDurationMs} BETWEEN 1 AND 180000 AND ${t.clipStartMs} <= 1200000 - ${t.clipDurationMs} AND ${t.startMs} >= 0 AND ${t.startMs} < ${t.endMs} AND ${t.endMs} <= ${t.clipDurationMs} AND ${t.endMs} - ${t.startMs} <= 30000 AND ${t.pcmSha256} ~ '^[0-9a-f]{64}$' AND length(${t.idempotencyKey}) BETWEEN 1 AND 200 AND ${t.fingerprint} ~ '^[0-9a-f]{64}$'`,
    ),
  ],
);
