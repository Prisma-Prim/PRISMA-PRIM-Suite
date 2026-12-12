import { Global, Module } from '@nestjs/common';
import { EXTERNAL_IDENTITY_VERIFIER } from '../access/external-identity-verifier.js';
import { IDENTITY_SESSION_REVOKER } from '../access/identity-session-revoker.js';
import { ClerkSessionRevocationAdapter } from './clerk-session-revocation.adapter.js';
import {
  ClerkIdentityAdapter,
  ClerkResourceIdentityAdapter,
} from './clerk-identity.adapter.js';
import { configuredResourceAudiences } from './identity-configuration.js';

@Global()
@Module({
  providers: [
    ClerkIdentityAdapter,
    ClerkResourceIdentityAdapter,
    ClerkSessionRevocationAdapter,
    {
      provide: IDENTITY_SESSION_REVOKER,
      useExisting: ClerkSessionRevocationAdapter,
    },
    { provide: EXTERNAL_IDENTITY_VERIFIER, useExisting: ClerkIdentityAdapter },
  ],
  exports: [
    ClerkResourceIdentityAdapter,
    EXTERNAL_IDENTITY_VERIFIER,
    IDENTITY_SESSION_REVOKER,
  ],
})
export class IdentityModule {
  constructor() {
    configuredResourceAudiences();
  }
}
