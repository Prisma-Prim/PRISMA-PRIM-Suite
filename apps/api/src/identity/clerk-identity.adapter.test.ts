import { UnauthorizedException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createSignedKnowledgeIdentityFixture,
  resourceAudience,
  resourceWebOrigin,
} from '../knowledge/knowledge-resource-identity.test-support.js';
import {
  ClerkIdentityAdapter,
  ClerkResourceIdentityAdapter,
  clerkGateway,
  type ClerkGateway,
} from './clerk-identity.adapter.js';

function request(headers: Record<string, string> = {}) {
  return {
    protocol: 'https',
    originalUrl: '/api/access/current-actor',
    method: 'GET',
    headers,
    get: (name: string) =>
      name === 'host' ? 'app.example.test' : headers[name],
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

  // One signing fixture for every audience: the Clerk SDK caches the first
  // local verification key it is given, so a second fixture's tokens fail.
  const signed = createSignedKnowledgeIdentityFixture();
  const web = clerkGateway(signed.client, resourceWebOrigin);

  describe.each([
    [
      'audit-agent',
      'AUDIT_AGENT_TOKEN_AUDIENCE',
      'https://prisma.example.test/api/audit-agent',
    ],
    ['knowledge', 'KNOWLEDGE_TOKEN_AUDIENCE', resourceAudience],
  ] as const)('%s resource audience', (channel, setting, audience) => {
    const presented = (token: string, transport: 'header' | 'bare') =>
      new Request('https://prisma.example.test/api/access/current-actor', {
        headers: {
          authorization: transport === 'header' ? `Bearer ${token}` : token,
        },
      });
    /** Only this resource audience in force. */
    const configure = (value: string) => {
      vi.stubEnv('AUDIT_AGENT_TOKEN_AUDIENCE', '');
      vi.stubEnv('KNOWLEDGE_TOKEN_AUDIENCE', '');
      vi.stubEnv(setting, value);
    };
    afterEach(() => vi.unstubAllEnvs());

    it.each([
      ['the resource audience', audience],
      [
        'the resource audience among others',
        ['https://x.example.test', audience],
      ],
    ])(
      'refuses a verified web token naming %s, in any header form',
      async (_case, aud) => {
        configure(audience);
        for (const transport of ['header', 'bare'] as const)
          await expect(
            web.authenticate(presented(signed.token({ aud }), transport)),
          ).resolves.toBeNull();
      },
    );

    it('keeps admitting ordinary and other-audience web tokens', async () => {
      configure(audience);
      for (const aud of [undefined, `${audience}/other`])
        await expect(
          web.authenticate(presented(signed.token({ aud }), 'header')),
        ).resolves.toEqual({ userId: 'user_fixture' });
    });

    it('refuses nothing while no resource audience is configured', async () => {
      configure('');
      await expect(
        web.authenticate(presented(signed.token({ aud: audience }), 'header')),
      ).resolves.toEqual({ userId: 'user_fixture' });
    });

    it('refuses it while the other resource audience is configured too', async () => {
      vi.stubEnv(
        'AUDIT_AGENT_TOKEN_AUDIENCE',
        'https://prisma.example.test/api/audit-agent',
      );
      vi.stubEnv('KNOWLEDGE_TOKEN_AUDIENCE', resourceAudience);
      await expect(
        web.authenticate(presented(signed.token({ aud: audience }), 'header')),
      ).resolves.toBeNull();
    });

    it('fails closed when Clerk exposes no claims to check', async () => {
      configure(audience);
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

    it('still admits the audience on its own resource gateway', async () => {
      configure(audience);
      const resource = new ClerkResourceIdentityAdapter({
        client: signed.client,
        webOrigin: resourceWebOrigin,
      });
      await expect(
        resource.verifyResourceIdentity(
          request({
            authorization: `Bearer ${signed.token({ aud: audience })}`,
          }),
          channel,
        ),
      ).resolves.toMatchObject({ subject: 'user_fixture' });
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
