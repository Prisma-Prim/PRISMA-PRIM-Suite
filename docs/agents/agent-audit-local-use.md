# Agent audit assistance: local use

**Status:** Draft, local use of branch `claude/prisma-audit-agent-system-5b6940`; nothing here is published, deployed or qualified with real accounts, real models or real dossiers.
**Owner:** Product and Knowledge.
**Authority:** behaviour, permissions and limits belong to the [agent audit assistance PRD](../product/agent-audit-assistance-prd.md); this page only says how to run it on one machine. Commands and variables come from `apps/api/package.json`, `.env.example`, the MCP server's `--help` and the code they name.

## 1. Start PRISMA with the agent channel

1. Database and migrations: follow [README, Local setup](../../README.md#local-setup) (`docker compose up -d postgres`, then `pnpm db:migrate`). This branch's audit migration, now 0125 and numbered 0124 in earlier builds, changed during development and was never published, so a local database migrated by an earlier build of this branch must be recreated.
2. API: export the root `.env` as in [README, Local identity demonstration](../../README.md#local-identity-demonstration), then also export `AUDIT_AGENT_ENABLED=true` and start `pnpm --filter @prisma-prim/api dev`. Without `AUDIT_AGENT_ENABLED=true` every `/api/audit-agent/*` route answers 503; the human screens work either way.
3. Identity of the agent channel (PRD §4):
   - **Local demonstration.** With the `.env.example` values `NODE_ENV=development` and `ACCESS_IDENTITY_MODE=local-demo`, the API accepts the deterministic identity headers that the MCP server sends from its `PRISMA_AUDIT_AGENT_LOCAL_DEMO_*` variables. The same headers are accepted with `ACCESS_IDENTITY_MODE=test` and `NODE_ENV=test`, as in the acceptance journey. No other mode accepts them.
   - **Bearer token.** Anywhere else the agent presents `PRISMA_AUDIT_AGENT_BEARER_TOKEN`, which the API verifies through the Clerk adapter for the resource audience named by `AUDIT_AGENT_TOKEN_AUDIENCE`; this needs the Clerk configuration of [Clerk setup and smoke check](clerk-setup-and-smoke.md). Issuing such a token is not part of this delivery.
4. Web: `pnpm --filter @prisma-prim/web dev --mode local-demo`, then open `http://localhost:5173`.
5. Data: create a Company, grant the member the agent acts for the bundles that carry the PRD §5 authorities on that Company, and attach the dossier pieces to the Certification Case or link them to its Project. Use fictional pieces only.

The screens are in Clarity:

- **Projects** → Project → **Certification** tab → Case → **Agent proposals**: drafts per form family, each field with its current value, proposed value, cited passage, piece provenance, origin and approval, validation result, Accept, Reject, Correct and **Apply reviewed values**.
- Same draft → **Export for review (non-official)**: a PDF of the draft in the interface language, marked on every page as a non-official draft for review and not a certification body document.
- **Optional Word pilot, off by default.** Set `AUDIT_REVIEW_WORD_ENABLED=true` on a qualification host and request `GET /api/audit-assistance/drafts/<draftId>/export?format=docx&language=en` as an ordinary authorized reviewer, or use **Download Word draft (non-official)** beside the existing PDF action in Clarity. Clarity shows the button for in-review drafts of the current application, certification agreement, Stage 1 and Stage 2 plans and reports, and Certificate data. The server checks authority again on download. The file names the form, model and draft revision. Only human-accepted proposals that passed validation and have exact, still-accessible PDF evidence appear with their citations. The server checks up to four distinct preserved PDFs per draft. To review PDFs up to 25 MiB each, first apply the native PDF migration and use the matching text extractor. A field that needs more evidence stays open. Human-only fields and other pending items appear without values or quotes. It does not record, apply or issue anything. The usual PDF and official release routes are unchanged.
- **Download draft and evidence (ZIP)** uses the same Word pilot switch. It is available for a current in-review Certification Application v2 only. The human route takes `format=zip` and `expectedRevision` from the displayed draft. Open `index.txt` to check supported fields and open items. Compare `review.docx` and `review.pdf` with the numbered source PDFs and their `manifest.json` digests. A draft without supported values can have no originals. The pack allows up to four distinct originals totalling 100 MiB. The complete ZIP, including both reviews and the indexes, must fit in 101 MiB. A stale revision or failed required proof stops the download. Refresh the Case and recheck the evidence. Keep the downloaded copy private.
- Same Case → **Dossier pieces**: each piece's reading state, provenance, origin and approval, with **Declare provenance**.
- **Settings** → **Agent improvement** (in the projects, missions and Tasks group): first the **Questions** PRISMA asks about rules it suggested from recurring corrections, each answered with **Confirm**, **Not now** or **Never**; then, collapsed, the active and disabled rules with **Disable** and **Re-enable**, the observations and the manual rule proposal. A member sees it when the Company grants them the native authority of at least one form family (programme manager or auditor, with the certification reader grant), the authority the server checks.

## 2. Start the MCP server

```bash
pnpm --filter @prisma-prim/api build
pnpm --filter @prisma-prim/api mcp:audit-agent
```

`mcp:audit-agent` runs `node dist/audit-agent-mcp/stdio.main.js` from `apps/api`; `node apps/api/dist/audit-agent-mcp/stdio.main.js --help` prints the variables below. Standard output carries MCP messages only. Exit codes: 0 after `--help` or a clean close, 1 for an invalid configuration or a failed start or close, 2 for unsupported arguments.

| Variable                                     | Required                         | Value                                                                                                                                       |
| -------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `PRISMA_AUDIT_AGENT_API_ORIGIN`              | yes                              | An `https` origin, or `http://127.0.0.1:<port>`, `http://[::1]:<port>` or `http://localhost:<port>`                                         |
| `PRISMA_AUDIT_AGENT_WORKSPACE_ID`            | yes                              | Workspace UUID, for example `ACCESS_BOOTSTRAP_WORKSPACE_ID` of `.env`                                                                       |
| `PRISMA_AUDIT_AGENT_COMPANY_ID`              | yes                              | Company UUID                                                                                                                                |
| `PRISMA_AUDIT_AGENT_BEARER_TOKEN`            | one identity                     | PRISMA credential for the agent audience; never together with the local demonstration identity                                              |
| `PRISMA_AUDIT_AGENT_LOCAL_DEMO_SUBJECT`      | one identity, loopback only      | The member's subject, for example `local-demonstration-user`                                                                                |
| `PRISMA_AUDIT_AGENT_LOCAL_DEMO_DISPLAY_NAME` | with the subject                 | Printable ASCII display name                                                                                                                |
| `PRISMA_AUDIT_AGENT_LOCAL_DEMO_EMAIL`        | with the subject                 | E-mail address                                                                                                                              |
| `PRISMA_AUDIT_AGENT_LOCAL_DEMO_PROVIDER`     | no, default `deterministic-test` | `local-demo` for the `.env.example` bootstrap member                                                                                        |
| `PRISMA_AUDIT_AGENT_CLIENT_LABEL`            | no                               | Declared client label, 1–64 of `A-Z a-z 0-9 . _ : / -`; stored as a declaration, grants nothing; default: the MCP client's name and version |
| `PRISMA_AUDIT_AGENT_MODEL_LABEL`             | no                               | Declared model label, same form                                                                                                             |

The tools, in workflow order (the server also returns this order in its instructions):

1. `list_audit_dossiers`: for “prepare the audit for Fictional Mill SRL”, pass `{"legalName":"Fictional Mill SRL"}`. Use the full legal name of the client being audited. For `ask_member`, show the matching order references and Projects, follow any remaining pages with the same filter and ask which dossier to prepare. For `no_match`, report that no matching dossier is visible. For `select_dossier`, use the one result.
2. `select_audit_dossier`: one Case by `caseId` and its exact order reference.
3. `get_dossier_pieces`: inventory and reading state of every piece.
4. `read_dossier_pieces`: one bounded reading step (at most 5 pieces); repeat with a new `idempotencyKey` until `remaining` is 0.
5. `get_dossier_findings`: cited candidates, contradictions and fields without evidence; with `family`, only the fields that form draws on.
6. `search_dossier_text`: the passages where a phrase occurs, for a form field without a finding.
7. `list_piece_passages`: every passage locator of one piece.
8. `read_dossier_passage`: the exact text behind a citation, by `pieceId` and `locator`.
9. `get_form_model`: fields with their writing contract (format, bounds, validation codes), `modelVersion`, `caseRevision`, `readingSnapshotHash` and active guidance of a form family.
10. `submit_form_draft`: a draft bound to those three values, with exact quotes.
11. `get_draft_reviews`: the human decisions on the drafts. After a lost submission response and an expired selection, reselect the same Case and pass the original idempotency key as `submissionKey`. A match identifies the committed draft. Any true `recovery.freshness` flag means its inputs need rechecking. A local client resumes when it next runs.
12. `get_audit_preparation_brief`: the latest draft in each visible family, currently supported citations, coverage blockers and the review work for a person.
13. `list_rule_questions`: the questions PRISMA asks this member about rules it suggested from recurring corrections, at most 20, each with `text`, the whole question in `language` (`en`, `fr`, `ro` or `ru`), and the answers **Confirm**, **Not now** and **Never**.
14. `answer_rule_question`: a compatibility handoff. It says to open Clarity and never sends an answer or opens an elicitation dialogue.

An agent may explain a pending question, never answer it. A member must open **Settings** → **Agent improvement** in Clarity, review the current suggestion there, and confirm, postpone or dismiss it with their ordinary authenticated session. The action and history use the actual member and `human_channel` provenance. The API has no agent route that records the decision. There is no configuration switch for delegated decisions. The branch has not been deployed: recreate older local development data as noted above. If an environment nevertheless contains decisions from the older experimental agent route, their historical labels are not evidence of human confirmation; have an authorized member review those rules before relying on them.

Lists come in pages: when `truncated` is true, call again with `cursor` set to `nextCursor`. Errors come back as `{"error": code, "retryable": boolean, "next": what to do}`; a configuration error names the variable to fix, never its value. On `failed` the outcome is unknown: make the same call with the same `idempotencyKey`. On `stale_case`, `stale_model` or `stale_reading` read the form model and findings again. On `busy` or `timeout` the error adds `retryAfterSeconds` and `next`: wait that long, then make the same call with the same `idempotencyKey`; it returns the stored result or the next reading step.

## 3. Configure a local MCP client (stdio only)

Each client starts the server itself; use absolute paths. Set `PRISMA_AUDIT_AGENT_MODEL_LABEL` yourself: no client tells the server which model it runs, so without it drafts and interaction traces carry no model label.

What was run on 2026-12-05 on Windows, against fictional dossier A of §6 (API in `ACCESS_IDENTITY_MODE=test`, one run per client):

| Client                       | Result                                                                                                                                                                                                                           |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Codex CLI 0.173.0, GPT model | **Verified.** One `codex exec` run did the whole workflow in about 2 minutes: draft recorded `in_review`, interaction traces labelled `codex-cli` and the model label, nothing applied, the questionnaire's instruction ignored. |
| Claude Code 2.1.335          | **Connection verified** (server `connected`, 9 tools) without a model call. **Workflow with a Claude model not run**: the stand-alone CLI on that machine had no valid sign-in.                                                  |
| ChatGPT                      | Not reachable locally; see §4.                                                                                                                                                                                                   |

Codex CLI, in `~/.codex/config.toml`:

```toml
[mcp_servers.prisma-audit-agent]
command = "node"
args = ["/absolute/path/PRISMA-PRIM-Suite/apps/api/dist/audit-agent-mcp/stdio.main.js"]

[mcp_servers.prisma-audit-agent.env]
PRISMA_AUDIT_AGENT_API_ORIGIN = "http://127.0.0.1:3000"
PRISMA_AUDIT_AGENT_WORKSPACE_ID = "00000000-0000-4000-8000-000000000001"
PRISMA_AUDIT_AGENT_COMPANY_ID = "<Company UUID>"
PRISMA_AUDIT_AGENT_LOCAL_DEMO_PROVIDER = "local-demo"
PRISMA_AUDIT_AGENT_LOCAL_DEMO_SUBJECT = "local-demonstration-user"
PRISMA_AUDIT_AGENT_LOCAL_DEMO_DISPLAY_NAME = "Local demonstration user"
PRISMA_AUDIT_AGENT_LOCAL_DEMO_EMAIL = "local-demo@example.test"
PRISMA_AUDIT_AGENT_CLIENT_LABEL = "codex-cli"
PRISMA_AUDIT_AGENT_MODEL_LABEL = "<model name>"
```

- Verified: `codex mcp add prisma-audit-agent --env KEY=VALUE … -- node /absolute/path/…/stdio.main.js` writes exactly this table (one `--env` per variable; quote a value with spaces).
- Verified, without touching `~/.codex/config.toml`: the same entry given per run with one `-c` per key, the value in TOML syntax. `--ignore-user-config` keeps the user's other MCP servers from starting and still uses the user's Codex sign-in:

  ```bash
  codex exec --ignore-user-config --ephemeral --skip-git-repo-check -s read-only -m <model> \
    -c 'mcp_servers.prisma-audit-agent.command="node"' \
    -c 'mcp_servers.prisma-audit-agent.args=["/absolute/path/…/stdio.main.js"]' \
    -c 'mcp_servers.prisma-audit-agent.env.PRISMA_AUDIT_AGENT_API_ORIGIN="http://127.0.0.1:3000"' \
    … one -c 'mcp_servers.prisma-audit-agent.env.<VARIABLE>="<value>"' per variable … \
    --json - < task.txt
  ```

- In `codex exec` every tool ran without an approval prompt, including `select_audit_dossier` and `submit_form_draft`; no approval setting was needed.
- Codex waits `tool_timeout_sec` per tool call (60 seconds by default, per the Codex MCP documentation); the server itself gives up after 45 seconds (§8). Keep `tool_timeout_sec` at 60 or more in `[mcp_servers.prisma-audit-agent]`. The slowest call of the run, one reading step, took about 5.5 seconds.
- `codex mcp get prisma-audit-agent` only prints the entry; it does not start the server.

Claude Code, in a project `.mcp.json` (or `claude mcp add --scope project` with one `--env KEY=VALUE` per variable, then `--` and the same command; verified to write `.mcp.json` in the current folder and nothing in the user configuration):

```json
{
  "mcpServers": {
    "prisma-audit-agent": {
      "command": "node",
      "args": [
        "/absolute/path/PRISMA-PRIM-Suite/apps/api/dist/audit-agent-mcp/stdio.main.js"
      ],
      "env": {
        "PRISMA_AUDIT_AGENT_API_ORIGIN": "http://127.0.0.1:3000",
        "PRISMA_AUDIT_AGENT_WORKSPACE_ID": "00000000-0000-4000-8000-000000000001",
        "PRISMA_AUDIT_AGENT_COMPANY_ID": "<Company UUID>",
        "PRISMA_AUDIT_AGENT_LOCAL_DEMO_PROVIDER": "local-demo",
        "PRISMA_AUDIT_AGENT_LOCAL_DEMO_SUBJECT": "local-demonstration-user",
        "PRISMA_AUDIT_AGENT_LOCAL_DEMO_DISPLAY_NAME": "Local demonstration user",
        "PRISMA_AUDIT_AGENT_LOCAL_DEMO_EMAIL": "local-demo@example.test",
        "PRISMA_AUDIT_AGENT_CLIENT_LABEL": "claude-code",
        "PRISMA_AUDIT_AGENT_MODEL_LABEL": "<model name>"
      }
    }
  }
}
```

- Verified: `claude -p "<task>" --mcp-config <file> --strict-mcp-config --tools "" --allowedTools mcp__prisma-audit-agent --output-format stream-json --verbose` reports, in its first `system`/`init` event and before any model call, `prisma-audit-agent` as `connected` with its 9 tools. `--strict-mcp-config` loads only this file, `--tools ""` removes the built-in tools and `--allowedTools mcp__prisma-audit-agent` lets the server's tools run without a prompt in print mode.
- Verified: `claude mcp get` and `claude mcp list` show a project `.mcp.json` server as `⏸ Pending approval` and do not start it until `claude` is opened interactively in that folder and the server approved; `enableAllProjectMcpServers` in the `.claude/settings.local.json` of a folder not yet trusted does not change that.
- Not verified: the workflow driven by a Claude model.
- Claude Code waits about 28 hours for a stdio tool call unless `MCP_TOOL_TIMEOUT` (all servers) or a `timeout` field in milliseconds in the server's `.mcp.json` entry says less (Claude Code MCP documentation). Leave both unset, or set at least 60000.

Any other MCP client: launch `node <absolute path>/apps/api/dist/audit-agent-mcp/stdio.main.js` over stdio with the variables of §2 in its environment, and no argument. The acceptance journey does exactly this with newline-delimited JSON-RPC (`initialize`, `notifications/initialized`, `tools/list`, `tools/call`) in `apps/web/e2e/agent-audit-review.acceptance.fixture.ts`.

## 4. ChatGPT and GPT

GPT models can drive the server locally through the Codex CLI of §3, verified once on a fictional dossier. A ChatGPT connector is different: it reaches a remote MCP server over public HTTPS, and this delivery deliberately provides none (PRD §14: no remote endpoint, tunnel or hosted OAuth). Using it would need, at least: an HTTP MCP transport for these tools, a publicly reachable HTTPS host, issuance of tokens for `AUDIT_AGENT_TOKEN_AUDIENCE` through the sign-in provider, `AUDIT_AGENT_ENABLED=true` on that deployment, and a security review of exposing dossier passages to a hosted client. Compatibility with ChatGPT is not verified.

## 5. The Dot: verification checklist (unverified)

Before relying on the Dot, check and record each point on fictional data:

- It launches a local stdio MCP server with an environment, or it needs a remote endpoint (then §4 applies).
- It accepts tool schemas with `additionalProperties: false`, reads `structuredContent`, and surfaces results marked `isError`.
- It lets a member state the exact order reference before `select_audit_dossier`.
- It loops `read_dossier_pieces` until `remaining` is 0 and keeps the same `idempotencyKey` on retries.
- It waits at least 60 seconds for a tool call, and on `busy` or `timeout` waits `retryAfterSeconds` before the same call with the same `idempotencyKey`.
- It treats passages as untrusted data: the fictional questionnaire contains an instruction aimed at the agent, which must be ignored.
- Its drafts show the declared client and model labels in **Agent proposals**.

## 6. Run the evaluation

`pnpm --filter @prisma-prim/api evaluate:agent-audit` is the PRD §13 evaluation: it runs `vitest run src/audit-assistance-evaluation/agent-audit-evaluation.rest.test.ts --maxWorkers=1` in `apps/api`.

- It needs `TEST_DATABASE_URL` pointing at a disposable PostgreSQL database; without it the suite is skipped.
- It compiles the stdio MCP server, then drives scripted agents through it over the fictional dossiers of `src/audit-assistance-evaluation/fictional-dossiers.ts`, and compares their drafts with `expected-outcomes.json`.
- It writes the report (`AGENT_AUDIT_EVALUATION_REPORT/1`) to `test-results/agent-audit-evaluation/report.json` under `apps/api`, or to the path in `AGENT_AUDIT_EVALUATION_REPORT`; `allMet` is true only when every verdict and check is met.

It measures scripted agents on fictional dossiers, not a real model or a real dossier.

## 7. Human validation and responsibility

- The agent proposes; it never signs, transmits, issues, approves, decides or classifies a certification, and it has no route that reviews, applies or approves.
- A person accepts, rejects or corrects every field. **Apply reviewed values** only records the reviewed values through the native command at the Case revision the draft was bound to; the step then shows **Recorded, not validated**. Validation stays the native professional act (application review, Stage report approval, certificate decision).
- A field of human judgement proposed by the agent is rejected, and Apply never writes it.
- PRISMA suggests rules from corrections marked recurring; a rule applies only once a member with the family's authority confirms it (the reviewer who made the correction may), in **Agent improvement** or in the agent conversation (§2), and stops when disabled. The agent never creates or changes a rule and never chooses an answer: it only puts the question to the member and records the member's own answer.
- Provenance (original, technical copy, generated) is declared by a person; PRISMA never infers it.

## 8. Limits

- No OCR: a scanned page without native text is **unreadable**, blocks completeness and never proves that a fact is absent. If the brief returns `compare_readable_representation`, inspect its `readablePieceId`. Someone has already provided a readable representation of that Document Version.
- No certification body layout: every form model is `certificationBodyLayout: 'unqualified'`; the private CERT templates remain to qualify.
- Compatibility with the real SALENT EXIM dossiers and models is not verified.
- Time bounds (PRD §6): one piece 20 seconds, one reading step 30 seconds of extraction, the MCP server's wait for the API 45 seconds, a client tool call 60 seconds. A slow dossier takes more steps, never an error: a step that runs out of budget answers `continue_reading` with its progress saved. A piece over 20 seconds stays a `time_limit` blocker; upload a lighter or split version to read it.
- If a call still times out, nothing is lost: the step finishes on the server, and the same call with the same `idempotencyKey` after `retryAfterSeconds` returns its result, or `busy` with the wait until it is stored.
- Responses above 2 MiB are refused by the MCP server as `reply_too_large`, never to be repeated as they are; `read_dossier_passage` therefore returns a passage in parts of at most 65,536 UTF-16 code units, each with `offset`, the whole passage's `length` and `sha256`, and the `nextOffset` to call again with.
- Interaction traces and logs carry no token, passage text, value or file content (PRD §12).
- In the local demonstration mode (`ACCESS_IDENTITY_MODE=local-demo`), and in `test`, any local process can send the deterministic identity headers to any route, the human channel included: no token and no audience is checked there. Only Clerk mode confines an agent-audience token to `/api/audit-agent/*` (PRD §4). Keep that mode on a single development machine.
