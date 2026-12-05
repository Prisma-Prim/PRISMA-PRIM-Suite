import {
  Injectable,
  ServiceUnavailableException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { AccessService } from '../access/access.service.js';
import type { ActorContextRequest } from '../access/actor-context.adapter.js';
import type { ExternalPrincipal } from '../access/access.types.js';
import type { IdentityRequest } from '../access/external-identity-verifier.js';
import { VerifiedPrincipalAdapter } from '../access/verified-principal.adapter.js';
import { ClerkResourceIdentityAdapter } from '../identity/clerk-identity.adapter.js';

/** Versioned capability registration; no environment setting grants business authority. */
export const AUDIT_AGENT_CAPABILITY = {
  id: 'audit-agent.assistance',
  version: 'audit-agent/v1',
  purpose: 'agent-assisted certification audit drafting',
  owner: 'Product and Knowledge',
  outputs:
    'authorized dossier readings, cited candidates and validated draft proposals; never a native record',
  recipients: 'operator-selected MCP agent client',
  controls:
    'explicit Case selection, live native authority, bounded leased reading and PRISMA-owned validation',
  productionDefault: 'disabled',
} as const;

export function requireAuditAgentCapability(): void {
  if (process.env.AUDIT_AGENT_ENABLED !== 'true')
    throw new ServiceUnavailableException('The audit agent is unavailable.');
}

@Injectable()
export class AuditAgentIdentityVerifier {
  constructor(private readonly identity: ClerkResourceIdentityAdapter) {}

  verify(request: IdentityRequest): Promise<ExternalPrincipal> {
    return this.identity.verifyResourceIdentity(request, 'audit-agent');
  }
}

/** Declared, non-authoritative agent labels; anything outside the closed form is ignored. */
export interface DeclaredAgentLabels {
  client: string | null;
  model: string | null;
}

const LABEL = /^[A-Za-z0-9._:/-]{1,64}$/u;

export function declaredLabel(value: string | undefined): string | null {
  return value !== undefined && LABEL.test(value) ? value : null;
}

export interface AuditAgentRequest extends ActorContextRequest {
  declaredAgentLabels?: DeclaredAgentLabels;
}

@Injectable()
export class AuditAgentActorGuard implements CanActivate {
  constructor(
    private readonly identity: AuditAgentIdentityVerifier,
    private readonly access: AccessService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    requireAuditAgentCapability();
    const request = context.switchToHttp().getRequest<AuditAgentRequest>();
    // The narrowly gated deterministic test/demo identity is reused as is; in
    // production this always calls the agent-audience cryptographic verifier.
    const principal = await new VerifiedPrincipalAdapter(this.identity).resolve(
      request,
    );
    request.actorContext = await this.access.resolveActor(principal, {
      workspaceId: request.header('x-workspace-context-id'),
      companyId: request.header('x-company-context-id'),
    });
    request.declaredAgentLabels = {
      client: declaredLabel(request.header('x-agent-client')),
      model: declaredLabel(request.header('x-agent-model')),
    };
    return true;
  }
}

export function requireDeclaredLabels(
  request: AuditAgentRequest,
): DeclaredAgentLabels {
  return request.declaredAgentLabels ?? { client: null, model: null };
}
