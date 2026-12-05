import { UnauthorizedException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { knowledgeClerkGateway } from '../knowledge/knowledge-identity.js';
import {
  createSignedKnowledgeIdentityFixture,
  resourceWebOrigin,
} from '../knowledge/knowledge-resource-identity.test-support.js';
import {
  ClerkIdentityAdapter,
  clerkGateway,
  type ClerkGateway,
} from './clerk-identity.adapter.js';

function request(headers: Record<string, string> = {}) {
  return {
    protocol: 'https',
    originalUrl: '/api/access/current-actor',
    method: 'GET',
    headers,
    get: (name: string) => (name === 'host' ? 'app.example.test' : undefined),
  };
}

describe('ClerkIdentityAdapter', () => {
  it('forwards the exact frontend origin as Clerk authorized parties', async () => {
    const authenticateRequest = vi.fn().mockResolvedValue({
      isAuthenticated: true,
      toAuth: () => ({ userId: 'user_123' }),
    });
    const gateway = clerkGateway(
      {
        authenticateRequest,
        users: { getUser: vi.fn() },
      },
      'https://suite.example.test',
    );
    const webRequest = new Request(
      'https://api.example.test/api/access/current-actor',
    );

    await gateway.authenticate(webRequest);

    expect(authenticateRequest).toHaveBeenCalledWith(webRequest, {
      authorizedParties: ['https://suite.example.test'],
    });
  });

  it('translates a verified Clerk identity into an External Principal', async () => {
    const gateway: ClerkGateway = {
      authenticate: vi.fn().mockResolvedValue({ userId: 'user_123' }),
      getUser: vi.fn().mockResolvedValue({
        firstName: 'Ada',
        lastName: 'Ionescu',
        primaryEmailAddress: { emailAddress: 'ada@example.test' },
      }),
    };
    const adapter = new ClerkIdentityAdapter(gateway);

    await expect(
      adapter.verify(request({ authorization: 'Bearer session' })),
    ).resolves.toEqual({
      provider: 'clerk',
      subject: 'user_123',
      displayName: 'Ada Ionescu',
      email: 'ada@example.test',
    });
  });

  it('fails closed without exposing provider details', async () => {
    const gateway: ClerkGateway = {
      authenticate: vi.fn().mockResolvedValue(null),
      getUser: vi.fn(),
    };
    const adapter = new ClerkIdentityAdapter(gateway);
    await expect(adapter.verify(request())).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  describe('agent audience', () => {
    const agentAudience = 'https://prisma.example.test/api/audit-agent';
    const signed = createSignedKnowledgeIdentityFixture();
    const web = clerkGateway(signed.client, resourceWebOrigin);
    const presented = (token: string, transport: 'header' | 'bare') =>
      new Request('https://prisma.example.test/api/access/current-actor', {
        headers: {
          authorization: transport === 'header' ? `Bearer ${token}` : token,
        },
      });
    afterEach(() => vi.unstubAllEnvs());

    it.each([
      ['the agent audience', agentAudience],
      [
        'the agent audience among others',
        ['https://x.example.test', agentAudience],
      ],
    ])(
      'refuses a verified web token naming %s, in any header form',
      async (_case, aud) => {
        vi.stubEnv('AUDIT_AGENT_TOKEN_AUDIENCE', agentAudience);
        for (const transport of ['header', 'bare'] as const)
          await expect(
            web.authenticate(presented(signed.token({ aud }), transport)),
          ).resolves.toBeNull();
      },
    );

    it('keeps admitting ordinary and other-audience web tokens', async () => {
      vi.stubEnv('AUDIT_AGENT_TOKEN_AUDIENCE', agentAudience);
      for (const aud of [undefined, `${agentAudience}/other`])
        await expect(
          web.authenticate(presented(signed.token({ aud }), 'header')),
        ).resolves.toEqual({ userId: 'user_fixture' });
    });

    it('refuses nothing while no agent audience is configured', async () => {
      vi.stubEnv('AUDIT_AGENT_TOKEN_AUDIENCE', '');
      await expect(
        web.authenticate(
          presented(signed.token({ aud: agentAudience }), 'header'),
        ),
      ).resolves.toEqual({ userId: 'user_fixture' });
    });

    it('fails closed when Clerk exposes no claims to check', async () => {
      vi.stubEnv('AUDIT_AGENT_TOKEN_AUDIENCE', agentAudience);
      const blind = clerkGateway(
        {
          authenticateRequest: vi.fn().mockResolvedValue({
            isAuthenticated: true,
            toAuth: () => ({ userId: 'user_123' }),
          }),
          users: { getUser: vi.fn() },
        },
        resourceWebOrigin,
      );
      await expect(
        blind.authenticate(presented('opaque', 'header')),
      ).resolves.toBeNull();
    });

    it('still admits the agent audience on the agent resource gateway', async () => {
      vi.stubEnv('AUDIT_AGENT_TOKEN_AUDIENCE', agentAudience);
      const agent = knowledgeClerkGateway(signed.client, {
        webOrigin: resourceWebOrigin,
        audience: agentAudience,
      });
      await expect(
        agent.authenticate(
          presented(signed.token({ aud: agentAudience }), 'header'),
        ),
      ).resolves.toEqual({ userId: 'user_fixture' });
    });
  });

  it('uses the verified email when an invited user has no profile name', async () => {
    const gateway: ClerkGateway = {
      authenticate: vi.fn().mockResolvedValue({ userId: 'user_email_only' }),
      getUser: vi.fn().mockResolvedValue({
        firstName: null,
        lastName: null,
        primaryEmailAddress: { emailAddress: 'invitee@example.test' },
      }),
    };

    await expect(
      new ClerkIdentityAdapter(gateway).verify(request()),
    ).resolves.toEqual({
      provider: 'clerk',
      subject: 'user_email_only',
      displayName: 'invitee@example.test',
      email: 'invitee@example.test',
    });
  });
});
