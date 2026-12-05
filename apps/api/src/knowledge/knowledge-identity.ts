import {
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { AccessService } from '../access/access.service.js';
import type { ActorContextRequest } from '../access/actor-context.adapter.js';
import type { ExternalPrincipal } from '../access/access.types.js';
import type { IdentityRequest } from '../access/external-identity-verifier.js';
import { VerifiedPrincipalAdapter } from '../access/verified-principal.adapter.js';
import { ClerkResourceIdentityAdapter } from '../identity/clerk-identity.adapter.js';

@Injectable()
export class KnowledgeIdentityVerifier {
  constructor(private readonly identity: ClerkResourceIdentityAdapter) {}

  verify(request: IdentityRequest): Promise<ExternalPrincipal> {
    return this.identity.verifyResourceIdentity(request, 'knowledge');
  }
}

@Injectable()
export class KnowledgeActorGuard implements CanActivate {
  constructor(
    private readonly identity: KnowledgeIdentityVerifier,
    private readonly access: AccessService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<ActorContextRequest>();
    // Reuse the existing narrowly gated deterministic test/demo identity path.
    // In production this always calls the resource-specific cryptographic verifier.
    const principal = await new VerifiedPrincipalAdapter(this.identity).resolve(
      request,
    );
    request.actorContext = await this.access.resolveActor(principal, {
      workspaceId: request.header('x-workspace-context-id'),
      companyId: request.header('x-company-context-id'),
    });
    return true;
  }
}
