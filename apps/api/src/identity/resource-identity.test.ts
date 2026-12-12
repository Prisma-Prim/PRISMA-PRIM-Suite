import { HttpException, UnauthorizedException } from '@nestjs/common';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host.js';
import { Test } from '@nestjs/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuditAgentIdentityVerifier } from '../audit-assistance/audit-agent-identity.js';
import { RefuseAuditAgentAudience } from '../audit-assistance/audit-assistance-web.controller.js';
import { KnowledgeIdentityVerifier } from '../knowledge/knowledge-identity.js';
import {
  createSignedKnowledgeIdentityFixture,
  resourceAudience as knowledgeAudience,
  resourceWebOrigin as webOrigin,
} from '../knowledge/knowledge-resource-identity.test-support.js';
import {
  ClerkIdentityAdapter,
  ClerkResourceIdentityAdapter,
  clerkGateway,
} from './clerk-identity.adapter.js';
import { IdentityModule } from './identity.module.js';

const agentAudience = 'https://prisma.example.test/api/audit-agent';
const signed = createSignedKnowledgeIdentityFixture();
const resource = new ClerkResourceIdentityAdapter({
  client: signed.client,
  webOrigin,
});
const agent = new AuditAgentIdentityVerifier(resource);
const knowledge = new KnowledgeIdentityVerifier(resource);

function request(token: string) {
  const headers = { authorization: `Bearer ${token}` };
  function get(name: string) {
    if (name === 'host') return 'prisma.example.test';
    if (name === 'authorization') return headers.authorization;
    return undefined;
  }
  return {
    protocol: 'https',
    originalUrl: '/api/resource',
    method: 'GET',
    headers,
    get,
    header: get,
  };
}

async function rejectionStatus(verify: () => unknown): Promise<number> {
  try {
    await verify();
  } catch (error) {
    if (error instanceof HttpException) return error.getStatus();
    throw error;
  }
  throw new Error('Expected the credential to be refused.');
}

afterEach(() => vi.unstubAllEnvs());

describe('Resource audience isolation', () => {
  it('refuses a signed session naming both protected audiences on both resource channels', async () => {
    vi.stubEnv('AUDIT_AGENT_TOKEN_AUDIENCE', agentAudience);
    vi.stubEnv('KNOWLEDGE_TOKEN_AUDIENCE', knowledgeAudience);
    const credential = request(
      signed.token({ aud: [agentAudience, knowledgeAudience] }),
    );

    const results = await Promise.allSettled([
      agent.verify(credential),
      knowledge.verify(credential),
    ]);

    expect(results).toEqual([
      { status: 'rejected', reason: expect.any(UnauthorizedException) },
      { status: 'rejected', reason: expect.any(UnauthorizedException) },
    ]);
  });

  it('refuses a shared configured audience on both resource channels', async () => {
    vi.stubEnv('AUDIT_AGENT_TOKEN_AUDIENCE', agentAudience);
    vi.stubEnv('KNOWLEDGE_TOKEN_AUDIENCE', agentAudience);
    const credential = request(signed.token({ aud: agentAudience }));

    const results = await Promise.allSettled([
      agent.verify(credential),
      knowledge.verify(credential),
    ]);

    expect(results.map(({ status }) => status)).toEqual([
      'rejected',
      'rejected',
    ]);
  });

  it('refuses to start Identity when both protected audience settings are equal', async () => {
    vi.stubEnv('AUDIT_AGENT_TOKEN_AUDIENCE', agentAudience);
    vi.stubEnv('KNOWLEDGE_TOKEN_AUDIENCE', agentAudience);

    await expect(
      Test.createTestingModule({ imports: [IdentityModule] })
        .compile()
        .then((module) => module.close()),
    ).rejects.toThrow(/AUDIT_AGENT_TOKEN_AUDIENCE.*KNOWLEDGE_TOKEN_AUDIENCE/u);
  });

  it('leaves a forged agent-audience Bearer to ordinary web identity, which answers 401', async () => {
    vi.stubEnv('AUDIT_AGENT_TOKEN_AUDIENCE', agentAudience);
    vi.stubEnv('KNOWLEDGE_TOKEN_AUDIENCE', knowledgeAudience);
    const forged = request(signed.token({ aud: agentAudience }, true));
    const web = new ClerkIdentityAdapter(
      clerkGateway(signed.client, webOrigin),
    );
    const human = new RefuseAuditAgentAudience(resource);

    await expect(
      human.canActivate(new ExecutionContextHost([forged])),
    ).resolves.toBe(true);
    expect(await rejectionStatus(() => web.verify(forged))).toBe(401);
  });

  it('lets a Bearer that is not a verified agent session through to web identity', async () => {
    vi.stubEnv('AUDIT_AGENT_TOKEN_AUDIENCE', agentAudience);
    vi.stubEnv('KNOWLEDGE_TOKEN_AUDIENCE', knowledgeAudience);
    const human = new RefuseAuditAgentAudience(resource);

    const webSession = request(
      signed.token({ aud: 'https://prisma.example.test' }),
    );

    await expect(
      human.canActivate(new ExecutionContextHost([webSession])),
    ).resolves.toBe(true);
  });

  it('refuses a verified agent session on the human channel as the wrong channel', async () => {
    vi.stubEnv('AUDIT_AGENT_TOKEN_AUDIENCE', agentAudience);
    vi.stubEnv('KNOWLEDGE_TOKEN_AUDIENCE', knowledgeAudience);
    const verified = request(signed.token({ aud: agentAudience }));
    const human = new RefuseAuditAgentAudience(resource);

    expect(
      await rejectionStatus(() =>
        human.canActivate(new ExecutionContextHost([verified])),
      ),
    ).toBe(403);
  });
});
