import { randomBytes, timingSafeEqual } from 'node:crypto';
import { UnauthorizedException } from '@nestjs/common';
import type { ExternalPrincipal } from '../access/access.types.js';
import type {
  ExternalIdentityVerifier,
  IdentityRequest,
} from '../access/external-identity-verifier.js';
import type { IdentitySessionRevoker } from '../access/identity-session-revoker.js';

const handoffDurationMs = 120_000;

function matches(expected: string | undefined, provided: unknown): boolean {
  return (
    expected !== undefined &&
    typeof provided === 'string' &&
    /^[a-f0-9]{64}$/.test(provided) &&
    timingSafeEqual(Buffer.from(provided, 'hex'), Buffer.from(expected, 'hex'))
  );
}

export class DesktopIdentity
  implements ExternalIdentityVerifier, IdentitySessionRevoker
{
  private launchKey?: string;
  private token?: string;
  private expiresAt = Date.now() + handoffDurationMs;

  constructor(
    private readonly principal: ExternalPrincipal,
    launchKey: string,
  ) {
    if (!/^[a-f0-9]{64}$/.test(launchKey))
      throw new Error('Invalid desktop browser handoff.');
    this.launchKey = launchKey;
  }

  redeem(provided: unknown): string {
    if (Date.now() >= this.expiresAt || !matches(this.launchKey, provided)) {
      throw new UnauthorizedException();
    }
    this.launchKey = undefined;
    this.token ??= randomBytes(32).toString('hex');
    return this.token;
  }

  issueHandoff(): string {
    this.launchKey = randomBytes(32).toString('hex');
    this.expiresAt = Date.now() + handoffDurationMs;
    return this.launchKey;
  }

  async verify(request: IdentityRequest): Promise<ExternalPrincipal> {
    this.requireSession(request.get('authorization'));
    return this.principal;
  }

  signOut(authorization: string | undefined): void {
    this.requireSession(authorization);
    this.token = undefined;
  }

  async revoke(identity: { provider: string; subject: string }) {
    if (
      identity.provider !== this.principal.provider ||
      identity.subject !== this.principal.subject
    ) {
      return { status: 'retry_required' } as const;
    }
    this.token = undefined;
    return { status: 'complete' } as const;
  }

  private requireSession(authorization: string | undefined) {
    if (
      !authorization?.startsWith('Bearer ') ||
      !matches(this.token, authorization.slice(7))
    ) {
      throw new UnauthorizedException();
    }
  }
}
