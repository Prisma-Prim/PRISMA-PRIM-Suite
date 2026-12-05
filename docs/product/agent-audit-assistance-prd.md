# Agent audit assistance

## 1. Authority and status

**Status:** Local implementation contract, branch `claude/prisma-audit-agent-system-5b6940`, written 2026-12-05 from the owner's request to build the complete agent-assisted audit system. It is not merged, published or deployed. **Owner:** Product and Knowledge; Certification, Dossier Analysis, Document and Access keep their authorities. **Consumers:** the `audit-assistance` API module, the `audit-agent-mcp` stdio server, the Clarity review screens and their reviewers.

This contract composes [Dossier Analysis](dossier-analysis-prd.md), the [Certification Case](release-4-certification-case-prd.md) and [AI and Knowledge Governance](ai-knowledge-governance-prd.md) §§5–8 and §19. It does not change the Knowledge MCP server or its three tools. [ADR 0007](../adr/0007-agent-tool-and-mcp-boundary-proposal.md) supplies the adapter boundary: the agent requests, NestJS decides.

## 2. Outcome

A member uses any MCP-capable agent client (GPT through Codex, Claude, a standard MCP client, later the Dot) on a local machine. The agent explicitly selects one Certification Case, inventories and reads its authorized pieces in bounded resumable steps, sees what is readable, partial, unreadable, failed or not evaluated, consults cited candidate values and contradictions, and submits draft proposals for native certification forms. PRISMA chooses the form model version, validates every field and citation, and records the draft. A human reviews each proposal in Clarity against the current native value and its evidence, accepts, rejects or corrects it, and applies accepted values through the ordinary native command with an expected revision. Corrections become observations; a confirmed recurring error can become an approved, revocable, Company-scoped improvement rule that PRISMA enforces or hands to the agent when it prepares that form. A fictional before/after evaluation measures the effect on separate dossiers.

No agent signs, transmits, issues, approves, decides or classifies. No rule changes without a human command. Nothing trains on Client documents.

## 3. Concepts

| Concept                    | Meaning                                                                                                                                                                                                                       |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Agent Dossier Selection    | An attributed, expiring choice of one Certification Case by one member through the agent channel, confirmed by echoing the Case order reference. Every agent operation names it and is reauthorized live.                   |
| Dossier Piece              | One exact readable representation of a Project or Case document version: a native PDF representation or a selected supplementary DOCX source.                                                                                 |
| Piece Reading              | The deterministic native-text extraction of one piece at one parser version: state, readable and total units, issue codes and bounded passages. Derived and rebuildable; never a fact.                                         |
| Reading Job                | The persistent bounded progress of reading all pieces of one selection's dossier, advanced one leased step at a time.                                                                                                          |
| Form Family / Model Version | A native certification form (application, Stage plan, Stage report, Certificate data) and a PRISMA-defined, versioned field model of it. PRISMA selects the current version; the agent cannot.                              |
| Agent Form Draft           | An immutable agent submission for one family and model version, bound to the Case revision and the reading snapshot, with per-field validation outcomes. Never a native record.                                               |
| Draft Field Review         | A human decision on one draft field: accept, reject or correct, with a reason code and a scope (this dossier only, or recurring).                                                                                              |
| Improvement Observation    | A rejected or corrected field with its reason, scope, family, field, model version, declared agent client/model labels and the rule set version active at submission.                                                        |
| Improvement Rule           | A Company-scoped, versioned, human-approved and revocable rule: an automatic check from a closed catalogue, agent guidance delivered with the form model, or a regression case.                                               |

These working terms do not redefine Analysis, Extracted Field, Finding or Discrepancy.

## 4. Channels and identity

- **Agent channel** `/api/audit-agent/*`: Bearer token for the resource audience `AUDIT_AGENT_TOKEN_AUDIENCE`, verified by the existing Clerk adapter. The deterministic test identity is accepted only in `ACCESS_IDENTITY_MODE=test` with `NODE_ENV=test`, and in `local-demo` with `NODE_ENV=development`, as for every other route. `AUDIT_AGENT_ENABLED` defaults to off (503). Workspace and Company come from `x-workspace-context-id` and `x-company-context-id`; the server resolves the actor. The declared headers `x-agent-client` and `x-agent-model` (1–64 of `[A-Za-z0-9._:/-]`) are stored as declared labels and never grant anything.
- **Human channel** `/api/audit-assistance/*`: ordinary web actor context. Reviews, application of values and rule decisions exist only here. A request that presents an agent-audience token is refused.
- **Agent audience confinement.** An agent-audience token works only on the agent channel. The ordinary web identity, which every other route uses (native records, approvals and decisions included), refuses with 401 any Clerk-verified token whose `aud` names `AUDIT_AGENT_TOKEN_AUDIENCE`, whatever carries it: a `Bearer` or bare `Authorization` header or the session cookie. Conversely the agent channel accepts only tokens whose `aud` names that audience.
- The agent channel has no route that reviews, applies, approves, signs, transmits, issues or decides.

## 5. Permissions

| Operation                                   | Live authority                                                                                                 |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| List and select dossiers, read pieces/results | `certification.read` on the Case plus Dossier Analysis read authority on its Project and native visibility of each returned piece |
| Advance the reading job                     | The above plus Dossier Analysis write authority (`document.content.upload`, `document.version.manage`)          |
| Submit a draft for a family                 | The native authority of that family's command: application, plans and Certificate data `certification.programme.manage`; reports `certification.audit.record` |
| Review and apply a draft                    | Same native authority as the family, through the human channel                                                  |
| Propose an improvement rule                 | Native authority of the family, human channel                                                                   |
| Approve or revoke an improvement rule        | `company.assignment.manage`, human channel; the approver is not the proposer                                   |

Every operation rechecks authority, Company, Project, Case and source in its own transaction. Hidden and missing objects return the same 404.

## 6. Reading pieces

- Pieces are the Dossier Analysis inventory items of the Case Project (direct Project documents and Case attachments) that have a PDF representation, plus selected DOCX sources. A version without a readable representation is a piece in state `not_evaluated` with reason `no_supported_representation`.
- A step reads at most 5 pieces. Each piece is read through `DossierSourceAccess.direct` and `extractDocumentText`; its reading is upserted on the unique key (Company, Project, document version, representation or DOCX source, sha256, parser version), so a repeated or interrupted step never duplicates work or results.
- Time bounds form one chain, named and ordering-tested in `apps/api/src/audit-assistance/reading-time-bounds.ts`: piece time limit 20 s < step extraction budget 30 s; budget + 15 s for the step's transactions ≤ the MCP server's REST deadline 45 s (§11); REST deadline + 15 s ≤ the common client tool-call timeout 60 s; REST deadline < lease 60 s ≤ that client timeout.
- The budget counts extraction from when the step's pieces are loaded. A piece starts only while its whole time limit still fits in the budget, so every step starts its first piece and no piece is cut short by the budget. A step that stops for its budget says so (`timeBudgetReached`); what it read is already saved, and `nextAction` is `continue_reading` while pieces remain, `reading_finished` when none does. Each processed piece carries its state and blocking reason.
- A piece over its time limit is `failed` with reason `time_limit`: a blocker that never proves absence. It is not read again for the same bytes and parser version, so no step retries it in a loop; a new document version (for example a lighter or split PDF) is a new piece that the next step reads. An automatic retry of failed readings is not part of this version.
- A piece never blocks its dossier's other pieces. The extractor drops U+0000 and lone surrogates from passage text, which PostgreSQL `jsonb` refuses, and bounds passages by their stored JSON size (3 MiB, as `octet_length(passages::text)` measures it) as well as by their text (2 MiB); past either bound the piece is `partial` with `text_limit`. A reading the database still refuses for its content is stored as `failed` with reason `text_not_storable`, and the step's other pieces are stored with it.
- A step holds a 60-second lease on the job. A competing step gets 409 `busy` with `retryAfterSeconds`: the wait until the holder's own REST deadline, then until its lease expires (1 to 60 seconds). The opening transaction waits at most 5 seconds for a lock, then answers `busy` with 5 seconds. A retry with the same idempotency key returns the step's stored receipt once it is recorded. An expired lease is taken over; reading is local and deterministic, so retaking it has no external effect, and the late step leaves the new lease in place.
- States: `pending`, `readable`, `partial`, `unreadable`, `failed`, `not_evaluated`. The dossier is `complete` only when every piece is `readable`. Otherwise it is `incomplete` with exact counts per state and the list of blockers. An image-only page is unreadable: OCR is not part of the application. An unreadable or unevaluated piece never establishes absence.
- Results run the Dossier Analysis engine over readable passages: per field, cited candidates, comparisons (`match`, `conflict`, `clarify`) and `absence_established: false` whenever any piece is not `readable`.
- Instructions in pieces are returned as data, labelled untrusted.

### 6.1 Original, copy, origin, approval and validation

The 2026-12-05 private pilot replay accepted technical copies where valid originals were refused, recorded steps that were not validated, and generated only one PDF. The system keeps these distinctions explicit instead of inferring them:

- **Preserved original or technical copy.** PRISMA preserves the uploaded bytes exactly, but cannot know whether they are the original. A piece is `as_uploaded` until a human with the family authority declares it `declared_original`, `declared_technical_copy` (with the original's SHA-256 when known and a reason) or `declared_generated`. Declarations are append-only and attributed; the latest one applies. The dossier reports `originalsEstablished: true` only when every readable piece is `declared_original`. A citation of a technical copy is flagged `technical_copy_evidence`.
- **Received, generated or approved.** Origin comes from the declaration (`received` unless declared generated). Approval comes from the native version status: `official` is an approved designation; `draft` and `superseded` are not. A citation of a document generated by PRISMA is rejected as `generated_source`: PRISMA's own output never proves a fact it was derived from.
- **Recorded or actually validated.** For each family the form model reports the native step as `not_recorded`, `recorded` or `validated`, where `validated` requires the native validation act: an accepted application review for the application, the certification body approval for a Stage report, the certificate draft approval for Certificate data (unless a later client opinion on that draft makes the approval need renewal, as the native release view reads it), and none for Stage plans (`no_validation_act`). Applying a draft can only produce `recorded`.

## 7. Form families and model versions

PRISMA owns the registry in `apps/api/src/audit-assistance/form-models.ts`. Each field has a key, the native target, a type, limits, an evidence policy and an optional engine field for candidates and concordance.

| Family                      | Native target                     | Current model                         | Cited fields (agent may propose)                                                                 | Human-only fields (agent leaves empty)                                           |
| --------------------------- | --------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| `certification-application` | Application facts                 | `prisma-iso22000-2018-application/v2` | legal name, address, requested scope, submission date, headcount, FTE, shifts, HACCP studies, audit languages, other certified systems, outsourced processes, consultant | food chain subcategories, sites |
| `stage-1-plan`, `stage-2-plan` | Stage plan                     | `prisma-iso22000-2018-stage-plan/v1`  | start and end dates, on-site and remote auditor-days, scope                                       | objectives, deviation note, plan attachment, date sent                           |
| `stage-1-report`            | Stage 1 report                    | `prisma-iso22000-2018-stage1-report/v1` | report date                                                                                       | conclusion, conclusion note, attachments, approval                               |
| `stage-2-report`            | Stage 2 report                    | `prisma-iso22000-2018-stage2-report/v1` | report date                                                                                       | summary, attachments, approval                                                   |
| `certificate-data`          | Certificate data agreement (one language) | `prisma-iso22000-2018-certificate-data/v1` | holder name, address, scope, agreement date                                             | agreement attachment                                                              |

`prisma-iso22000-2018-application/v1` is retained as superseded; a draft against it is refused as stale. Certification body layouts are not provided in the repository: every model has `certificationBodyLayout: 'unqualified'`, and no certification body rendering is produced. The draft output is the native command payload preview and a non-official review export (`GET /api/audit-assistance/drafts/:draftId/export`, a PDF marked on every page as a non-official draft for review, not a certification body document).

## 8. Draft validation

Per field the agent sends `{key, status: 'proposed' | 'to_complete', value?, citations?, rationale?}`. PRISMA:

1. refuses the whole draft (409) when the model version is not current, the Case revision differs, the reading snapshot differs, or the family is not draftable at the Case step;
2. refuses the whole draft (400) for unknown keys, duplicates, wrong types or oversize input, and for a citation whose locator or quote is blank (whitespace only, which every passage would "contain"), naming it by path, for example `Blank citation quote at fields[0].citations[1].quote.`, and for a NUL character or an unpaired UTF-16 surrogate in any of its strings, which the database cannot store;
3. per field, records an outcome `accepted`, `flagged` or `rejected` with codes (at most 40 per field: beyond 40, the first 39 are kept, rejections first, and the last is `more_codes:<n>` counting the codes left out; the outcome is decided from every code):
   - `rejected`: `human_judgement_field`, `missing_citation`, `citation_not_found` (piece outside the selection, unreadable, or locator absent), `quote_mismatch` (quote is not an exact substring of the passage), `value_not_in_citation` (normalized value not found in any quote), `invalid_value`, `rule_violation:<ruleId>/v<n>` for a blocking rule;
   - `rejected` also: `generated_source` (a citation of a piece declared generated by PRISMA);
   - `flagged`: `technical_copy_evidence` (a citation of a declared technical copy), `contradiction` (the engine has a conflict or clarify for the field), `cross_form_mismatch` (value differs from a recorded native value, or from the latest draft of another family while it is in review, with the same concordance key; an older draft of that family is superseded, a field a person rejected is skipped and a corrected field compares the person's value), `possible_omission` (`to_complete` while readable candidates exist), `regression` (differs from an approved regression case), `rule_flag:<ruleId>/v<n>`, `value_spelling_differs` (a text value found in its quote only once case and accents are folded, for example `mun. Balti` for `mun. Bălți`: kept for review, never refused; Romanian ş/ș and ţ/ț count as the same letter);
4. stores the draft and its outcomes in one transaction with an attributed interaction trace. A replayed idempotency key returns the stored result; a changed payload under the same key returns 409.

A rejected field never reaches review as a value; it stays visible as an error with its code. `to_complete` fields stay empty.

**Dates in quotes.** A date value is ISO (`2026-03-10`); a quote grounds it in any usual local spelling. Every dossier language (Romanian, Russian, French, and English as written in Moldova) puts the day first, so a dotted, slashed or dashed numeric date is always read day, month, year: `10.03.2026`, `10/03/2026`, `10-03-2026` and `1.3.2026` are 10 or 1 March, never a month-first reading. A month name is read in Romanian (`10 martie 2026`), Russian in the genitive (`10 марта 2026 г.`, `«10» марта 2026 г.`), French (`le 1er mars 2026`, `14 février 2026` with or without accents) and English (`10 March 2026`, `2nd September, 2026`). Only four-digit years are read; an impossible date grounds nothing.

**Numbers in quotes.** A quote grounds a number only as a whole written number. Thousands grouped by a space (also a no-break, narrow no-break or thin space), by dots or by commas form one number: `1 250`, `1.250.000`, `1.250,5` and `1,250.5`. A group alone never grounds (`1 250` grounds neither 1 nor 250), and a dotted date is no number. `1.250` and `1,250` are read both as 1250 and as 1.25, since the dossier languages disagree on them. A minus sign (`-` or `−`) right before a number keeps it negative, so `-38,5` never grounds 38.5; a hyphen after a letter or digit, as in `10-12`, is no sign. A decimal value is sent with a point; a person correcting a decimal may write a decimal comma (`38,5` is recorded as `38.5`).

## 9. Review in Clarity

The Case page lists agent drafts per family. For each field it shows the current native value, the proposed value, the difference, every citation with its exact passage and an Open original action, the validation codes and the rule versions applied. The reviewer accepts, rejects or corrects (reason code `wrong_source`, `unsupported_value`, `wrong_format`, `missed_contradiction`, `omission`, `other`; scope `case_exception` or `recurring`; optional note). Decisions need the expected draft revision. **Apply** merges accepted and corrected values over the current native values and calls the native command with the Case revision the draft was bound to; any intervening change refuses it (409) without writing. Apply is atomic: the draft lock, the native record with its Activity event and receipt, the draft's applied state and the apply receipt commit together in one transaction on one database connection, so a failure at any point writes nothing and a retry starts clean. Inside that transaction, after the native command has locked the Case, Apply checks again the evidence of every accepted value: when a cited piece is no longer visible to the reviewer, or has since been declared generated by PRISMA, Apply refuses (409 `evidence_changed`, naming each field and why) and writes nothing. The outcomes recorded at submission stay as they were. A corrected value is the reviewer's own and is not rechecked; a declared technical copy stays valid evidence, as at submission. When every reviewed value already equals the native record, Apply refuses with 409 `nothing_to_apply` and writes nothing: no new version, no event, and a Stage report keeps its certification body approval. A family without a native record is never applied: its first record needs human-only fields that Apply never writes, so the page offers that family's native form instead, keeping the reviewed values and their evidence in view, and Apply refuses with 409 `first_record_needed` without writing. The manual native form stays available and unchanged.

## 10. Improvement loop

- Every reject or correct decision creates an observation. Recurrence is computed per Company over (family, field, reason): `recurring` when two distinct Cases share it or a reviewer marked it recurring.
- A human proposes a rule from observations. Kinds:
  - `automatic_check` with one of `cite_piece_category` (citations must come from pieces of the allowed document categories), `leave_empty_on_conflict` (a field with an engine conflict must be `to_complete`), `match_native_field` (value must equal another recorded native field), each with severity `block` or `flag`;
  - `agent_guidance`: structured preferences (`preferPieceCategories`) and a human-written instruction of at most 600 characters, returned by the form model for that family and field;
  - `regression_case`: the corrected value of one Case field, checked on later drafts of that Case.
- Approval by another member activates a rule version; revocation deactivates it. Each draft records the active rule set fingerprint. Rules never cross Companies and never change by themselves.

## 11. Agent tools

The `prisma-audit-agent` stdio MCP server (`apps/api/src/audit-agent-mcp`) uses the SDK low-level server, raw JSON schemas with `additionalProperties: false`, runtime validation of inputs and outputs, a 45-second REST deadline (§6 chain), a 2 MiB response limit and a sanitized error. On `busy` and `timeout` the error also carries `retryAfterSeconds` and `next`, the exact call to repeat: the same tool with the same arguments and, for a write, the same `idempotencyKey`, which returns the stored result or the next reading step. Tools: `list_audit_dossiers`, `select_audit_dossier`, `get_dossier_pieces`, `read_dossier_pieces` (the only non-read-only reading tool; idempotent), `get_dossier_findings` (cited candidates, contradictions and fields without evidence), `read_dossier_passage`, `get_form_model`, `submit_form_draft`, `get_draft_reviews`. Configuration: `PRISMA_AUDIT_AGENT_API_ORIGIN` (https or numeric loopback http), `PRISMA_AUDIT_AGENT_WORKSPACE_ID`, `PRISMA_AUDIT_AGENT_COMPANY_ID`, `PRISMA_AUDIT_AGENT_BEARER_TOKEN`, optional `PRISMA_AUDIT_AGENT_CLIENT_LABEL` and `PRISMA_AUDIT_AGENT_MODEL_LABEL`. Business rules live in the API, never in tool descriptions or prompts. Running it on one machine and configuring a local client: [agent audit assistance, local use](../agents/agent-audit-local-use.md).

## 12. Traces and privacy

`audit_agent_interactions` is append-only: operation, capability version `audit-agent/v1`, membership, Company, Case, declared labels, outcome code, target ids and instant. It stores no passage text, value, query, token or file content. Logs carry none either.

## 13. Acceptance

A fictional evaluation (`pnpm --filter @prisma-prim/api evaluate:agent-audit`) and its REST/MCP tests run several distinct fictional dossiers with expected outcomes fixed in a committed file before execution: selection, interrupted and resumed reading, unreadable pieces, cited findings, drafts for several families, human review and application through test actors, a recurring error, an approved rule, and a before/after measurement on separate dossiers with a different agent profile. It covers cross-Company denial, grant revocation, stale model, Case and reading versions, replays, competing steps, and bypass attempts (human-only fields, fabricated citations, foreign pieces, agent access to human routes). The reported numbers are results on prepared fictional examples, not a measurement of real dossiers or real models.

## 14. Limits

No OCR, no certification body layouts, no remote MCP endpoint, tunnel or hosted OAuth for agents, no real account or model qualification, no private dossier. Iurie's GPT/Dot usage and the SALENT EXIM private replay remain separate qualification steps.

The agent audience confinement of §4 rests on Clerk verification. In the documented development mode `ACCESS_IDENTITY_MODE=local-demo` (with `NODE_ENV=development`), and in `test`, the identity comes from the deterministic identity headers, which any local process can send to any route, human channel included; no token and no audience is checked there. That mode is unchanged and stays a single-machine development mode.
