import { createClerkClient } from '@clerk/backend';
import {
  Inject,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import type { ExternalPrincipal } from '../access/access.types.js';
import type { IdentityRequest } from '../access/external-identity-verifier.js';
import {
  configuredResourceAudiences,
  identityConfiguration,
  type ResourceChannel,
} from './identity-configuration.js';

interface ClerkUserProfile {
  firstName: string | null;
  lastName: string | null;
  primaryEmailAddress: { emailAddress: string } | null;
}

export interface ClerkGateway {
  authenticate(request: Request): Promise<{ userId: string } | null>;
  getUser(userId: string): Promise<ClerkUserProfile>;
}

interface ClerkAuthenticationOptions {
  authorizedParties: string[];
  audience?: string;
}

export interface ClerkClientGateway {
  authenticateRequest(
    request: Request,
    options: ClerkAuthenticationOptions,
  ): Promise<{
    isAuthenticated: boolean;
    // Clerk's verified payload; its audience decides which channel may use it.
    toAuth(): { userId: string | null; sessionClaims?: unknown } | null;
  }>;
  users: { getUser(userId: string): Promise<ClerkUserProfile> };
}

function verifiedGateway(
  client: ClerkClientGateway,
  options: ClerkAuthenticationOptions,
  admits: (claims: unknown) => boolean,
): ClerkGateway {
  return {
    async authenticate(request) {
      const state = await client.authenticateRequest(request, options);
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
 * Whether verified claims name a resource audience in force. Without claims
 * to read, a resource audience in force is assumed: the web identity fails
 * closed.
 */
function namesResourceAudience(claims: unknown): boolean {
  const audiences = Object.values(configuredResourceAudiences()).filter(
    (audience) => audience !== undefined,
  );
  if (!audiences.length) return false;
  if (!claims || typeof claims !== 'object') return true;
  if (!('aud' in claims)) return false;
  const aud = claims.aud;
  const named: unknown[] = Array.isArray(aud) ? aud : [aud];
  return named.some((entry) =>
    audiences.some((audience) => entry === audience),
  );
}

/**
 * The ordinary web identity. A token minted for a resource audience, the
 * agent channel's (`AUDIT_AGENT_TOKEN_AUDIENCE`) or the Knowledge resource
 * reads' (`KNOWLEDGE_TOKEN_AUDIENCE`), is refused here whatever carries it (a
 * Bearer or bare Authorization header, or the session cookie): it serves only
 * that resource's routes, whose own gateway requires that audience.
 */
export function clerkGateway(
  client: ClerkClientGateway,
  webOrigin: string,
): ClerkGateway {
  return verifiedGateway(
    client,
    { authorizedParties: [webOrigin] },
    (claims) => !namesResourceAudience(claims),
  );
}

function namesOnlyRequestedResourceAudience(
  claims: unknown,
  requestedAudience: string,
  protectedAudiences: string[],
): boolean {
  if (!claims || typeof claims !== 'object' || !('aud' in claims)) return false;
  const audience = claims.aud;
  if (!Array.isArray(audience)) return audience === requestedAudience;
  const named: unknown[] = audience;
  return (
    named.every((item) => typeof item === 'string' && item.length > 0) &&
    named.includes(requestedAudience) &&
    !protectedAudiences.some(
      (protectedAudience) =>
        protectedAudience !== requestedAudience &&
        named.includes(protectedAudience),
    )
  );
}

interface ClerkGatewayConfiguration {
  client: ClerkClientGateway;
  webOrigin: string;
}

function productionClerk(): ClerkGatewayConfiguration {
  const { secretKey, publishableKey, webOrigin } = identityConfiguration();
  return {
    client: createClerkClient({ secretKey, publishableKey }),
    webOrigin,
  };
}

function productionGateway(): ClerkGateway {
  const { client, webOrigin } = productionClerk();
  return clerkGateway(client, webOrigin);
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

const RESOURCE_CLERK_CONFIGURATION = Symbol('RESOURCE_CLERK_CONFIGURATION');

@Injectable()
export class ClerkResourceIdentityAdapter {
  constructor(
    @Optional()
    @Inject(RESOURCE_CLERK_CONFIGURATION)
    private readonly configuration?: ClerkGatewayConfiguration,
  ) {}

  async verifyResourceIdentity(
    request: IdentityRequest,
    channel: ResourceChannel,
  ): Promise<ExternalPrincipal> {
    const audiences = configuredResourceAudiences();
    const audience = audiences[channel];
    if (!audience || audience.length > 2048) throw new UnauthorizedException();
    const authorization = request.get('authorization');
    if (!authorization || !/^Bearer [^\s]+$/u.test(authorization))
      throw new UnauthorizedException();

    const protectedAudiences = Object.values(audiences).filter(
      (value) => value !== undefined,
    );
    const { client, webOrigin } = this.configuration ?? productionClerk();
    const gateway = verifiedGateway(
      client,
      { authorizedParties: [webOrigin], audience },
      // Clerk skips the audience comparison when the claim is absent or empty.
      (claims) =>
        namesOnlyRequestedResourceAudience(
          claims,
          audience,
          protectedAudiences,
        ),
    );
    return new ClerkIdentityAdapter(gateway).verify(request);
  }
}
