# Independent review of sensitive pull requests

The CI `quality` job reports whether a sensitive PR has independent evidence
on the exact change CI evaluated. This supplements the
[review round](issue-execution.md#review-round), acceptance proof, and
native business approvals. It does not start an agent, publish anything, or
make a product decision.

The check uses GitHub's changed files, including deleted paths and both sides of
renames. Its [path inventory](../../scripts/verify-sensitive-review.mjs) covers
native access, identity, accountability, certification, agent audit, document
and payment boundaries, migrations, and the gate itself. It is not a semantic
risk classifier: flag other one-way changes under **Risks and merge danger**
and follow the normal owner decision process even when this check says
`not-applicable`.

## Record a verdict

An independent reviewer enrolled by the owner selects **Approve** in GitHub's
PR review form on the final revision. Include a line like:

> Independent verification evidence: Replayed the certificate journey at both viewport sizes and checked the approval refusal before checking the export.

Use a concrete check, outcome or link, not an assertion that the builder said
it works. Keep client material out. The script checks the structured record and
authenticated account, not the quality of the actual review. GitHub binds the
review to a commit. An edited PR description, issue comment, old-head approval,
pending review, or unauthenticated agent-session result does not count. A bot
comment may still inform the ordinary review; it is not an approval here.

The PR author and GitHub-linked commit authors and committers cannot count as
independent reviewers. This is a conservative exclusion, not proof who was
behind a shared account or unlinked Git identity. Only enroll separate,
authorized GitHub user accounts and never submit an approval on someone else's
behalf. An eligible account's last decisive same-head review wins over its
earlier reviews; a current changes request from any eligible reviewer blocks
positive proof. The result links to the qualifying GitHub review. New commits
need a new verdict. After adding or withdrawing a review, rerun `quality` on
that head; review activity alone does not start the full CI. An earlier green
status is not a live attestation after a withdrawal; do not merge on it.

## Rollout

Without a setting, the check is **observe**: missing proof is visible in the
run summary but does not stop work. The initial PR reports bootstrap until its
verifier is on the base branch. New runs check that the merge checkout has the event's exact head and base
parents, then execute the verifier from that base, not from the candidate. A
live head or base mismatch makes the result unverified: start a new CI on the
current merge revision when the base moves.
It uses only a read token. This remains a PR-controlled workflow, not an
adversarial enforcement boundary against workflow edits; owner review remains
necessary for changes to the checking workflow itself.

After observing real sensitive and ordinary PRs, maintainers can enroll eligible
independent accounts in the repository Actions variable
`SENSITIVE_PR_REVIEWERS` (comma-separated logins). To make missing or
unavailable proof block the existing `quality` check, the owner can explicitly
set `SENSITIVE_PR_REVIEW_MODE=enforce`. Do not enable until an eligible
reviewer is available, the verifier is on `main`, and older in-flight checks
are refreshed. GitHub scopes, inventory failures, and stale heads fail closed
in that mode. There is no per-PR override or inheritance of the acceptance
proof exception: wait for a valid verdict or ask the owner to revisit the
rollout separately. The implementation does not change repository settings.

The enforced behavior can be exercised without changing live repository
variables: `node --test scripts/verify-sensitive-review.test.mjs` uses
controlled GitHub responses for both modes.
