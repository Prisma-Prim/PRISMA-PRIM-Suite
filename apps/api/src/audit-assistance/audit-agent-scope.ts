import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import type { ActorContext } from '../access/access.types.js';
import { CompanyContextAuthorization } from '../access/company-context-authorization.js';
import { SERVER_CLOCK, type ServerClock } from '../clock/server-clock.js';
import { DatabaseContext } from '../database/database-context.js';
import { auditAgentSelections } from '../database/schema/audit-assistance.js';
import { certificationCases } from '../database/schema/certification.js';
import { DossierSourceAccess } from '../dossier-analysis/source-access.js';

export type SelectionRow = typeof auditAgentSelections.$inferSelect;
export type CaseRow = typeof certificationCases.$inferSelect;

/** The live, authorized scope of one agent operation on one selected Case. */
export interface CaseScope {
  companyId: string;
  caseRow: CaseRow;
  project: { id: string; title: string; clientAccountId: string };
}

export interface SelectionScope extends CaseScope {
  selection: SelectionRow;
}

export interface ScopeMode {
  /** Share-lock the grants the operation relies on until its transaction ends. */
  lock: boolean;
  /** Dossier Analysis write authority (reading steps) instead of read authority. */
  dossierWrite: boolean;
}

/**
 * The actor's own selection of this Company has expired. Only its owner can
 * name it, so saying so reveals nothing; the answer says how to go on.
 */
export function selectionExpired(): ConflictException {
  return new ConflictException({
    code: 'selection_expired',
    message: 'The dossier selection expired.',
    next: 'Select the dossier again (select_audit_dossier, POST /api/audit-agent/selections) with a new idempotencyKey, then use the new selectionId.',
  });
}

/** Hidden and missing objects are refused identically. */
export async function hidden<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof ForbiddenException) throw new NotFoundException();
    throw error;
  }
}

/**
 * Live authority of the agent channel, rechecked in the caller's transaction:
 * `certification.read` on the Case, Project visibility and Dossier Analysis
 * authority on its Project (agent audit assistance PRD §5).
 */
@Injectable()
export class AuditAgentScope {
  constructor(
    private readonly database: DatabaseContext,
    private readonly authorization: CompanyContextAuthorization,
    private readonly sources: DossierSourceAccess,
    @Inject(SERVER_CLOCK) private readonly clock: ServerClock,
  ) {}

  /** Certification reader authority and Project read in the same Company. */
  async requireReader(actor: ActorContext, lock: boolean): Promise<string> {
    const { companyId } = await this.authorization.requirePermissions(actor, {
      permissions: ['certification.read'],
      lock,
    });
    const project = await this.authorization.requirePermissions(actor, {
      permissions: ['project.read'],
      lock,
      prerequisites: [
        { permissions: ['client.read'], workspaceAlternative: 'client.manage' },
      ],
    });
    if (project.companyId !== companyId) throw new ForbiddenException();
    return companyId;
  }

  /** One Case of the actor's Company, with live Project and Dossier Analysis authority. */
  async caseWithinTransaction(
    actor: ActorContext,
    caseId: string,
    mode: ScopeMode,
  ): Promise<CaseScope> {
    return hidden(async () => {
      const companyId = await this.requireReader(actor, mode.lock);
      const query = this.database.connection
        .select()
        .from(certificationCases)
        .where(
          and(
            eq(certificationCases.workspaceId, actor.workspaceId),
            eq(certificationCases.companyId, companyId),
            eq(certificationCases.id, caseId),
          ),
        );
      const [caseRow] = await (mode.lock ? query.for('share') : query);
      if (!caseRow) throw new NotFoundException();
      const access = mode.dossierWrite
        ? 'write'
        : mode.lock
          ? 'locked-read'
          : 'read';
      const project = await this.sources.projectUnder(
        actor,
        caseRow.projectId,
        access,
      );
      if (project.companyId !== companyId || project.id !== caseRow.projectId)
        throw new NotFoundException();
      return {
        companyId,
        caseRow,
        project: {
          id: project.id,
          title: project.title,
          clientAccountId: project.clientAccountId,
        },
      };
    });
  }

  /** Whether a selection can no longer be used or replayed. */
  expired(selection: Pick<SelectionRow, 'expiresAt'>): boolean {
    return selection.expiresAt.getTime() <= this.clock.now().getTime();
  }

  /** The actor's own unexpired selection and its live Case scope. */
  async selectionWithinTransaction(
    actor: ActorContext,
    selectionId: string,
    mode: ScopeMode,
  ): Promise<SelectionScope> {
    return hidden(async () => {
      const companyId = await this.requireReader(actor, mode.lock);
      const [selection] = await this.database.connection
        .select()
        .from(auditAgentSelections)
        .where(
          and(
            eq(auditAgentSelections.workspaceId, actor.workspaceId),
            eq(auditAgentSelections.companyId, companyId),
            eq(
              auditAgentSelections.actorMembershipId,
              actor.workspaceMembershipId,
            ),
            eq(auditAgentSelections.id, selectionId),
          ),
        );
      if (!selection) throw new NotFoundException();
      if (this.expired(selection)) throw selectionExpired();
      const scope = await this.caseWithinTransaction(
        actor,
        selection.caseId,
        mode,
      );
      if (scope.caseRow.projectId !== selection.projectId)
        throw new NotFoundException();
      return { ...scope, selection };
    });
  }
}
