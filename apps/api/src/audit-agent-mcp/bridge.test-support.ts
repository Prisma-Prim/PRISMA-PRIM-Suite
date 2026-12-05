import {
  createServer,
  type IncomingHttpHeaders,
  type ServerResponse,
} from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import {
  ElicitRequestSchema,
  type ElicitRequest,
  type ElicitResult,
} from '@modelcontextprotocol/sdk/types.js';
import {
  createAuditAgentMcpServer,
  type AuditAgentMcpWiring,
} from './server.js';

/**
 * A real MCP client linked in memory to the prisma-audit-agent server, whose
 * agent channel is a scripted local HTTP listener: the protocol seam of the
 * MCP server, without PRISMA behind it.
 */

export const BRIDGE_WORKSPACE_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
export const BRIDGE_COMPANY_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';

export type Captured = {
  readonly method: string;
  readonly url: string;
  readonly headers: IncomingHttpHeaders;
  readonly body: string;
};
export type Reply = (response: ServerResponse, request: Captured) => void;

export function bearerEnvironment(origin: string): Record<string, string> {
  return {
    PRISMA_AUDIT_AGENT_API_ORIGIN: origin,
    PRISMA_AUDIT_AGENT_WORKSPACE_ID: BRIDGE_WORKSPACE_ID,
    PRISMA_AUDIT_AGENT_COMPANY_ID: BRIDGE_COMPANY_ID,
    PRISMA_AUDIT_AGENT_BEARER_TOKEN: 'synthetic-agent-token',
    PRISMA_AUDIT_AGENT_CLIENT_LABEL: 'contract-client/1',
    PRISMA_AUDIT_AGENT_MODEL_LABEL: 'fictional-model:v1',
  };
}

export async function withBridge(
  reply: Reply,
  work: (client: Client, requests: Captured[]) => Promise<void>,
  options: {
    environment?: (origin: string) => Record<string, string>;
    wiring?: AuditAgentMcpWiring;
    clientName?: string;
    /** Declares elicitation and answers each request, as a member would. */
    elicitation?: (params: ElicitRequest['params']) => ElicitResult;
  } = {},
) {
  const requests: Captured[] = [];
  const http = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const captured = {
        method: request.method ?? '',
        url: request.url ?? '',
        headers: request.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      };
      requests.push(captured);
      reply(response, captured);
    });
  });
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
  const address = http.address();
  if (!address || typeof address === 'string')
    throw new Error('No test listener.');
  const server = createAuditAgentMcpServer(
    (options.environment ?? bearerEnvironment)(
      `http://127.0.0.1:${address.port}`,
    ),
    options.wiring,
  );
  const client = new Client(
    { name: options.clientName ?? 'audit-contract-client', version: '1' },
    options.elicitation ? { capabilities: { elicitation: {} } } : undefined,
  );
  const elicit = options.elicitation;
  if (elicit)
    client.setRequestHandler(ElicitRequestSchema, (request) =>
      elicit(request.params),
    );
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  // Discovery makes the SDK client validate every structuredContent against
  // the advertised output schema, so schema and rebuilt reply cannot drift.
  await client.listTools();
  try {
    await work(client, requests);
  } finally {
    await client.close();
    await server.close();
    http.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      http.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

export function json(response: ServerResponse, value: unknown, status = 200) {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(value));
}

/** The error object a failed tool call carries in its text content. */
export function errorOf(result: unknown): Record<string, unknown> {
  const content =
    result && typeof result === 'object' && 'content' in result
      ? result.content
      : undefined;
  const isError =
    result && typeof result === 'object' && 'isError' in result
      ? result.isError
      : undefined;
  if (isError !== true) throw new Error('Expected a failed tool call.');
  const [first]: unknown[] = Array.isArray(content) ? content : [];
  if (!first || typeof first !== 'object' || !('text' in first))
    throw new Error('Expected a text content.');
  const parsed: unknown = JSON.parse(String(first.text));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    throw new Error('Expected an error object.');
  return Object.fromEntries(Object.entries(parsed));
}

/** A JSON object of the reply, for property checks. */
export function plain(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Expected an object.');
  return Object.fromEntries(Object.entries(value));
}
