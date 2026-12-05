# Agent audit assistance: technical contract

Behaviour authority: [agent audit assistance PRD](../../product/agent-audit-assistance-prd.md). This note fixes the shared module layout, tables, HTTP shapes and tool names so that separately written parts compose. `apps/api/openapi.yaml` becomes the HTTP authority once the routes exist.

## Ownership of files

| Part                    | Owns                                                                                                                         |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| API core                | `apps/api/src/audit-assistance/**` except `review*`, `improvement*`, `apply*` files; `apps/api/src/database/schema/audit-assistance.ts`; its migration; module registration |
| Human review and rules  | `apps/api/src/audit-assistance/review*.ts`, `improvement*.ts`, `apply*.ts`, `audit-assistance-web.controller.ts`; `apps/web/src/clarity/agent-review/**`             |
| MCP server              | `apps/api/src/audit-agent-mcp/**`                                                                                              |
| Evaluation and journey  | `apps/api/src/audit-assistance-evaluation/**`, `apps/web/e2e/agent-audit-*.ts`, `docs/agents/agent-audit-local-use.md`       |

## Piece identity and category

- `pieceId` is the `audit_piece_readings.id` once read, and before reading a deterministic UUID v5-like SHA-256 identity of `(projectId, documentId, versionId, representationId|docxSourceId)`; the API returns one stable `pieceId` for the same exact representation.
- `category` is `case:<CertificationDocumentRole>` for a Case attachment and `document:<working document type>` otherwise. Rules refer to categories, never to titles.

## Tables (one migration, Drizzle schema `audit-assistance.ts`)

- `audit_agent_selections`: id, workspace_id, company_id, project_id, case_id, actor_membership_id, declared_client, declared_model, idempotency_key, fingerprint, created_at, expires_at (created + 24 h). Unique (workspace_id, actor_membership_id, idempotency_key).
- `audit_reading_jobs`: id, workspace_id, company_id, project_id, case_id, revision, lease_id, lease_expires_at, created_at, updated_at. Unique (company_id, case_id).
- `audit_piece_readings`: id, workspace_id, company_id, project_id, document_id, version_id, representation_id null, docx_source_id null, sha256, parser_version, state (`readable|partial|unreadable|failed`), units_total, units_readable, issues jsonb, passages jsonb (`[{locator, page, text, sha256}]`, at most 2 MiB text), read_at. Unique (company_id, project_id, version_id, coalesce(representation_id), coalesce(docx_source_id), sha256, parser_version).
- `audit_reading_step_receipts`: job_id, actor_membership_id, idempotency_key, fingerprint, receipt jsonb, recorded_at. Unique (job_id, actor_membership_id, idempotency_key).
- `audit_form_drafts`: id, workspace_id, company_id, project_id, case_id, selection_id, family, model_version, case_revision, reading_snapshot_hash, rule_set_fingerprint, actor_membership_id, declared_client, declared_model, idempotency_key, fingerprint, revision (starts 1, bumped by each review), status (`in_review|applied|superseded`), applied_case_revision null, applied_at null, applied_by null, created_at. Unique (workspace_id, actor_membership_id, idempotency_key).
- `audit_form_draft_fields`: draft_id, field_key, status (`proposed|to_complete`), value null, citations jsonb, rationale null, outcome (`accepted|flagged|rejected`), codes text[]. PK (draft_id, field_key). Immutable.
- `audit_draft_field_reviews`: id, draft_id, field_key, draft_revision, decision (`accept|reject|correct`), replacement_value null, reason_code null (`wrong_source|unsupported_value|wrong_format|missed_contradiction|omission|other`, required for reject and correct), scope (`case_exception|recurring`), note null, actor_membership_id, recorded_at. Unique (draft_id, draft_revision). Append-only.
- `audit_improvement_rules`: id, workspace_id, company_id, lineage_id, version, kind (`automatic_check|agent_guidance|regression_case`), family, field_key, parameters jsonb, instruction null, severity (`block|flag`) null, status (`proposed|approved|revoked|superseded`), source_review_ids uuid[], proposed_by, proposed_at, decided_by null, decided_at null, revoked_by null, revoked_at null. Unique (lineage_id, version).
- `audit_assistance_events`: id, workspace_id, company_id, actor_membership_id, idempotency_key, fingerprint, action (`draft.reviewed|draft.applied|rule.proposed|rule.approved|rule.revoked`), target_id, receipt jsonb, recorded_at. Unique (workspace_id, actor_membership_id, idempotency_key). Append-only.
- `audit_agent_interactions`: id, workspace_id, company_id, actor_membership_id, operation, capability_version, case_id null, declared_client null, declared_model null, outcome, target_ids jsonb, recorded_at. Append-only.

Append-only and immutable rows are enforced by triggers, following `drizzle/0120_dossier_analysis.sql`.

## Agent channel (`/api/audit-agent`)

All responses are JSON; every write needs `Idempotency-Key`. Errors: 400 invalid input, 404 hidden or missing (identical), 409 stale/conflict/busy (`{code}` among `stale_case`, `stale_model`, `stale_reading`, `busy`, `idempotency_conflict`, `not_draftable`), 503 disabled.

| Method and path                                   | Body or query                                                                                           | Response                                                                                                                                                                                                                                                       |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /dossiers`                                   | —                                                                                                       | `{items:[{caseId, orderReference, clientName, projectId, projectName, step}]}` at most 50, ordered by order reference                                                                                                                                        |
| `POST /selections`                                | `{caseId, orderReference}`                                                                              | `{selectionId, caseId, orderReference, clientName, projectId, step, expiresAt}`; wrong reference → 404                                                                                                                                                        |
| `GET /selections/:id/pieces`                      | —                                                                                                       | `{dossierState:'complete'|'incomplete', counts:{pending, readable, partial, unreadable, failed, not_evaluated}, pieces:[{pieceId, documentTitle, category, versionNumber, kind:'pdf'|'docx'|null, state, unitsTotal, unitsReadable, issues:[{code, locator}], reason}], blockers:[{pieceId, state, reason}]}` |
| `POST /selections/:id/reading-steps`              | `{maxPieces: 1..5}`                                                                                     | `{processed:[{pieceId, state}], remaining, dossierState, counts}`                                                                                                                                                                                              |
| `GET /selections/:id/findings`                    | `field?`                                                                                                | `{readingSnapshotHash, dossierState, absenceEstablished, untrusted:true, fields:[{field, evidence:'found'|'none_in_readable'|'not_establishable', candidates:[{value, pieceId, category, locator, quote}], comparisons:[{outcome:'match'|'conflict'|'clarify', basis, values:[...]}]}]}` |
| `GET /selections/:id/passages`                    | `pieceId, locator`                                                                                      | `{pieceId, locator, text, sha256, untrusted:true}`                                                                                                                                                                                                             |
| `GET /selections/:id/form-models/:family`         | —                                                                                                       | `{family, modelVersion, certificationBodyLayout:'unqualified', caseRevision, readingSnapshotHash, ruleSetFingerprint, fields:[{key, type, maxLength, evidence:'cited'|'human', enumValues, engineField}], nativeValues:{[key]: value|null}, guidance:[{ruleId, version, fieldKey, preferPieceCategories, instruction}]}` |
| `POST /selections/:id/drafts`                     | `{family, modelVersion, caseRevision, readingSnapshotHash, fields:[{key, status, value?, citations?:[{pieceId, locator, quote}], rationale?}]}` | `{draftId, revision, fields:[{key, status, outcome, codes}], nativePayloadPreview:{[key]: value}}`                                                                                                                                                            |
| `GET /selections/:id/drafts`                      | —                                                                                                       | `{drafts:[{draftId, family, modelVersion, status, revision, createdAt, fields:[{key, status, outcome, codes, review:{decision, reasonCode, scope}|null}]}]}`                                                                                                   |

Families: `certification-application`, `stage-1-plan`, `stage-2-plan`, `stage-1-report`, `stage-2-report`, `certificate-data`.

## Human channel (`/api/audit-assistance`)

| Method and path                                         | Body                                                                   | Response                                                    |
| ------------------------------------------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------- |
| `GET /cases/:caseId/drafts`                             | —                                                                      | drafts with fields, citations with exact passages, native values, codes, reviews |
| `POST /drafts/:draftId/reviews`                         | `{expectedRevision, fieldKey, decision, replacementValue?, reasonCode?, scope, note?}` | `{draftId, revision}`                                       |
| `POST /drafts/:draftId/apply`                           | `{expectedRevision}`                                                    | `{draftId, appliedCaseRevision}`; stale → 409               |
| `GET /improvement/observations`                         | —                                                                      | grouped observations with recurrence                         |
| `GET /improvement/rules`                                | —                                                                      | rules with versions and status                               |
| `POST /improvement/rules`                               | `{kind, family, fieldKey, parameters, instruction?, severity?, sourceReviewIds, lineageId?}` | `{ruleId, version}`                                         |
| `POST /improvement/rules/:ruleId/decision`              | `{decision:'approve'|'revoke'}`                                         | `{ruleId, status}`                                          |

## MCP tools (`prisma-audit-agent`)

| Tool                    | REST call                                   | Read-only |
| ----------------------- | ------------------------------------------- | --------- |
| `list_audit_dossiers`   | `GET /dossiers`                             | yes       |
| `select_audit_dossier`  | `POST /selections`                          | no (idempotent) |
| `get_dossier_pieces`    | `GET /selections/:id/pieces`                | yes       |
| `read_dossier_pieces`   | `POST /selections/:id/reading-steps`        | no (idempotent) |
| `get_dossier_findings`  | `GET /selections/:id/findings`              | yes       |
| `read_dossier_passage`  | `GET /selections/:id/passages`              | yes       |
| `get_form_model`        | `GET /selections/:id/form-models/:family`   | yes       |
| `submit_form_draft`     | `POST /selections/:id/drafts`               | no (idempotent) |
| `get_draft_reviews`     | `GET /selections/:id/drafts`                | yes       |

Write tools take an `idempotencyKey` argument (UUID) forwarded as `Idempotency-Key`; the agent repeats it to resume safely.
