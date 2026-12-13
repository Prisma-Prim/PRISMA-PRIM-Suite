import { UnauthorizedException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { DesktopIdentity } from './desktop-identity.js';

const principal = {
  provider: 'desktop',
  subject: 'desktop-user',
  displayName: 'Local user',
  email: 'local@prisma.invalid',
};
const launchKey = 'a'.repeat(64);

const request = (authorization?: string) => ({
  protocol: 'http',
  originalUrl: '/api/access/current-actor',
  method: 'GET',
  headers: { 'x-test-external-subject': principal.subject },
  get: (name: string) => (name === 'authorization' ? authorization : undefined),
});

describe('Desktop identity', () => {
  it('requires the single-use browser handoff and ignores supplied profile headers', async () => {
    const identity = new DesktopIdentity(principal, launchKey);

    await expect(identity.verify(request())).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(() => identity.redeem('b'.repeat(64))).toThrow(
      UnauthorizedException,
    );
    const token = identity.redeem(launchKey);
    expect(token).not.toEqual(launchKey);
    expect(() => identity.redeem(launchKey)).toThrow(UnauthorizedException);
    await expect(
      identity.verify(request(`Bearer ${launchKey}`)),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(identity.verify(request(`Bearer ${token}`))).resolves.toEqual(
      principal,
    );

    identity.signOut(`Bearer ${token}`);
    await expect(
      identity.verify(request(`Bearer ${token}`)),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
