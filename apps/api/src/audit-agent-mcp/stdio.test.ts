import { spawn } from 'node:child_process';
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ModuleKind, ScriptTarget, transpileModule } from 'typescript';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

let directory: string;
let entry: string;
const workspaceId = '00000000-0000-4000-8000-000000000001';
const companyId = '00000000-0000-4000-8000-000000000002';
const caseId = '00000000-0000-4000-8000-000000000003';
const projectId = '00000000-0000-4000-8000-000000000004';
const environment = {
  PRISMA_AUDIT_AGENT_API_ORIGIN: 'http://127.0.0.1:43929',
  PRISMA_AUDIT_AGENT_WORKSPACE_ID: workspaceId,
  PRISMA_AUDIT_AGENT_COMPANY_ID: companyId,
  PRISMA_AUDIT_AGENT_BEARER_TOKEN: 'synthetic-agent-token',
};

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'prisma-audit-agent-stdio-'));
  // Compile this owned entry with the repository TypeScript compiler. The
  // parent still verifies the complete Nest build; this proof runs real stdio.
  for (const name of [
    'audit-agent-mcp/configuration',
    'audit-agent-mcp/wire',
    'audit-agent-mcp/protocol',
    'audit-agent-mcp/rest-client',
    'audit-agent-mcp/server',
    'audit-agent-mcp/stdio.main',
    'audit-assistance/draft-field-key',
  ]) {
    const fileName = resolve('src', `${name}.ts`);
    const source = await readFile(fileName, 'utf8');
    const compiled = transpileModule(source, {
      fileName,
      compilerOptions: {
        module: ModuleKind.CommonJS,
        target: ScriptTarget.ES2023,
        esModuleInterop: true,
      },
    });
    const compiledFile = join(directory, `${name}.js`);
    await mkdir(dirname(compiledFile), { recursive: true });
    await writeFile(compiledFile, compiled.outputText);
  }
  // A junction needs no Windows symlink privilege; other platforms ignore the type.
  await symlink(
    resolve('node_modules'),
    join(directory, 'node_modules'),
    'junction',
  );
  entry = join(directory, 'audit-agent-mcp', 'stdio.main.js');
});

afterAll(async () => {
  if (directory) await rm(directory, { recursive: true, force: true });
});

async function run(
  args: string[],
  values: Record<string, string> = environment,
) {
  const child = spawn(process.execPath, [entry, ...args], {
    env: values,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => {
    stdout += String(chunk);
  });
  child.stderr.on('data', (chunk) => {
    stderr += String(chunk);
  });
  const code = await new Promise<number | null>((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', resolve);
  });
  return { code, stdout, stderr };
}

describe('compiled stdio entry of prisma-audit-agent', () => {
  it('provides noninteractive help with variable names and no supplied values', async () => {
    const result = await run(['--help']);
    expect(result.code).toBe(0);
    for (const name of [
      'PRISMA_AUDIT_AGENT_API_ORIGIN',
      'PRISMA_AUDIT_AGENT_WORKSPACE_ID',
      'PRISMA_AUDIT_AGENT_COMPANY_ID',
      'PRISMA_AUDIT_AGENT_BEARER_TOKEN',
      'PRISMA_AUDIT_AGENT_LOCAL_DEMO_SUBJECT',
      'PRISMA_AUDIT_AGENT_CLIENT_LABEL',
      'PRISMA_AUDIT_AGENT_MODEL_LABEL',
    ])
      expect(result.stdout).toContain(name);
    expect(result.stdout).toContain('Exit codes');
    expect(result.stdout).not.toContain(
      environment.PRISMA_AUDIT_AGENT_BEARER_TOKEN,
    );
    expect(result.stderr).toBe('');
  });

  it('rejects command-line configuration overrides without echoing them', async () => {
    const result = await run(['--token', 'do-not-print-this-value']);
    expect(result.code).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe(
      'Usage: node dist/audit-agent-mcp/stdio.main.js [--help]\n',
    );
  });

  it.each([
    ['PRISMA_AUDIT_AGENT_WORKSPACE_ID', {}],
    [
      'PRISMA_AUDIT_AGENT_API_ORIGIN',
      {
        ...environment,
        PRISMA_AUDIT_AGENT_API_ORIGIN: 'http://external.example',
      },
    ],
    [
      'PRISMA_AUDIT_AGENT_WORKSPACE_ID',
      { ...environment, PRISMA_AUDIT_AGENT_WORKSPACE_ID: 'not-a-uuid' },
    ],
    [
      'PRISMA_AUDIT_AGENT_BEARER_TOKEN',
      {
        ...environment,
        PRISMA_AUDIT_AGENT_BEARER_TOKEN: 'token\r\nother-header: secret',
      },
    ],
  ])(
    'fails closed naming %s, never a value, for missing or invalid operator configuration',
    async (variable, values) => {
      const result = await run([], values);
      expect(result.code).toBe(1);
      expect(result.stdout).toBe('');
      expect(result.stderr).toBe(
        `Audit agent MCP could not start. Audit agent MCP configuration is invalid or incomplete. Check ${variable}.\n`,
      );
    },
  );

  it('initializes, lists tools and calls one through actual SDK stdio and owned HTTP', async () => {
    const dossier = {
      caseId,
      orderReference: 'CERT-2026-001',
      clientName: 'SRL Fictivă Exemplu',
      projectId,
      projectName: 'Certificare fictivă',
      step: 'application',
    };
    const requests: string[] = [];
    const api = createServer((request, response) => {
      requests.push(`${request.method} ${request.url}`);
      if (
        request.headers.authorization !== 'Bearer synthetic-agent-token' ||
        request.headers['x-company-context-id'] !== companyId ||
        request.headers['x-workspace-context-id'] !== workspaceId
      ) {
        response.writeHead(401);
        response.end();
        return;
      }
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(
        JSON.stringify({
          items: [dossier],
          truncated: false,
          nextCursor: null,
        }),
      );
    });
    await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve));
    const address = api.address();
    if (!address || typeof address === 'string')
      throw new Error('No test listener.');
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [entry],
      env: {
        ...environment,
        PRISMA_AUDIT_AGENT_API_ORIGIN: `http://127.0.0.1:${address.port}`,
      },
      stderr: 'pipe',
    });
    let diagnostics = '';
    transport.stderr?.on('data', (chunk) => {
      diagnostics += String(chunk);
    });
    const client = new Client({ name: 'actual-stdio-contract', version: '1' });
    try {
      await client.connect(transport);
      const tools = await client.listTools();
      expect(tools.tools).toHaveLength(13);
      expect(tools.tools.map(({ name }) => name)).toContain(
        'submit_form_draft',
      );
      const result = await client.callTool({
        name: 'list_audit_dossiers',
        arguments: {},
      });
      expect(result.isError).not.toBe(true);
      expect(result.structuredContent).toEqual({
        items: [dossier],
        truncated: false,
        nextCursor: null,
      });
      expect(requests).toEqual(['GET /api/audit-agent/dossiers']);
    } finally {
      await client.close();
      api.closeAllConnections();
      await new Promise<void>((resolve, reject) =>
        api.close((error) => (error ? reject(error) : resolve())),
      );
    }
    expect(diagnostics).toBe('');
  });
});
