import { AGENT_REST_DEADLINE_MS } from '../audit-agent-mcp/rest-client.js';

/**
 * The one chain of time bounds on the agent reading path (agent audit
 * assistance PRD §6 and §11). Each bound fits inside the next one with an
 * explicit margin, so a slow piece or a slow dossier ends a step early with
 * persisted progress instead of breaking the bound around it:
 *
 *   piece time limit (20 s)
 *     ≤ step extraction budget (30 s)
 *   step budget + transaction allowance (15 s)
 *     ≤ agent REST deadline of the MCP server (45 s)
 *   REST deadline + MCP result allowance (15 s)
 *     ≤ common client tool-call timeout (60 s)
 *   REST deadline < reading lease (60 s) ≤ common client tool-call timeout
 *
 * `reading-time-bounds.test.ts` asserts this ordering.
 */

/**
 * One piece's extraction worker is terminated at this limit. The piece is then
 * `failed` with `time_limit`: a visible blocker that never proves absence and
 * is not read again for these exact bytes and parser version, so no step
 * retries it in a loop. A new document version (for example a lighter or
 * split PDF) is a new piece, read by the next step.
 */
export const PIECE_TIME_LIMIT_MS = 20_000;

/**
 * A step's extraction budget, counted once its opening transaction has loaded
 * the pieces. A piece starts only when its whole time limit still fits, so no
 * piece is ever cut short by the budget, and the first piece of every step
 * always starts: each step makes progress.
 */
export const READING_STEP_BUDGET_MS = 30_000;

/**
 * Time left inside the REST deadline for a step's opening and closing
 * transactions and the HTTP exchange around its extraction budget.
 */
export const STEP_TRANSACTION_ALLOWANCE_MS = 15_000;

/**
 * The opening transaction waits at most this long for a lock held by another
 * step; it then answers `busy` before doing any work.
 */
export const STEP_OPENING_LOCK_WAIT_MS = 5_000;

export { AGENT_REST_DEADLINE_MS };

/** Time left after the REST deadline to validate and return the MCP result. */
export const MCP_RESULT_ALLOWANCE_MS = 15_000;

/**
 * The tool-call timeout of common MCP clients: Codex `tool_timeout_sec`
 * defaults to 60 s, and so does the MCP TypeScript SDK's request timeout
 * (`DEFAULT_REQUEST_TIMEOUT_MSEC`). Claude Code waits about 28 hours for a
 * stdio server unless `MCP_TOOL_TIMEOUT` or the server's `timeout` says less.
 */
export const COMMON_CLIENT_TOOL_TIMEOUT_MS = 60_000;

/**
 * A step's lease on its dossier. It outlives the REST deadline, so a step whose
 * caller still waits keeps it, and it expires within one client tool-call
 * timeout, so a lease left by a crashed step never strands the dossier longer
 * than one retry wait.
 */
export const READING_LEASE_MS = 60_000;

/**
 * Seconds after which a step refused as `busy` should be retried with the same
 * idempotency key: when the lease holder's own caller reaches its REST
 * deadline, or, once that has passed, when the lease expires. Without a known
 * lease (a lock wait ran out) it is the opening lock wait.
 */
export function busyRetryAfterSeconds(input: {
  now: Date;
  leaseExpiresAt: Date | null;
}): number {
  const now = input.now.getTime();
  if (input.leaseExpiresAt === null)
    return Math.ceil(STEP_OPENING_LOCK_WAIT_MS / 1000);
  const expiresAt = input.leaseExpiresAt.getTime();
  const holderDeadline =
    expiresAt -
    READING_LEASE_MS +
    READING_STEP_BUDGET_MS +
    STEP_TRANSACTION_ALLOWANCE_MS;
  const retryAt = now < holderDeadline ? holderDeadline : expiresAt;
  return Math.min(
    Math.ceil(READING_LEASE_MS / 1000),
    Math.max(1, Math.ceil((retryAt - now) / 1000)),
  );
}
