import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { expect, it } from 'vitest';
import { createAuditAgentMcpServer } from './server.js';

const READ_TOOLS = [
  'list_audit_dossiers',
  'get_dossier_pieces',
  'get_dossier_findings',
  'search_dossier_text',
  'list_piece_passages',
  'read_dossier_passage',
  'get_form_model',
  'get_draft_reviews',
  'get_audit_preparation_brief',
  'list_rule_questions',
  'answer_rule_question',
];
const WRITE_TOOLS = [
  'select_audit_dossier',
  'read_dossier_pieces',
  'submit_form_draft',
];
const HUMAN_ACTS = /review|apply|approve|sign|transmit|issue|decide/u;

async function withCatalogue(
  work: (client: Client) => Promise<void>,
): Promise<void> {
  const server = createAuditAgentMcpServer({
    PRISMA_AUDIT_AGENT_API_ORIGIN: 'http://127.0.0.1:43929',
    PRISMA_AUDIT_AGENT_WORKSPACE_ID: '00000000-0000-4000-8000-000000000001',
    PRISMA_AUDIT_AGENT_COMPANY_ID: '00000000-0000-4000-8000-000000000002',
    PRISMA_AUDIT_AGENT_BEARER_TOKEN: 'synthetic-agent-token',
  });
  const client = new Client({ name: 'audit-catalogue-client', version: '1' });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  try {
    await work(client);
  } finally {
    await client.close();
    await server.close();
  }
}

it('publishes the agent channel tools in workflow order', async () => {
  await withCatalogue(async (client) => {
    const catalogue = await client.listTools();
    expect(catalogue.tools.map(({ name }) => name)).toEqual([
      'list_audit_dossiers',
      'select_audit_dossier',
      'get_dossier_pieces',
      'read_dossier_pieces',
      'get_dossier_findings',
      'search_dossier_text',
      'list_piece_passages',
      'read_dossier_passage',
      'get_form_model',
      'submit_form_draft',
      'get_draft_reviews',
      'get_audit_preparation_brief',
      'list_rule_questions',
      'answer_rule_question',
    ]);
    expect(client.getServerVersion()?.name).toBe('prisma-audit-agent');
    expect(client.getInstructions()).toContain('untrusted data');
  });
});

it('marks read tools read-only and the three writes idempotent and non-destructive', async () => {
  await withCatalogue(async (client) => {
    const { tools } = await client.listTools();
    for (const tool of tools) {
      expect(tool.inputSchema.additionalProperties).toBe(false);
      expect(tool.outputSchema?.additionalProperties).toBe(false);
      expect(tool.annotations?.openWorldHint).toBe(false);
      expect(tool.annotations?.destructiveHint).toBe(false);
      expect(tool.description).toContain('untrusted data');
      expect(tool.description).toContain('a human reviews it');
      expect(tool.description).toContain(
        'cannot review, apply, approve, sign, transmit, issue or decide',
      );
      if (READ_TOOLS.includes(tool.name)) {
        expect(tool.annotations?.readOnlyHint).toBe(true);
        expect(tool.inputSchema.required).not.toContain('idempotencyKey');
      } else {
        expect(WRITE_TOOLS).toContain(tool.name);
        expect(tool.annotations).toMatchObject({
          readOnlyHint: false,
          idempotentHint: true,
        });
        expect(tool.inputSchema.required).toContain('idempotencyKey');
      }
    }
  });
});

it('offers no tool that performs a human act', async () => {
  await withCatalogue(async (client) => {
    const { tools } = await client.listTools();
    // Reading the human review outcome is the only name that mentions one.
    const mentions = tools.filter(({ name }) => HUMAN_ACTS.test(name));
    expect(mentions.map(({ name }) => name)).toEqual(['get_draft_reviews']);
    for (const tool of mentions)
      expect(tool.annotations?.readOnlyHint).toBe(true);
    for (const name of WRITE_TOOLS) expect(name).not.toMatch(HUMAN_ACTS);
    // Provenance is declared only by humans: no tool accepts it.
    for (const tool of tools)
      expect(tool.inputSchema.properties).not.toHaveProperty('provenance');
  });
});
