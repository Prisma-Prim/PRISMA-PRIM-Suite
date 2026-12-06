# Agent audit assistance: technical contract

Behaviour authority: [agent audit assistance PRD](../../product/agent-audit-assistance-prd.md). This note fixes the shared module layout, tables, HTTP shapes and tool names so that separately written parts compose. `apps/api/openapi.yaml` becomes the HTTP authority once the routes exist.

## Ownership of files

| Part                   | Owns                                                                                                                                                                        |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API core               | `apps/api/src/audit-assistance/**` except `review*`, `improvement*`, `apply*` files; `apps/api/src/database/schema/audit-assistance.ts`; its migration; module registration |
| Human review and rules | `apps/api/src/audit-assistance/review*.ts`, `improvement*.ts`, `apply*.ts`, `audit-assistance-web.controller.ts`; `apps/web/src/clarity/agent-review/**`                    |
| MCP server             | `apps/api/src/audit-agent-mcp/**`                                                                                                                                           |
| Evaluation and journey | `apps/api/src/audit-assistance-evaluation/**`, `apps/web/e2e/agent-audit-*.ts`, `docs/agents/agent-audit-local-use.md`                                                      |

## Piece identity and category

- `pieceId` is a deterministic UUID v5-like SHA-256 identity of `(projectId, documentId, versionId, representationId|docxSourceId, sha256)`, independent of the parser: the API returns one stable `pieceId` for the same exact representation, before and after any reading and across parser versions. Its reading's `audit_piece_readings.id` is another identity of the same key with the parser version, so each parser version keeps its own reading.
- `category` is `case:<CertificationDocumentRole>` for a Case attachment and `document:<working document type>` otherwise. Rules refer to categories, never to titles.

## Tables (one migration, Drizzle schema `audit-assistance.ts`)

- `audit_agent_selections`: id, workspace_id, company_id, project_id, case_id, actor_membership_id, declared_client, declared_model, idempotency_key, fingerprint, created_at, expires_at (created + 24 h). Unique (workspace_id, actor_membership_id, idempotency_key).
- `audit_reading_jobs`: id, workspace_id, company_id, project_id, case_id, revision, lease_id, lease_expires_at, created_at, updated_at. Unique (company_id, case_id).
- `audit_piece_readings`: id, workspace_id, company_id, project_id, document_id, version_id, representation_id null, docx_source_id null, sha256, parser_version, state (`readable|partial|unreadable|failed`), units_total, units_readable, issues jsonb, passages jsonb (`[{locator, page, text, sha256}]`, at most 2 MiB text and 3 MiB as stored, `octet_length(passages::text)`; text without U+0000 or lone surrogates). A reading whose content PostgreSQL refuses is stored `failed` with issue `text_not_storable` and no passage; a piece whose preserved bytes no longer match their checksum is stored `failed` with issue `source_unavailable`, read_at, attempts (1..2). Unique (company_id, project_id, version_id, coalesce(representation_id), coalesce(docx_source_id), sha256, parser_version). A trigger refuses every update but one: a `failed` reading read again under the same identity with `attempts` + 1.
- `audit_reading_step_receipts`: job_id, actor_membership_id, idempotency_key, fingerprint, receipt jsonb, recorded_at. Unique (job_id, actor_membership_id, idempotency_key).
- `audit_form_drafts`: id, workspace_id, company_id, project_id, case_id, selection_id, family, model_version, case_revision, reading_snapshot_hash, rule_set_fingerprint, actor_membership_id, declared_client, declared_model, idempotency_key, fingerprint, revision (starts 1, bumped by each review), status (`in_review|applied|superseded`), applied_case_revision null, applied_at null, applied_by null, created_at. Unique (workspace_id, actor_membership_id, idempotency_key).
- `audit_form_draft_fields`: draft_id, field_key, status (`proposed|to_complete`), value null, citations jsonb, rationale null, outcome (`accepted|flagged|rejected`), codes text[]. PK (draft_id, field_key). Immutable.
- `audit_draft_field_reviews`: id, draft_id, field_key, draft_revision, decision (`accept|reject|correct`), replacement_value null, reason_code null (`wrong_source|unsupported_value|wrong_format|missed_contradiction|omission|other`, required for reject and correct), scope (`case_exception|recurring`), note null, actor_membership_id, recorded_at. Unique (draft_id, draft_revision). Append-only.
- `audit_improvement_rules`: id, workspace_id, company_id, lineage_id, version, kind (`automatic_check|agent_guidance|regression_case`), family, field_key, parameters jsonb, instruction null (stored trimmed, 1..600), instruction_origin (`generated|member`, null exactly when instruction is), severity (`block|flag`) null, status (`suggested|active|disabled|dismissed`), source_review_ids uuid[] (1..100, only ever grows), proposed_by, proposed_at. Unique (lineage_id, version). A trigger allows only `status` and growing `source_review_ids` to change, along suggested → active or dismissed, active → disabled, disabled → active; rows are never deleted.
- `audit_improvement_rule_decisions`: id, sequence (identity, the history order), workspace_id, company_id, rule_id, decision (`confirm|postpone|dismiss|disable|enable`), channel (`human_channel|agent_elicited|agent_relayed`), actor_membership_id, recorded_at. Append-only.
- `audit_assistance_events`: id, workspace_id, company_id, actor_membership_id, idempotency_key, fingerprint, action (`draft.reviewed|draft.applied|rule.proposed|rule.decided`), target_id, receipt jsonb, recorded_at. Unique (workspace_id, actor_membership_id, idempotency_key). Append-only.
- `audit_agent_interactions`: id, workspace_id, company_id, actor_membership_id, operation, capability_version, case_id null, declared_client null, declared_model null, outcome, target_ids jsonb, recorded_at. Append-only.

Append-only and immutable rows are enforced by triggers, following `drizzle/0120_dossier_analysis.sql`.

## Agent channel (`/api/audit-agent`)

All responses are JSON; every write needs `Idempotency-Key`. Errors: 400 invalid input, 404 hidden or missing (identical), 400 `invalid_cursor` for a page cursor not issued for that request, 409 stale/conflict/busy (`{code}` among `stale_case`, `stale_model`, `stale_reading`, `busy`, `idempotency_conflict`, `not_draftable`; `busy` adds `retryAfterSeconds`, an integer from 1 to 60, after which the same call with the same key is retried), 503 disabled.

| Method and path                                | Body or query                                                                                                                                   | Response                                                                                                                                                                                                                                                                                              |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /dossiers`                                | `orderReference?` (prefix), `cursor?`                                                                                                           | `{items:[{caseId, orderReference, clientName, projectId, projectName, step}], truncated, nextCursor}`, 25 per page, ordered by order reference                                                                                                                                                        |
| `POST /selections`                             | `{caseId, orderReference}`                                                                                                                      | `{selectionId, caseId, orderReference, clientName, projectId, step, expiresAt}`; wrong reference → 404                                                                                                                                                                                                |
| `GET /selections/:id/pieces`                   | `cursor?`                                                                                                                                       | `{dossierState:'complete'                                                                                                                                                                                                                                                                             | 'incomplete', counts:{pending, readable, partial, unreadable, failed, not_evaluated}, pieces:[{pieceId, documentTitle, category, versionNumber, kind:'pdf' | 'docx'                                                                                                                                              | null, state, unitsTotal, unitsReadable, issues:[{code, locator}], reason}], blockers:[{pieceId, state, reason}], blockersTruncated, truncated, nextCursor}`, 25 per page; per piece also `issueCounts:[{code, count}]`, `issuesTruncated` (`issues`lists the first 50),`locators`(the first 50),`locatorCount`, `locatorsTruncated`; per piece and blocker also `attemptsUsed`, `attemptsLeft` (0..2) |
| `POST /selections/:id/reading-steps`           | `{maxPieces: 1..5}`                                                                                                                             | `{processed:[{pieceId, state, reason, attemptsUsed, attemptsLeft}], remaining, dossierState, counts, timeBudgetReached, nextAction:'continue_reading'\|'reading_finished'}`                                                                                                                           |
| `GET /selections/:id/findings`                 | `field?`, `family?`, `cursor?`                                                                                                                  | `{readingSnapshotHash, dossierState, absenceEstablished, untrusted:true, fields:[{field, evidence:'found'                                                                                                                                                                                             | 'none_in_readable'                                                                                                                                         | 'not_establishable', candidates:[{value, pieceId, category, locator, quote}], comparisons:[{outcome:'match'                                         | 'conflict'                                                                                                                                                                                                                                                                                                                                                                                            | 'clarify', basis, values:[...]}], analysisComplete}]}`; per field also `formKeys`(with`family`, else null), `candidatesTruncated`, `comparisonsTruncated`; page `truncated`, `nextCursor` |
| `GET /selections/:id/passages`                 | `pieceId, locator, offset?`                                                                                                                     | `{pieceId, locator, text, offset, length, nextOffset, sha256, untrusted:true}`; a passage of up to 2 MiB comes in parts of at most 65,536 UTF-16 code units from `offset`, never splitting a character, with the `length` and `sha256` of the whole passage and `nextOffset` null after the last part |
| `GET /selections/:id/pieces/:pieceId/passages` | `cursor?`                                                                                                                                       | `{pieceId, passages:[{locator, page, length, preview, sha256}], passageCount, untrusted:true, truncated, nextCursor}`, 100 per page                                                                                                                                                                   |
| `GET /selections/:id/search`                   | `q`, `pieceId?`, `cursor?`                                                                                                                      | `{hits:[{pieceId, locator, page, before, match, after, sha256}], untrusted:true, truncated, nextCursor}`, 20 per page; the trace keeps no query                                                                                                                                                       |
| `GET /selections/:id/form-models/:family`      | —                                                                                                                                               | `{family, modelVersion, draftable, notDraftableReason:'no_family_authority'                                                                                                                                                                                                                           | 'not_at_case_step'                                                                                                                                         | null, certificationBodyLayout:'unqualified', caseRevision, readingSnapshotHash, ruleSetFingerprint, fields:[{key, type, maxLength, evidence:'cited' | 'human', enumValues, engineField, format, minLength:1, minimum, maximum, maxDecimals, zeroAllowed, maxItems, itemMaxLength, checks}], nativeValues:{[key]: value                                                                                                                                                                                                                                      | null}, guidance:[{ruleId, version, fieldKey, preferPieceCategories, instruction}]}`                                                                                                       |
| `POST /selections/:id/drafts`                  | `{family, modelVersion, caseRevision, readingSnapshotHash, fields:[{key, status, value?, citations?:[{pieceId, locator, quote}], rationale?}]}` | `{draftId, revision, fields:[{key, status, outcome, codes}], nativePayloadPreview:{[key]: value}}`                                                                                                                                                                                                    |
| `GET /selections/:id/drafts`                   | —                                                                                                                                               | `{drafts:[{draftId, family, modelVersion, status, revision, createdAt, fields:[{key, status, proposedValue, outcome, codes, review:{decision, replacementValue, reasonCode, scope}                                                                                                                    | null}]}]}`                                                                                                                                                 |
| `GET /rule-questions`                          | `language?` (`en                                                                                                                                | fr                                                                                                                                                                                                                                                                                                    | ro                                                                                                                                                         | ru`, default `en`), `ruleId?`                                                                                                                       | `{language, questions:[RuleQuestion & {text, answers:[{answer:'confirm'                                                                                                                                                                                                                                                                                                                               | 'not_now'                                                                                                                                                                                 | 'never', label}]}], truncated}`, at most 20; 400 `invalid_query`; 403 without any family authority |
| `POST /rule-questions/answers`                 | `{ruleIds, answer:'confirm'                                                                                                                     | 'not_now'                                                                                                                                                                                                                                                                                             | 'never', channel:'elicited'                                                                                                                                | 'relayed'}`                                                                                                                                         | `RuleDecisionReceipt` with channel `agent_elicited` or `agent_relayed`; 400 `invalid_answer`; 404 identical; 409 `question_changed`                                                                                                                                                                                                                                                                   |

Replaying a reading step keeps the recorded results for pieces the caller can still see and reports dossier state, counts, and remaining work from the caller's current view.

Families: `certification-application`, `stage-1-plan`, `stage-2-plan`, `stage-1-report`, `stage-2-report`, `certificate-data`, `certification-agreement`. Which native forms are not families, and why: PRD §7.1.

`draftable` in the form model is true exactly when a draft of the family submitted now would not be refused `not_draftable`; `notDraftableReason` says why not: `no_family_authority` (the actor lacks the family's native authority) or `not_at_case_step` (the native draft context refuses the family at the Case step). Both are read in the form model's snapshot without locks; a submission rechecks them under share locks.

`GET /selections/:id/drafts` lists, like the human `GET /cases/:caseId/drafts`, only the drafts of families whose native authority the actor holds (PRD §5), filtered before the 50-draft limit; another family's drafts and reviews are omitted without any count, so a hidden family reads exactly as an absent one. Per field, `proposedValue` follows the human channel's rule: the value the agent proposed, or null for a field `to_complete` or rejected by validation; `review` is the latest decision, with `replacementValue` the person's value for a correction and null for any other decision.

Date grounding (`quotedDates` in `draft-validation.ts`, PRD §8): a proposed date is ISO; a quote grounds it when it writes that date as ISO, as a day-first numeric date (`.`, `/` or `-`, one or two digits for day and month, four for the year) or with a Romanian, Russian genitive, French or English month name after the day. Two-digit years and month-first readings are never used.

Stored codes (`boundedCodes`, PRD §8): a field stores at most 40 codes, the database check and the web limit. Beyond 40 it keeps the first 39 (rejections first, then flags) and ends with `more_codes:<n>`, where n is the number left out; the rule references read from the codes are therefore at most 39. The outcome is computed from every code, so a field with more than 40 blocking rules stays `rejected`. Clarity and the review export label `more_codes`.

A draft string (value, rationale, locator, quote, and every other string member) holding U+0000 or an unpaired surrogate (U+D800 to U+DFFF) is refused with 400 `invalid_draft` before anything is stored, instead of failing in the database; a paired surrogate such as an emoji stays valid.

Text spelling (`spelledIn`, PRD §8): a `text` or `multiline` value is grounded when its folded form (case, accents, compatibility forms, whitespace) is in a quote. Each folded match is mapped back to its span of the quote; when no span equals the value up to NFC composition, whitespace runs and ş/ș, ţ/ț, the field is flagged `value_spelling_differs`. The code is labelled in the Clarity copy and the review export in four languages.

Cross-form concordance at submission compares with the recorded native values and with the latest draft of each other family of the Case (by `created_at`, then id), only while that draft is `in_review`. Older drafts never count. In that draft, a field whose latest review is `reject` is skipped and a field whose latest review is `correct` compares the replacement value. Drafts are not superseded in storage; this reading only chooses what concordance compares.

Number grounding (`quotedNumbers`, PRD §8): a quote is read as whole written numbers; one space (also no-break U+00A0, narrow no-break U+202F or thin U+2009), `.` or `,` between groups of exactly three digits joins them, so `1 250` reads 1250 and never 1 or 250. A lone `1.250` or `1,250` reads 1250 and 1.25; `1.250,5` and `1,250.5` read 1250.5; a token that fits no number form, such as `10.03.2026`, reads nothing. A hyphen-minus or U+2212 right before a number, not after a letter, digit, `.` or `,`, makes the first number of its run negative. `normalizeValue` accepts a decimal comma in a decimal (`38,5` becomes `38.5`), so a human correction may use it.

A citation whose `locator` or `quote` is blank after trimming is refused with 400 `invalid_draft`, message `Blank citation quote at fields[i].citations[j].quote.` (or `.locator`), before anything is stored. A one-character quote stays valid: a value can be one digit. Other malformed fields keep the message `Invalid draft field.`

## Human channel (`/api/audit-assistance`)

| Method and path                                       | Body                                                                                         | Response                                                                         |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `GET /cases/:caseId/drafts`                           | —                                                                                            | drafts with fields, citations with exact passages, native values, codes, reviews |
| `GET /drafts/:draftId/export?language=en\|fr\|ro\|ru` | —                                                                                            | the non-official review export (PDF) of one draft                                |
| `POST /drafts/:draftId/reviews`                       | `{expectedRevision, fieldKey, decision, replacementValue?, reasonCode?, scope, note?}`       | `{draftId, revision}`                                                            |
| `POST /drafts/:draftId/apply`                         | `{expectedRevision}`                                                                         | `{draftId, appliedCaseRevision}`; stale → 409                                    |
| `GET /improvement/observations`                       | —                                                                                            | grouped observations with recurrence                                             |
| `GET /improvement/rules`                              | —                                                                                            | rules with versions and status                                                   |
| `POST /improvement/rules`                             | `{kind, family, fieldKey, parameters, instruction?, severity?, sourceReviewIds, lineageId?}` | `{ruleId, version}`                                                              |
| `POST /improvement/rules/decisions`                   | `{decision, ruleIds}`                                                                        | `{decision, rules: [{ruleId, status}]}`                                          |

## MCP tools (`prisma-audit-agent`)

| Tool                   | REST call                                      | Read-only       |
| ---------------------- | ---------------------------------------------- | --------------- |
| `list_audit_dossiers`  | `GET /dossiers`                                | yes             |
| `select_audit_dossier` | `POST /selections`                             | no (idempotent) |
| `get_dossier_pieces`   | `GET /selections/:id/pieces`                   | yes             |
| `read_dossier_pieces`  | `POST /selections/:id/reading-steps`           | no (idempotent) |
| `get_dossier_findings` | `GET /selections/:id/findings`                 | yes             |
| `search_dossier_text`  | `GET /selections/:id/search`                   | yes             |
| `list_piece_passages`  | `GET /selections/:id/pieces/:pieceId/passages` | yes             |
| `read_dossier_passage` | `GET /selections/:id/passages`                 | yes             |
| `get_form_model`       | `GET /selections/:id/form-models/:family`      | yes             |
| `submit_form_draft`    | `POST /selections/:id/drafts`                  | no (idempotent) |
| `get_draft_reviews`    | `GET /selections/:id/drafts`                   | yes             |

Write tools take an `idempotencyKey` argument (UUID) forwarded as `Idempotency-Key`; the agent repeats it to resume safely.

## Human channel shapes

Owned by the human review part. The API types live in `apps/api/src/audit-assistance/review-contract.ts`; the Clarity parser in `apps/web/src/clarity/agent-review/agent-review-response.ts` proves exactly these fields and fails closed on anything else.

Common rules:

- Every route uses the ordinary web actor context (`x-workspace-context-id`, `x-company-context-id`). A request whose Bearer token verifies as an audit-agent session (`ClerkResourceIdentityAdapter` in `identity/clerk-identity.adapter.ts`) is refused with 403 before any read: it is authenticated, on the wrong channel. A token that does not verify gets the ordinary web 401; outside the gated test/demo identity mode, where no token is verified and the unverified audience claim stands in, the guard never decides on an unverified claim. Whatever the transport, the ordinary web identity itself (`clerkGateway` in `identity/clerk-identity.adapter.ts`, used by every non-agent route) refuses with 401 a Clerk-verified token whose `aud` names that audience or `KNOWLEDGE_TOKEN_AUDIENCE`, so a bare `Authorization` header or the session cookie is refused too; the resource channels (Knowledge and the agent channel) verify through `ClerkResourceIdentityAdapter`, which requires only their own audience, refuses a token that also names the other protected audience, and refuses to start when the two settings are equal.
- Every write needs `Idempotency-Key` (1..200 characters; Clarity sends a UUID). The same key with the same body returns the stored receipt; the same key with another body returns 409 `idempotency_conflict`. Receipts are rows of `audit_assistance_events`.
- Errors: 400 `{code, message}` invalid input (`invalid_review`, `invalid_apply`, `invalid_rule`, `invalid_decision`, `invalid_provenance` for a malformed body; a missing or overlong key is refused with 400 too); 404 hidden or missing, identical; 409 `{code}` stale or conflicting state. Hidden pieces are omitted from citations without any count.
- Field values travel in their text form (`string`), as the agent proposes them and as `expected-outcomes.json` states them; the form model parses them for the native command.

```ts
type FormFamily =
  | 'certification-application'
  | 'stage-1-plan'
  | 'stage-2-plan'
  | 'stage-1-report'
  | 'stage-2-report'
  | 'certificate-data'
  | 'certification-agreement';
type ReasonCode =
  | 'wrong_source'
  | 'unsupported_value'
  | 'wrong_format'
  | 'missed_contradiction'
  | 'omission'
  | 'other';
type ReviewScope = 'case_exception' | 'recurring';
type RuleKind = 'automatic_check' | 'agent_guidance' | 'regression_case';
type RuleStatus = 'suggested' | 'active' | 'disabled' | 'dismissed';
type Person = { membershipId: string; displayName: string };
```

### `GET /cases/:caseId/drafts`

Live authority: `certification.read` on the Case (with its Project) plus, per draft, the native authority of its family (§5). Drafts of other families are omitted. Newest first, at most 50.

```ts
type CaseDrafts = {
  caseId: string;
  currentCaseRevision: number;
  drafts: DraftView[];
};
type DraftView = {
  draftId: string;
  family: FormFamily;
  modelVersion: string;
  status: 'in_review' | 'applied' | 'superseded';
  revision: number; // draft revision, 1 at submission, +1 per review
  createdAt: string; // ISO instant
  declaredClient: string | null; // declared label, grants nothing
  declaredModel: string | null;
  ruleSetFingerprint: string;
  caseRevision: number; // the Case revision the draft is bound to
  currentCaseRevision: number; // live; the draft is stale when different
  applied: { caseRevision: number; at: string; by: Person } | null;
  nativeStep: NativeStepView; // live; applying a draft only records the step, never validates it
  fields: DraftFieldView[]; // form model order
};
type DraftFieldView = {
  key: string;
  labelKey: string; // the form model's label key; clients localize known keys and otherwise show the key
  evidence: 'cited' | 'human'; // human: never proposed, never applied
  status: 'proposed' | 'to_complete';
  proposedValue: string | null; // null when to_complete or when outcome is rejected
  currentValue: string | null; // live native value in text form; null when not recorded
  outcome: 'accepted' | 'flagged' | 'rejected';
  codes: string[]; // validation codes of §8, e.g. 'quote_mismatch', 'rule_violation:<ruleId>/v<n>'
  rules: {
    ruleId: string;
    lineageId: string;
    version: number;
    kind: RuleKind;
    effect: 'violation' | 'flag';
  }[]; // the rule versions named by rule codes, read in the same Company
  rationale: string | null;
  citations: CitationView[]; // visible pieces only
  reviews: ReviewView[]; // oldest first; the last one is the field's current decision
};
type CitationView = PieceStanding & {
  pieceId: string;
  documentTitle: string;
  category: string; // 'case:<role>' | 'document:<type>'
  locator: string;
  quote: string;
  passage: { text: string; sha256: string } | null; // exact passage at the locator, re-read live
  original: {
    documentId: string;
    versionId: string;
    representationId: string;
    fileName: string;
  } | null; // PDF representation: GET /api/documents/:documentId/versions/:versionId/content/:representationId
};
type ReviewView = {
  reviewId: string;
  draftRevision: number; // the draft revision the reviewer decided on
  decision: 'accept' | 'reject' | 'correct';
  replacementValue: string | null; // correct only
  reasonCode: ReasonCode | null; // reject and correct only
  scope: ReviewScope;
  note: string | null;
  actor: Person;
  recordedAt: string;
};
```

```ts
type PieceStanding = {
  sha256: string | null;
  provenance:
    | 'as_uploaded'
    | 'declared_original'
    | 'declared_technical_copy'
    | 'declared_generated'; // latest declaration of the exact piece identity
  origin: 'received' | 'generated'; // generated exactly when declared generated
  approval: 'official' | 'draft' | 'superseded'; // native version status
};
type NativeStepView = {
  state: 'not_recorded' | 'recorded' | 'validated';
  validationAct:
    | 'application_review_accepted' // validated: the latest application review is accepted and newer than the latest application
    | 'stage_report_certification_body_approval' // validated: the latest report version carries the approval
    | 'certificate_draft_approved' // validated: the latest certificate draft approval is of the current draft, newer than the latest certificate data, and not in need of renewal (`approvalNeedsRenewal`, as the release view)
    | 'no_validation_act'; // plans: recorded at most
};
```

### `GET /drafts/:draftId/export`

Live authority and Company scope: those of `GET /cases/:caseId/drafts` for the draft's Case and family. A deterministic PDF (`application/pdf`, attachment `agent-proposal-<first 8 characters of the draft id>.pdf`, private no-store) rendered by the dossier register's renderer with the bundled DejaVu Sans fonts, in `language` `en` (default), `fr`, `ro` or `ru`; user-entered text is printed as entered. Every page carries the mark "Non-official draft for review — not a certification body document" (translated). Content: family, model version, Case order reference, draft identifier, submission time (UTC), draft status, bound Case revision, declared agent, native step and validation act; for each field its label, proposed value or "to complete" (or withheld when rejected by validation), current value, outcome, validation codes as text, and each citation with piece title, category and place in words, exact quote, provenance, origin and approval. No signature block, certificate number or certification body layout. 400 `invalid_export` for any other query; 403 for an agent-audience credential; 404 identical for a hidden or missing draft; 422 or 503 from the renderer, never a partial PDF. Records no event: like the other human reads, it changes nothing.

### `POST /drafts/:draftId/reviews`

```ts
type ReviewCommand = {
  expectedRevision: number; // the draft revision shown
  fieldKey: string;
  decision: 'accept' | 'reject' | 'correct';
  replacementValue?: string; // required for correct, 1..field maxLength (at most 4000), normalized by the form model; absent otherwise
  reasonCode?: ReasonCode; // required for reject and correct; absent for accept
  scope: ReviewScope; // accept: 'case_exception'
  note?: string; // 1..2000 characters
};
type ReviewReceipt = { draftId: string; revision: number; reviewId: string };
```

- 400 `invalid_review` for a malformed body, `field_not_reviewable` for a human-only or unknown field, `not_acceptable` to accept a field that is `to_complete` or `rejected`, `reason_required`, `replacement_required`, `invalid_value` when the form model refuses the replacement value.
- 409 `stale_draft` when `expectedRevision` is not the draft's revision, `draft_closed` when the draft is applied or superseded.
- One transaction: append `audit_draft_field_reviews`, bump `audit_form_drafts.revision`, append the `draft.reviewed` event.

### `POST /drafts/:draftId/apply`

```ts
type ApplyCommand = { expectedRevision: number };
type ApplyReceipt = { draftId: string; appliedCaseRevision: number };
```

- Merges the latest accept (proposed value) and correct (replacement value) decisions over the current native step payload; human-only fields keep their native values. Calls the family's native command in-process with the draft's bound `caseRevision` as expected revision, the actor as author and an idempotency key derived from the apply key, so a retried apply replays the native receipt instead of writing twice. A Stage report is recorded with `certificationBodyApproval: null`: an approval of an earlier version is never carried over, so an applied draft is never shown as validated.
- 409 `stale_draft`, `draft_closed`, `stale_case` (the Case changed since the draft was bound; nothing is written), `nothing_to_apply` (no accepted or corrected field; every accepted or corrected value, normalized as validation normalizes it, already equals the native value, checked on the bound Case revision before the native command, so a Stage report keeps its certification body approval (a Case changed since the draft still answers `stale_case`); or the native command refused the merged values with `CERTIFICATION_CORRECTION_UNCHANGED` because they already match the native record; nothing is written), `first_record_needed` (the draft's family has no native record yet: its first record needs human-only fields that apply never writes, so it is made in the native form; refused before the native command, nothing is written), `native_refused` with `{code: 'native_refused', failures: [{code: string | null, message: string | null}]}` carrying the native command's own code and message when it refuses the merged values (for example a required human-only field still empty), or `{code: 'native_forbidden'}` when the actor's role cannot record the native form. 400 `invalid_apply` for a malformed body.
- On success the draft becomes `applied` with `applied_case_revision`, and a `draft.applied` event is appended.
- A replayed key returns the stored receipt only while the actor still holds the draft family's native authority and reads its Case, rechecked under share locks; otherwise the 404 a fresh apply gets. The draft's state and revision are not rechecked, so an authorized retry replays.
- One transaction on one connection: the native command runs through its `*WithinTransaction` entry (`recordApplicationWithinTransaction`, `planStageWithinTransaction`, `reportStageWithinTransaction`, `recordCertificateDataWithinTransaction`), the same validation, authority recheck under share locks, Case revision check, Activity event and receipt as the native route, inside the apply's transaction (`CertificationCaseTransactions.command` with `transaction: 'caller'`, which refuses to run outside an open transaction). A failure after the native write rolls the native record, its event and its receipt back with the draft; an apply takes a single pooled connection.
- Evidence recheck: after the native command (which holds the Case for update, so a provenance declaration either precedes the check or waits for the apply), every accepted field's stored citations are read against the pieces the actor can see (`AuditPieceProvenance.visibleWithinTransaction`). A cited piece no longer visible gives `citation_not_found`; a piece now declared generated gives `generated_source`. Any failure answers 409 `{code: 'evidence_changed', message, failures: [{fieldKey, code}]}` and rolls the native write back with the rest; the draft's stored outcomes are unchanged. Corrected fields and technical copies are not refused.

### `GET /improvement/observations`

Live authority: an active Company and `certification.read`, plus the native authority of the family (that family only). A member without any family authority is refused with 403.

```ts
type ObservationGroups = { groups: ObservationGroup[] }; // most recurring first
type ObservationGroup = {
  family: FormFamily;
  fieldKey: string;
  reasonCode: ReasonCode;
  caseCount: number; // distinct Cases
  reviewCount: number;
  recurring: boolean; // caseCount >= 2 or markedRecurring
  markedRecurring: boolean; // a reviewer chose scope 'recurring'
  sourceRule: 'derived' | 'not_derived' | null; // recurring: whether PRISMA derived a cited piece category; null otherwise
  lastRecordedAt: string;
  observations: Observation[]; // newest first, at most 20
};
type Observation = {
  reviewId: string;
  draftId: string;
  caseId: string;
  decision: 'reject' | 'correct';
  scope: ReviewScope;
  replacementValue: string | null;
  note: string | null;
  modelVersion: string;
  declaredClient: string | null;
  declaredModel: string | null;
  ruleSetFingerprint: string;
  recordedAt: string;
  actor: Person;
};
```

### `GET /improvement/rules`

Same authority as observations. The questions PRISMA asks about its suggestions, then every version of every lineage of the active Company, lineages by latest activity, newest version first.

```ts
type ImprovementRules = { questions: RuleQuestion[]; rules: RuleView[] };
// One question per family and field with suggested rules, split to at most 20 rules
// so one answer decides it; postponed questions last.
// Clarity renders the sentence from these facts in the member's language; no text is stored.
type RuleQuestion = {
  family: FormFamily;
  fieldKey: string;
  ruleIds: string[]; // the suggested rules a confirmation activates
  corrections: number;
  orderReferences: string[];
  reasonCodes: ReasonCode[];
  sourceCategory: PieceCategory | null; // the one category PRISMA derived, if any
  postponedAt: string | null;
};
type RuleView = {
  ruleId: string;
  lineageId: string;
  version: number;
  kind: RuleKind;
  family: FormFamily;
  fieldKey: string;
  parameters: RuleParameters;
  instruction: string | null; // agent_guidance only, 1..600 characters
  severity: 'block' | 'flag' | null; // automatic_check only
  status: RuleStatus;
  sourceReviewIds: string[];
  proposed: { by: Person; at: string }; // the member whose correction, or proposal, it came from
  origin: {
    reviewId: string;
    caseId: string;
    orderReference: string;
    reasonCode: ReasonCode;
    recordedAt: string;
  }[]; // newest first
  history: {
    decision: RuleDecision;
    channel: RuleDecisionChannel;
    by: Person;
    at: string;
  }[]; // the most recent 100 at most, oldest first
  historyTotal: number;
  historyTruncated: boolean; // every answer recorded, and whether older ones were left out
};
type PieceCategory = string; // /^(case|document):[a-z0-9_-]{1,60}$/
// The one decoder is `parseRuleParameters` in `rule-parameters.ts`; exact keys only.
type RuleParameters =
  | { check: 'cite_piece_category'; categories: PieceCategory[] } // automatic_check, 1..20 distinct
  | { check: 'leave_empty_on_conflict' } // automatic_check
  | { check: 'match_native_field'; family: FormFamily; fieldKey: string } // automatic_check
  | { preferPieceCategories: PieceCategory[] } // agent_guidance, 0..20 distinct
  | { caseId: string; expectedValue: string } // regression_case: the corrected value of one Case field
  | { caseId: string; expectedState: 'to_complete' }; // regression_case: the field must stay empty
```

### `POST /improvement/rules`

```ts
type ProposeRule = {
  kind: RuleKind;
  family: FormFamily;
  fieldKey: string; // a cited field of the family's current model
  parameters: RuleParameters; // the variant of its kind, no other key
  instruction?: string; // agent_guidance: required, 1..600; otherwise absent
  severity?: 'block' | 'flag'; // automatic_check: required; otherwise absent
  sourceReviewIds: string[]; // 1..50 distinct reject or correct reviews of this family and field in the Company
  lineageId?: string; // a new version of an existing lineage of the same kind, family and field
};
type ProposedRule = {
  ruleId: string;
  lineageId: string;
  version: number;
  status: 'suggested';
};
```

Authority: the native authority of the family. The rule is created as a suggestion; nothing applies until it is confirmed. 400 `invalid_rule` (shape, parameters, instruction or severity), `invalid_sources` (a source review that is not a reject or correct of this family and field in the Company; for a `regression_case`, no source of the named Case supporting it: a correction with the same normalized value, or a rejection for `expectedState: 'to_complete'`). 404 unknown lineage. New versions of one lineage are numbered one after another under a lineage lock. Appends `rule.proposed`.

Suggestions PRISMA derives itself are written in the transaction of the review decision (`POST /drafts/:draftId/reviews`), never by an agent route, and a replayed review derives nothing again: see PRD §10.

### `POST /improvement/rules/decisions`

```ts
type RuleDecision = 'confirm' | 'postpone' | 'dismiss' | 'disable' | 'enable';
type DecideRules = { decision: RuleDecision; ruleIds: string[] }; // 1..20 distinct, typically a question's ruleIds
// Where the member answered: in Clarity, or in the agent conversation, asked by the
// MCP client (elicited) or passed on by the agent (relayed). Always the member's decision.
type RuleDecisionChannel = 'human_channel' | 'agent_elicited' | 'agent_relayed';
type RuleDecisionReceipt = {
  decision: RuleDecision;
  channel: RuleDecisionChannel;
  rules: { ruleId: string; status: RuleStatus }[];
};
```

Transitions: `confirm` suggested → active, `postpone` keeps it suggested and moves its question last, `dismiss` suggested → dismissed, `disable` active → disabled, `enable` disabled → active. Authority: the native authority of each named rule's family on the active Company; the member whose correction a suggestion came from may confirm it. Each answer appends one decision row per rule with channel `human_channel`, the actor and the time. 400 `invalid_decision`. 403 without any family authority. 404 a rule of another Company or family, or missing. 409 `rule_state_changed` when a named rule is not in the status the decision starts from, `newer_version_active` when an older version would become active while a newer version of its lineage is active; activating a version disables an older active one and records that as its `disable`. Decisions on one lineage are serialized by a lineage lock. Appends `rule.decided`.

On the agent channel, `POST /rule-questions/answers` records the member's own answer to one question (`confirm`, `not_now` as `postpone`, `never` as `dismiss`) with the same authority, rechecks, replay and event, channel `agent_elicited` or `agent_relayed`. The rules must be exactly the `ruleIds` of one pending question as `GET /rule-questions` lists it, else 409 `question_changed`; a rule that is not a suggestion of the member's families answers the same 404. No agent-channel route creates, changes or disables a rule.

The rule set of a family (enforcement, guidance and fingerprint) is every active rule of the Company for that family, without a count limit.

### `GET /cases/:caseId/pieces`

Live authority: `certification.read` on the Case and Dossier Analysis read on its Project. The Case's dossier pieces (direct Project documents and the Case's own attachments) as the agent channel lists them, with the attributed declaration history newest first.

```ts
type CasePieces = {
  caseId: string;
  originalsEstablished: boolean; // true only when there is a citable (readable or partial) piece and every one is declared_original
  canDeclare: boolean; // the actor holds the Dossier Analysis write authority
  pieces: (PieceStanding & {
    pieceId: string;
    documentTitle: string;
    category: string;
    versionNumber: number;
    kind: 'pdf' | 'docx' | null;
    state:
      | 'pending'
      | 'readable'
      | 'partial'
      | 'unreadable'
      | 'failed'
      | 'not_evaluated'; // the reading state the agent channel lists
    unitsTotal: number; // 0 before a reading
    unitsReadable: number; // never above unitsTotal; an unread unit never proves that a fact is absent
    declarations: {
      declarationId: string;
      kind:
        'declared_original' | 'declared_technical_copy' | 'declared_generated';
      originalSha256: string | null;
      note: string | null;
      actor: Person;
      recordedAt: string;
    }[]; // newest first, at most 20; the first one is the piece's provenance
  })[];
};
```

### `POST /cases/:caseId/pieces/:pieceId/provenance`

```ts
type ProvenanceCommand = {
  kind: 'declared_original' | 'declared_technical_copy' | 'declared_generated';
  originalSha256?: string; // technical copy only, hex64, stored lowercase
  note?: string; // 1..500 trimmed; required for a technical copy
};
type ProvenanceReceipt = {
  pieceId: string;
  provenance: ProvenanceCommand['kind'];
};
```

Authority: Case `certification.read` plus the Dossier Analysis write authority of the Project. Appends one `audit_piece_provenance_declarations` row; the replay key is that table's own (workspace, actor, key). 400 `invalid_provenance`, `piece_not_declarable` (no preserved source to name); 404 a hidden, missing or unselected piece; 409 `idempotency_conflict`.

## Addendum 2026-12-05: original, copy, origin, approval, validation (PRD §6.1)

This addendum extends the shapes above; where it conflicts, it wins.

- New table `audit_piece_provenance_declarations` (append-only, owned by the API core schema): id, workspace_id, company_id, project_id, case_id, document_id, version_id, representation_id null, docx_source_id null, sha256, kind (`declared_original|declared_technical_copy|declared_generated`), original_sha256 null (hex64, only for technical copies), note null (≤500), actor_membership_id, idempotency_key, fingerprint, recorded_at. Unique (workspace_id, actor_membership_id, idempotency_key). The latest declaration for the exact piece identity applies.
- Every piece object (agent `GET /selections/:id/pieces`, findings candidates, human draft citations) adds `provenance` (`as_uploaded|declared_original|declared_technical_copy|declared_generated`), `origin` (`received|generated`), `approval` (`official|draft|superseded`, from the native version status) and `sha256`.
- `GET /selections/:id/pieces` adds `originalsEstablished` (true only when every readable piece is `declared_original`) and `provenanceCounts`.
- Draft validation adds `generated_source` (rejected) and `technical_copy_evidence` (flagged).
- `GET /selections/:id/form-models/:family` and the human drafts read add `nativeStep: {state:'not_recorded'|'recorded'|'validated', validationAct: 'application_review_accepted'|'stage_report_certification_body_approval'|'certificate_draft_approved'|'no_validation_act'}`. Apply never produces `validated`.
- Human route `POST /api/audit-assistance/cases/:caseId/pieces/:pieceId/provenance` with `{kind, originalSha256?, note?}` (Idempotency-Key; authority: Case `certification.read` plus the Dossier Analysis write authority), returning `{pieceId, provenance}`. No agent-channel route declares provenance.
