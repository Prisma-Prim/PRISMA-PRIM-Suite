import type {
  AuditAgentCredential,
  AuditAgentMcpConfiguration,
} from './configuration.js';
import type { AuditAgentRestCall } from './protocol.js';

const MAXIMUM_RESPONSE_BYTES = 2 * 1024 * 1024;
/**
 * How long this server waits for the agent channel before answering `timeout`.
 * Its place in the chain of reading time bounds, between a reading step's
 * budget and the client's tool-call timeout, is set and tested in
 * `audit-assistance/reading-time-bounds.ts`.
 */
export const AGENT_REST_DEADLINE_MS = 45_000;

/** The agent channel's 409 codes, the only upstream detail passed to an agent. */
const CONFLICT_CODES = [
  'stale_case',
  'stale_model',
  'stale_reading',
  'busy',
  'idempotency_conflict',
  'not_draftable',
] as const;

export type AuditAgentRestErrorCode =
  | (typeof CONFLICT_CODES)[number]
  | 'not_found_or_not_permitted'
  | 'invalid_request'
  | 'unavailable'
  | 'timeout'
  | 'failed';

export class AuditAgentRestFailure extends Error {
  constructor(readonly code: AuditAgentRestErrorCode) {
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
        throw new InvalidAgentChannelReply();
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
    case 404:
      return 'not_found_or_not_permitted';
    case 503:
      return 'unavailable';
    default:
      return 'failed';
  }
}

async function conflictCode(
  response: Response,
): Promise<AuditAgentRestErrorCode> {
  const value = await readJson(response);
  if (!value || typeof value !== 'object' || !('code' in value))
    return 'failed';
  const code = value.code;
  return CONFLICT_CODES.find((candidate) => candidate === code) ?? 'failed';
}

/**
 * This adapter transports agent requests; NestJS remains the live authority
 * for identity, grants, the selected dossier and every validation.
 */
export async function callAuditAgentRest({
  configuration,
  call,
  signal,
}: {
  configuration: AuditAgentMcpConfiguration;
  call: AuditAgentRestCall;
  signal: AbortSignal;
}): Promise<unknown> {
  const url = new URL(call.path, configuration.apiOrigin);
  // WHATWG URL normalizes dot segments: a path must never select another API.
  if (url.origin !== configuration.apiOrigin || url.pathname !== call.path)
    throw new AuditAgentRestFailure('failed');
  if (call.method === 'GET')
    for (const [name, value] of call.query) url.searchParams.set(name, value);
  const deadline = AbortSignal.timeout(AGENT_REST_DEADLINE_MS);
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
    if (response.status === 409)
      throw new AuditAgentRestFailure(await conflictCode(response));
    await response.body?.cancel();
    throw new AuditAgentRestFailure(statusCode(response.status));
  } catch (error) {
    if (error instanceof AuditAgentRestFailure) throw error;
    // Never expose upstream bodies, credentials or transport details.
    throw new AuditAgentRestFailure(
      deadline.aborted && !signal.aborted ? 'timeout' : 'failed',
    );
  }
}
