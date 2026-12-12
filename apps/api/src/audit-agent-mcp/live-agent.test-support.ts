import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createAuditAgentMcpServer } from './server.js';

/**
 * The prisma-audit-agent server in this process, linked in memory to a real
 * MCP client and pointed at a real API origin with the deterministic test
 * identity of one member. A tool call goes through the whole chain: MCP
 * argument decoding, the REST agent channel, PostgreSQL and the rebuilt reply.
 */

export type LiveToolResult =
  | { readonly ok: true; readonly value: Record<string, unknown> }
  | { readonly ok: false; readonly error: Record<string, unknown> };

function plainObject(value: unknown, what: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error(`Expected ${what} to be an object.`);
  return Object.fromEntries(Object.entries(value));
}

export interface LiveAgent {
  call(name: string, args: Record<string, unknown>): Promise<LiveToolResult>;
  /** The tool's structured result; any error fails the test with its code. */
  value(
    name: string,
    args: Record<string, unknown>,
  ): Promise<Record<string, unknown>>;
  close(): Promise<void>;
}

export async function openLiveAgent(input: {
  origin: string;
  workspaceId: string;
  companyId: string;
  subject: string;
  /** Extra or replaced operator variables. */
  environment?: Record<string, string>;
  clientName?: string;
}): Promise<LiveAgent> {
  const server = createAuditAgentMcpServer({
    PRISMA_AUDIT_AGENT_API_ORIGIN: input.origin,
    PRISMA_AUDIT_AGENT_WORKSPACE_ID: input.workspaceId,
    PRISMA_AUDIT_AGENT_COMPANY_ID: input.companyId,
    PRISMA_AUDIT_AGENT_LOCAL_DEMO_SUBJECT: input.subject,
    PRISMA_AUDIT_AGENT_LOCAL_DEMO_DISPLAY_NAME: `Synthetic ${input.subject}`,
    PRISMA_AUDIT_AGENT_LOCAL_DEMO_EMAIL: `${input.subject}@example.test`,
    PRISMA_AUDIT_AGENT_CLIENT_LABEL: 'fictional-client/1.0',
    PRISMA_AUDIT_AGENT_MODEL_LABEL: 'fictional-model',
    ...input.environment,
  });
  const client = new Client({
    name: input.clientName ?? 'live-agent-test',
    version: '1.0.0',
  });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  // Discovery makes the client check every structured result against the
  // advertised output schema, as a strict MCP host does.
  await client.listTools();

  async function call(
    name: string,
    args: Record<string, unknown>,
  ): Promise<LiveToolResult> {
    const result = plainObject(
      await client.callTool({ name, arguments: args }),
      `${name} result`,
    );
    if (result.isError === true) {
      const content = result.content;
      const [first]: unknown[] = Array.isArray(content) ? content : [];
      const text = plainObject(first, 'error content').text;
      if (typeof text !== 'string') throw new Error('Expected error text.');
      const parsed: unknown = JSON.parse(text);
      return { ok: false, error: plainObject(parsed, `${name} error`) };
    }
    return {
      ok: true,
      value: plainObject(result.structuredContent, `${name} structured result`),
    };
  }

  return {
    call,
    async value(name, args) {
      const result = await call(name, args);
      if (!result.ok)
        throw new Error(`${name} failed: ${JSON.stringify(result.error)}`);
      return result.value;
    },
    async close() {
      await client.close();
      await server.close();
    },
  };
}
