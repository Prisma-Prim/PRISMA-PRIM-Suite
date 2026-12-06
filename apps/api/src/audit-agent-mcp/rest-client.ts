import type {
  AuditAgentCredential,
  AuditAgentMcpConfiguration,
} from './configuration.js';
import { MAXIMUM_RESPONSE_BYTES, type AuditAgentRestCall } from './protocol.js';

/**
 * How long this server waits for the agent channel before answering `timeout`.
 * Its place in the chain of reading time bounds, between a reading step's
 * budget and the client's tool-call timeout, is set and tested in
 * `audit-assistance/reading-time-bounds.ts`.
 */
export const AGENT_REST_DEADLINE_MS = 45_000;
/** The wait given with `timeout`, or with `busy` when the API gives none. */
export const DEFAULT_RETRY_AFTER_SECONDS = 5;
/** No wait is longer than one reading lease (`READING_LEASE_MS`). */
const MAXIMUM_RETRY_AFTER_SECONDS = 60;

/** The agent channel's 409 codes, the only upstream detail passed to an agent. */
const CONFLICT_CODES = [
  'stale_case',
  'stale_model',
  'stale_reading',
  'busy',
  'idempotency_conflict',
  'not_draftable',
  'selection_expired',
  'question_changed',
] as const;
/** The agent channel's 400 codes passed to an agent; any other 400 is invalid_request. */
const BAD_REQUEST_CODES = ['invalid_draft', 'invalid_cursor'] as const;
/**
 * The draft refusal reason PRISMA writes names keys and positions only. It is
 * passed on only as one line of printable ASCII, bounded, or not at all.
 */
const DETAIL = /^[\x20-\x7e]{1,300}$/u;

export type AuditAgentRestErrorCode =
  | (typeof CONFLICT_CODES)[number]
  | (typeof BAD_REQUEST_CODES)[number]
  | 'not_found_or_not_permitted'
  | 'invalid_request'
  | 'unauthenticated'
  | 'forbidden'
  | 'too_large'
  | 'reply_too_large'
  | 'unavailable'
  | 'timeout'
  | 'failed';

export class AuditAgentRestFailure extends Error {
  constructor(
    readonly code: AuditAgentRestErrorCode,
    /** For `busy` and `timeout`: seconds to wait before the same call. */
    readonly retryAfterSeconds: number | null = null,
    /** For `invalid_draft`: PRISMA's bounded reason. */
    readonly detail: string | null = null,
  ) {
    super('The audit agent request could not be completed.');
  }
}

function identityHeaders(
  credential: AuditAgentCredential,
): Record<string, string> {
  switch (credential.kind) {
    case 'bearer':
      return { authorization: `Bearer ${credential.token}` };
    case 'local-demo':
      return {
        'x-test-external-provider': credential.provider,
        'x-test-external-subject': credential.subject,
        'x-test-display-name': credential.displayName,
        'x-test-email': credential.email,
      };
    default: {
      const unsupported: never = credential;
      return unsupported;
    }
  }
}

function requestHeaders(
  configuration: AuditAgentMcpConfiguration,
  call: AuditAgentRestCall,
): Record<string, string> {
  return {
    ...identityHeaders(configuration.credential),
    'x-workspace-context-id': configuration.workspaceId,
    'x-company-context-id': configuration.companyId,
    ...(configuration.clientLabel === null
      ? {}
      : { 'x-agent-client': configuration.clientLabel }),
    ...(configuration.modelLabel === null
      ? {}
      : { 'x-agent-model': configuration.modelLabel }),
    accept: 'application/json',
    ...(call.method === 'POST'
      ? {
          'content-type': 'application/json',
          'idempotency-key': call.idempotencyKey,
        }
      : {}),
  };
}

class InvalidAgentChannelReply extends Error {}

/** A reply over the read limit: the same call would get it again. */
class OversizedAgentChannelReply extends Error {}

/** Read at most 2 MiB of strict UTF-8 JSON; anything else is refused. */
async function readJson(response: Response): Promise<unknown> {
  if (
    !response.headers
      .get('content-type')
      ?.toLowerCase()
      .startsWith('application/json')
  ) {
    await response.body?.cancel();
    throw new InvalidAgentChannelReply();
  }
  const reader = response.body?.getReader();
  if (!reader) throw new InvalidAgentChannelReply();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > MAXIMUM_RESPONSE_BYTES) {
        await reader.cancel();
        throw new OversizedAgentChannelReply();
      }
      chunks.push(chunk.value);
    }
  } finally {
    reader.releaseLock();
  }
  const content = new TextDecoder('utf-8', { fatal: true }).decode(
    Buffer.concat(chunks, size),
  );
  const value: unknown = JSON.parse(content);
  return value;
}

function statusCode(status: number): AuditAgentRestErrorCode {
  switch (status) {
    case 400:
      return 'invalid_request';
    case 401:
      return 'unauthenticated';
    case 403:
      return 'forbidden';
    case 404:
      return 'not_found_or_not_permitted';
    case 413:
      return 'too_large';
    case 503:
      return 'unavailable';
    default:
      return 'failed';
  }
}

/** A whole number of seconds within one lease, or the default wait. */
function retryAfter(value: unknown): number {
  return typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 1 &&
    value <= MAXIMUM_RETRY_AFTER_SECONDS
    ? value
    : DEFAULT_RETRY_AFTER_SECONDS;
}

async function conflict(response: Response): Promise<AuditAgentRestFailure> {
  const value = await readJson(response);
  if (!value || typeof value !== 'object' || !('code' in value))
    return new AuditAgentRestFailure('failed');
  const code = CONFLICT_CODES.find((candidate) => candidate === value.code);
  if (!code) return new AuditAgentRestFailure('failed');
  if (code !== 'busy') return new AuditAgentRestFailure(code);
  return new AuditAgentRestFailure(
    code,
    retryAfter(
      'retryAfterSeconds' in value ? value.retryAfterSeconds : undefined,
    ),
  );
}

/** A 400 with a code the agent can act on; any other 400 is invalid_request. */
async function badRequest(response: Response): Promise<AuditAgentRestFailure> {
  let value: unknown;
  try {
    value = await readJson(response);
  } catch {
    return new AuditAgentRestFailure('invalid_request');
  }
  if (!value || typeof value !== 'object' || !('code' in value))
    return new AuditAgentRestFailure('invalid_request');
  const code = BAD_REQUEST_CODES.find((candidate) => candidate === value.code);
  if (!code) return new AuditAgentRestFailure('invalid_request');
  const message = 'message' in value ? value.message : undefined;
  return new AuditAgentRestFailure(
    code,
    null,
    code === 'invalid_draft' &&
      typeof message === 'string' &&
      DETAIL.test(message)
      ? message
      : null,
  );
}

/**
 * This adapter transports agent requests; NestJS remains the live authority
 * for identity, grants, the selected dossier and every validation.
 */
export async function callAuditAgentRest({
  configuration,
  call,
  signal,
  deadlineMs = AGENT_REST_DEADLINE_MS,
}: {
  configuration: AuditAgentMcpConfiguration;
  call: AuditAgentRestCall;
  signal: AbortSignal;
  /** `AGENT_REST_DEADLINE_MS` except in test wiring. */
  deadlineMs?: number;
}): Promise<unknown> {
  const url = new URL(call.path, configuration.apiOrigin);
  // WHATWG URL normalizes dot segments: a path must never select another API.
  if (url.origin !== configuration.apiOrigin || url.pathname !== call.path)
    throw new AuditAgentRestFailure('failed');
  if (call.method === 'GET')
    for (const [name, value] of call.query) url.searchParams.set(name, value);
  const deadline = AbortSignal.timeout(deadlineMs);
  try {
    const response = await fetch(url, {
      method: call.method,
      headers: requestHeaders(configuration, call),
      ...(call.method === 'POST' ? { body: JSON.stringify(call.body) } : {}),
      redirect: 'error',
      cache: 'no-store',
      credentials: 'omit',
      signal: AbortSignal.any([signal, deadline]),
    });
    if (response.ok) return await readJson(response);
    if (response.status === 409) throw await conflict(response);
    if (response.status === 400) throw await badRequest(response);
    await response.body?.cancel();
    throw new AuditAgentRestFailure(statusCode(response.status));
  } catch (error) {
    if (error instanceof AuditAgentRestFailure) throw error;
    if (error instanceof OversizedAgentChannelReply)
      throw new AuditAgentRestFailure('reply_too_large');
    // Never expose upstream bodies, credentials or transport details.
    throw deadline.aborted && !signal.aborted
      ? new AuditAgentRestFailure('timeout', DEFAULT_RETRY_AFTER_SECONDS)
      : new AuditAgentRestFailure('failed');
  }
}
