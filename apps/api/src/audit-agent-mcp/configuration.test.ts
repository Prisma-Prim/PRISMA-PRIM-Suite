import { describe, expect, it } from 'vitest';
import { readAuditAgentMcpConfiguration } from './configuration.js';

const workspaceId = 'abcdefab-cdef-4abc-8def-abcdefabcdef';
const companyId = 'fedcbafe-dcba-4fed-9cba-fedcbafedcba';
const INVALID = 'Audit agent MCP configuration is invalid or incomplete.';
const bearer = {
  PRISMA_AUDIT_AGENT_API_ORIGIN: 'https://prisma.example.test',
  PRISMA_AUDIT_AGENT_WORKSPACE_ID: workspaceId,
  PRISMA_AUDIT_AGENT_COMPANY_ID: companyId,
  PRISMA_AUDIT_AGENT_BEARER_TOKEN: 'synthetic-agent-token',
};
const localDemo = {
  PRISMA_AUDIT_AGENT_API_ORIGIN: 'http://127.0.0.1:3000',
  PRISMA_AUDIT_AGENT_WORKSPACE_ID: workspaceId,
  PRISMA_AUDIT_AGENT_COMPANY_ID: companyId,
  PRISMA_AUDIT_AGENT_LOCAL_DEMO_SUBJECT: 'local-demonstration-user',
  PRISMA_AUDIT_AGENT_LOCAL_DEMO_DISPLAY_NAME: 'Ada Ionescu',
  PRISMA_AUDIT_AGENT_LOCAL_DEMO_EMAIL: 'ada@example.test',
};

describe('audit agent MCP operator configuration', () => {
  it('canonicalizes the context and keeps declared labels as declarations', () => {
    expect(
      readAuditAgentMcpConfiguration({
        ...bearer,
        PRISMA_AUDIT_AGENT_WORKSPACE_ID: workspaceId.toUpperCase(),
        PRISMA_AUDIT_AGENT_COMPANY_ID: companyId.replace('fedc', 'FeDc'),
        PRISMA_AUDIT_AGENT_CLIENT_LABEL: 'codex-cli/0.9',
        PRISMA_AUDIT_AGENT_MODEL_LABEL: 'gpt-5.1:high',
      }),
    ).toEqual({
      apiOrigin: 'https://prisma.example.test',
      workspaceId,
      companyId,
      credential: { kind: 'bearer', token: 'synthetic-agent-token' },
      clientLabel: 'codex-cli/0.9',
      modelLabel: 'gpt-5.1:high',
    });
  });

  it('reads the local demonstration identity against numeric loopback HTTP', () => {
    expect(readAuditAgentMcpConfiguration(localDemo)).toEqual({
      apiOrigin: 'http://127.0.0.1:3000',
      workspaceId,
      companyId,
      credential: {
        kind: 'local-demo',
        provider: 'deterministic-test',
        subject: 'local-demonstration-user',
        displayName: 'Ada Ionescu',
        email: 'ada@example.test',
      },
      clientLabel: null,
      modelLabel: null,
    });
    expect(
      readAuditAgentMcpConfiguration({
        ...localDemo,
        PRISMA_AUDIT_AGENT_API_ORIGIN: 'http://[::1]:3000',
        PRISMA_AUDIT_AGENT_LOCAL_DEMO_PROVIDER: 'local-provider',
      }).credential,
    ).toMatchObject({ kind: 'local-demo', provider: 'local-provider' });
  });

  it.each([
    ['no identity', { ...bearer, PRISMA_AUDIT_AGENT_BEARER_TOKEN: undefined }],
    [
      'both identities',
      {
        ...localDemo,
        PRISMA_AUDIT_AGENT_BEARER_TOKEN: 'synthetic-agent-token',
      },
    ],
    [
      'local demo over HTTPS',
      {
        ...localDemo,
        PRISMA_AUDIT_AGENT_API_ORIGIN: 'https://prisma.example.test',
      },
    ],
    [
      'local demo over a named loopback host',
      { ...localDemo, PRISMA_AUDIT_AGENT_API_ORIGIN: 'http://localhost:3000' },
    ],
    [
      'local demo without display name',
      { ...localDemo, PRISMA_AUDIT_AGENT_LOCAL_DEMO_DISPLAY_NAME: undefined },
    ],
    [
      'local demo without email',
      { ...localDemo, PRISMA_AUDIT_AGENT_LOCAL_DEMO_EMAIL: undefined },
    ],
    [
      'local demo display name with a header break',
      {
        ...localDemo,
        PRISMA_AUDIT_AGENT_LOCAL_DEMO_DISPLAY_NAME: 'Ada\r\nx-evil: 1',
      },
    ],
    [
      'local demo subject with spaces',
      { ...localDemo, PRISMA_AUDIT_AGENT_LOCAL_DEMO_SUBJECT: 'a subject' },
    ],
    [
      'stray local demo setting beside a bearer token',
      {
        ...bearer,
        PRISMA_AUDIT_AGENT_LOCAL_DEMO_PROVIDER: 'deterministic-test',
      },
    ],
    [
      'bearer token with a header break',
      { ...bearer, PRISMA_AUDIT_AGENT_BEARER_TOKEN: 'token\r\nother: secret' },
    ],
    [
      'oversized bearer token',
      { ...bearer, PRISMA_AUDIT_AGENT_BEARER_TOKEN: 'a'.repeat(8193) },
    ],
    [
      'plain HTTP to a remote host',
      {
        ...bearer,
        PRISMA_AUDIT_AGENT_API_ORIGIN: 'http://prisma.example.test',
      },
    ],
    [
      'origin with a path',
      {
        ...bearer,
        PRISMA_AUDIT_AGENT_API_ORIGIN: 'https://prisma.example.test/api',
      },
    ],
    [
      'origin with credentials',
      {
        ...bearer,
        PRISMA_AUDIT_AGENT_API_ORIGIN:
          'https://user:secret@prisma.example.test',
      },
    ],
    [
      'origin with a query',
      {
        ...bearer,
        PRISMA_AUDIT_AGENT_API_ORIGIN: 'https://prisma.example.test/?a=1',
      },
    ],
    [
      'invalid Workspace',
      { ...bearer, PRISMA_AUDIT_AGENT_WORKSPACE_ID: 'not-a-uuid' },
    ],
    [
      'unsupported Company UUID version',
      {
        ...bearer,
        PRISMA_AUDIT_AGENT_COMPANY_ID: companyId.replace('-4fed-', '-7fed-'),
      },
    ],
    [
      'client label with spaces',
      { ...bearer, PRISMA_AUDIT_AGENT_CLIENT_LABEL: 'my client' },
    ],
    [
      'oversized model label',
      { ...bearer, PRISMA_AUDIT_AGENT_MODEL_LABEL: 'm'.repeat(65) },
    ],
    ['empty model label', { ...bearer, PRISMA_AUDIT_AGENT_MODEL_LABEL: '' }],
  ])('fails closed for %s', (_name, environment) => {
    expect(() => readAuditAgentMcpConfiguration(environment)).toThrow(INVALID);
  });
});
