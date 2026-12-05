import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { AuditAgentConfigurationError } from './configuration.js';
import { createAuditAgentMcpServer } from './server.js';

const USAGE = 'Usage: node dist/audit-agent-mcp/stdio.main.js [--help]\n';
const HELP = `PRISMA-PRIM audit agent MCP bridge (prisma-audit-agent)

${USAGE}
Required operator environment variables:
  PRISMA_AUDIT_AGENT_API_ORIGIN    HTTPS origin, or loopback HTTP (127.0.0.1, [::1]
                                   or localhost) for local use
  PRISMA_AUDIT_AGENT_WORKSPACE_ID
  PRISMA_AUDIT_AGENT_COMPANY_ID
and exactly one identity:
  PRISMA_AUDIT_AGENT_BEARER_TOKEN  a PRISMA credential for the agent channel
or, only against a loopback HTTP API in local-demo identity mode:
  PRISMA_AUDIT_AGENT_LOCAL_DEMO_SUBJECT
  PRISMA_AUDIT_AGENT_LOCAL_DEMO_DISPLAY_NAME
  PRISMA_AUDIT_AGENT_LOCAL_DEMO_EMAIL
  PRISMA_AUDIT_AGENT_LOCAL_DEMO_PROVIDER (optional, default deterministic-test)

Optional declared labels, 1-64 of A-Z a-z 0-9 . _ : / - (they grant nothing):
  PRISMA_AUDIT_AGENT_CLIENT_LABEL  (default: the MCP client's name/version)
  PRISMA_AUDIT_AGENT_MODEL_LABEL

The API verifies identity, current grants and the selected dossier on every call.
No model API key or agent session credential is used.
No other command-line arguments are accepted. Normal stdout is MCP only.

Exit codes: 0 after --help or a clean close; 1 when the configuration is
invalid or the bridge cannot start or close; 2 for unsupported arguments.
`;

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--help') {
    process.stdout.write(HELP);
    return;
  }
  if (args.length !== 0) {
    process.stderr.write(USAGE);
    process.exitCode = 2;
    return;
  }
  const server = createAuditAgentMcpServer(process.env);
  const transport = new StdioServerTransport();
  let closing: Promise<void> | undefined;
  function close(): void {
    closing ??= server.close().finally(() => process.stdin.pause());
    void closing.catch(() => {
      process.stderr.write('Audit agent MCP could not close cleanly.\n');
      process.exitCode = 1;
    });
  }
  process.once('SIGINT', close);
  process.once('SIGTERM', close);
  process.stdin.once('end', close);
  process.stdin.once('close', close);
  await server.connect(transport);
}

void main().catch((error: unknown) => {
  // A configuration error names the variable to fix, never its value.
  process.stderr.write(
    error instanceof AuditAgentConfigurationError
      ? `Audit agent MCP could not start. ${error.message}\n`
      : 'Audit agent MCP could not start.\n',
  );
  process.exitCode = 1;
  process.stdin.pause();
});
