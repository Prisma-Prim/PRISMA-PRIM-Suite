import { createClerkClient } from '@clerk/backend';
import { Injectable, Optional, UnauthorizedException } from '@nestjs/common';
import type { ExternalPrincipal } from '../access/access.types.js';
import type { IdentityRequest } from '../access/external-identity-verifier.js';
import { identityConfiguration } from './identity-configuration.js';

interface ClerkUserProfile {
  firstName: string | null;
  lastName: string | null;
  primaryEmailAddress: { emailAddress: string } | null;
}

export interface ClerkGateway {
  authenticate(request: Request): Promise<{ userId: string } | null>;
  getUser(userId: string): Promise<ClerkUserProfile>;
}

interface ClerkClientGateway {
  authenticateRequest(
    request: Request,
    options: { authorizedParties: string[] },
  ): Promise<{
    isAuthenticated: boolean;
    // Clerk's verified payload; its audience decides which channel may use it.
    toAuth(): { userId: string | null; sessionClaims?: unknown } | null;
  }>;
  users: { getUser(userId: string): Promise<ClerkUserProfile> };
}

function verifiedGateway(
  client: ClerkClientGateway,
  webOrigin: string,
  admits: (claims: unknown) => boolean,
): ClerkGateway {
  return {
    async authenticate(request) {
      const state = await client.authenticateRequest(request, {
        authorizedParties: [webOrigin],
      });
      if (!state.isAuthenticated) return null;
      const auth = state.toAuth();
      return auth?.userId && admits(auth.sessionClaims)
        ? { userId: auth.userId }
        : null;
    },
    getUser: (userId) => client.users.getUser(userId),
  };
}

/**
 * Whether verified claims name the agent resource audience. Without claims to
 * read, an agent audience in force is assumed: the web identity fails closed.
 */
function namesAgentAudience(claims: unknown): boolean {
  const audience = process.env.AUDIT_AGENT_TOKEN_AUDIENCE;
  if (!audience?.trim()) return false;
  if (!claims || typeof claims !== 'object') return true;
  if (!('aud' in claims)) return false;
  const aud = claims.aud;
  return (
    aud === audience ||
    (Array.isArray(aud) && aud.some((entry) => entry === audience))
  );
}

/**
 * The ordinary web identity. A token minted for the agent audience
 * (`AUDIT_AGENT_TOKEN_AUDIENCE`) is refused here whatever carries it (a
 * Bearer or bare Authorization header, or the session cookie): it serves only
 * the agent channel, whose own gateway requires that audience.
 */
export function clerkGateway(
  client: ClerkClientGateway,
  webOrigin: string,
): ClerkGateway {
  return verifiedGateway(
    client,
    webOrigin,
    (claims) => !namesAgentAudience(claims),
  );
}

/**
 * Clerk verification for a resource gateway, which requires its own audience
 * after authentication; the web audience policy above does not apply to it.
 */
export function resourceClerkGateway(
  client: ClerkClientGateway,
  webOrigin: string,
): ClerkGateway {
  return verifiedGateway(client, webOrigin, () => true);
}

function productionGateway(): ClerkGateway {
  const { secretKey, publishableKey, webOrigin } = identityConfiguration();
  const client = createClerkClient({ secretKey, publishableKey });
  return clerkGateway(
    {
      authenticateRequest: (request, options) =>
        client.authenticateRequest(request, options),
      users: client.users,
    },
    webOrigin,
  );
}

@Injectable()
export class ClerkIdentityAdapter {
  constructor(@Optional() private readonly gateway?: ClerkGateway) {}

  async verify(request: IdentityRequest): Promise<ExternalPrincipal> {
    try {
      const url = `${request.protocol}://${request.get('host') ?? 'localhost'}${request.originalUrl}`;
      const headers = new Headers();
      for (const [name, value] of Object.entries(request.headers)) {
        if (Array.isArray(value))
          value.forEach((item) => headers.append(name, item));
        else if (value) headers.set(name, value);
      }
      const webRequest = new Request(url, { method: request.method, headers });
      const gateway = this.gateway ?? productionGateway();
      const identity = await gateway.authenticate(webRequest);
      if (!identity) throw new UnauthorizedException();
      const user = await gateway.getUser(identity.userId);
      const email = user.primaryEmailAddress?.emailAddress?.trim();
      const profileName = [user.firstName, user.lastName]
        .filter(Boolean)
        .join(' ')
        .trim();
      if (!email) throw new UnauthorizedException();
      return {
        provider: 'clerk',
        subject: identity.userId,
        displayName: profileName || email,
        email,
      };
    } catch {
      throw new UnauthorizedException();
    }
  }
}
