import { randomUUID } from 'node:crypto';
import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import type { ActorContext } from '../access/access.types.js';
import { SERVER_CLOCK, type ServerClock } from '../clock/server-clock.js';
import {
  advisoryTransactionLock,
  commandFingerprint,
} from '../command/idempotent-command.js';
import { DatabaseContext } from '../database/database-context.js';
import { auditPieceProvenanceDeclarations } from '../database/schema/audit-assistance.js';
import { DossierSourceAccess } from '../dossier-analysis/source-access.js';
import { idempotencyConflict } from './audit-agent.service.js';
import {
  AuditAgentScope,
  hidden,
  type CaseScope,
} from './audit-agent-scope.js';
import {
  AuditDossierPieces,
  pieceOrigin,
  provenanceTarget,
  type DossierPiece,
} from './dossier-pieces.js';
import {
  parseProvenanceCommand,
  type CasePieces,
  type PieceStanding,
  type ProvenanceDeclarationView,
  type ProvenanceReceipt,
} from './review-contract.js';
import { AuditAssistanceReceipts } from './review-receipts.js';
import { idempotencyKey, pathId, refused } from './review-http.js';

type DeclarationRow = typeof auditPieceProvenanceDeclarations.$inferSelect;

const DECLARATION_HISTORY_LIMIT = 20;

/** The exact piece identity a declaration names. */
function identityOf(input: {
  documentId: string;
  versionId: string;
  representationId: string | null;
  docxSourceId: string | null;
  sha256: string;
}): string {
  return JSON.stringify([
    input.documentId,
    input.versionId,
    input.representationId,
    input.docxSourceId,
    input.sha256,
  ]);
}

/** Provenance, origin and approval as the dossier listing states them; nothing is inferred. */
export function pieceStanding(piece: DossierPiece): PieceStanding {
  return {
    sha256: piece.sha256,
    provenance: piece.provenance,
    origin: pieceOrigin(piece.provenance),
    approval: piece.versionStatus,
  };
}

/** A visible dossier piece with its standing and attributed declarations, newest first. */
export interface StandingPiece {
  piece: DossierPiece;
  standing: PieceStanding;
  declarations: DeclarationRow[];
}

/**
 * Human provenance declarations of a Case's pieces (PRD §6.1, contract
 * addendum 2026-12-05) and the live standing of every visible piece.
 */
@Injectable()
export class AuditPieceProvenance {
  constructor(
    private readonly database: DatabaseContext,
    private readonly scope: AuditAgentScope,
    private readonly sources: DossierSourceAccess,
    private readonly pieces: AuditDossierPieces,
    private readonly receipts: AuditAssistanceReceipts,
    @Inject(SERVER_CLOCK) private readonly clock: ServerClock,
  ) {}

  /**
   * The Case's dossier pieces the actor may see now, by piece id. `lock`
   * keeps the grants that show them share-locked until the caller's
   * transaction ends, for a write that relies on them.
   */
  async visibleWithinTransaction(
    actor: ActorContext,
    scope: CaseScope,
    lock: boolean,
  ): Promise<Map<string, StandingPiece>> {
    return (await this.standingWithinTransaction(actor, scope, lock)).pieces;
  }

  /**
   * The visible pieces with their attributed declaration history, newest
   * first, and whether every citable piece is declared original.
   */
  private async standingWithinTransaction(
    actor: ActorContext,
    scope: CaseScope,
    lock: boolean,
  ): Promise<{
    pieces: Map<string, StandingPiece>;
    originalsEstablished: boolean;
  }> {
    const view = await hidden(() =>
      this.pieces.listUnder(actor, scope, lock ? 'locked-read' : 'read'),
    );
    const declarations = await this.database.connection
      .select()
      .from(auditPieceProvenanceDeclarations)
      .where(
        and(
          eq(auditPieceProvenanceDeclarations.workspaceId, actor.workspaceId),
          eq(auditPieceProvenanceDeclarations.companyId, scope.companyId),
          eq(auditPieceProvenanceDeclarations.caseId, scope.caseRow.id),
        ),
      )
      .orderBy(desc(auditPieceProvenanceDeclarations.sequence));
    const byIdentity = new Map<string, DeclarationRow[]>();
    for (const row of declarations) {
      const key = identityOf(row);
      byIdentity.set(key, [...(byIdentity.get(key) ?? []), row]);
    }
    const pieces = new Map<string, StandingPiece>();
    for (const piece of view.pieces) {
      const target = provenanceTarget(piece);
      pieces.set(piece.pieceId, {
        piece,
        standing: pieceStanding(piece),
        declarations: target ? (byIdentity.get(identityOf(target)) ?? []) : [],
      });
    }
    return { pieces, originalsEstablished: view.originalsEstablished };
  }

  casePieces(actor: ActorContext, caseIdValue: unknown): Promise<CasePieces> {
    const caseId = pathId(caseIdValue);
    return this.database.transaction(
      async () => {
        const scope = await this.scope.caseWithinTransaction(actor, caseId, {
          lock: false,
          dossierWrite: false,
        });
        const { pieces, originalsEstablished } =
          await this.standingWithinTransaction(actor, scope, false);
        const entries = [...pieces.values()];
        const person = await this.receipts.peopleWithinTransaction(
          actor,
          entries.flatMap((entry) =>
            entry.declarations
              .slice(0, DECLARATION_HISTORY_LIMIT)
              .map((row) => row.actorMembershipId),
          ),
        );
        return {
          caseId,
          originalsEstablished,
          canDeclare: await this.canDeclare(actor, scope),
          pieces: entries.map(({ piece, standing, declarations }) => ({
            pieceId: piece.pieceId,
            documentTitle: piece.documentTitle,
            category: piece.category,
            versionNumber: piece.versionNumber,
            kind: piece.source.kind === 'none' ? null : piece.source.kind,
            state: piece.state,
            unitsTotal: piece.reading?.unitsTotal ?? 0,
            unitsReadable: piece.reading?.unitsReadable ?? 0,
            ...standing,
            declarations: declarations
              .slice(0, DECLARATION_HISTORY_LIMIT)
              .map((row): ProvenanceDeclarationView => ({
                declarationId: row.id,
                kind: row.kind,
                originalSha256: row.originalSha256,
                note: row.note,
                actor: person(row.actorMembershipId),
                recordedAt: row.recordedAt.toISOString(),
              })),
          })),
        };
      },
      { isolationLevel: 'repeatable read' },
    );
  }

  private async canDeclare(actor: ActorContext, scope: CaseScope) {
    try {
      await this.sources.project(actor, scope.project.id, true);
      return true;
    } catch (error) {
      if (
        error instanceof ForbiddenException ||
        error instanceof NotFoundException
      )
        return false;
      throw error;
    }
  }

  declare(
    actor: ActorContext,
    input: {
      caseId: unknown;
      pieceId: unknown;
      body: unknown;
      key: string | undefined;
    },
  ): Promise<ProvenanceReceipt> {
    const caseId = pathId(input.caseId);
    const pieceId = pathId(input.pieceId);
    const key = idempotencyKey(input.key);
    const command = parseProvenanceCommand(input.body);
    if (command === null)
      throw refused(
        'invalid_provenance',
        'The declaration is not well formed; a technical copy states its reason.',
      );
    const fingerprint = commandFingerprint({
      operation: 'piece.provenance_declared',
      caseId,
      pieceId,
      command,
    });
    return this.database.transaction(async () => {
      const scope = await this.scope.caseWithinTransaction(actor, caseId, {
        lock: true,
        dossierWrite: true,
      });
      const lockKey = JSON.stringify([
        'audit-piece-provenance',
        actor.workspaceId,
        actor.workspaceMembershipId,
        key,
      ]);
      await this.database.connection.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`,
      );
      const [existing] = await this.database.connection
        .select()
        .from(auditPieceProvenanceDeclarations)
        .where(
          and(
            eq(auditPieceProvenanceDeclarations.workspaceId, actor.workspaceId),
            eq(
              auditPieceProvenanceDeclarations.actorMembershipId,
              actor.workspaceMembershipId,
            ),
            eq(auditPieceProvenanceDeclarations.idempotencyKey, key),
          ),
        );
      if (existing) {
        if (
          existing.fingerprint !== fingerprint ||
          existing.companyId !== scope.companyId ||
          existing.caseId !== caseId
        )
          throw idempotencyConflict();
        // The stored receipt only while the member still sees the piece, as a
        // fresh declaration needs; otherwise the refusal a fresh one gets.
        await hidden(() =>
          this.pieces.pieceWithinTransaction(actor, scope, pieceId, true),
        );
        return { pieceId, provenance: existing.kind };
      }
      // Declarations of one piece commit one after another, so the latest
      // recorded is always the last one committed.
      await advisoryTransactionLock(this.database.connection, [
        'audit-piece-provenance-target',
        actor.workspaceId,
        scope.companyId,
        caseId,
        pieceId,
      ]);
      const piece = await hidden(() =>
        this.pieces.pieceWithinTransaction(actor, scope, pieceId, true),
      );
      const identity = provenanceTarget(piece);
      if (identity === null)
        throw refused(
          'piece_not_declarable',
          'No preserved bytes back this piece; upload it first.',
        );
      await this.database.connection
        .insert(auditPieceProvenanceDeclarations)
        .values({
          id: randomUUID(),
          workspaceId: actor.workspaceId,
          companyId: scope.companyId,
          projectId: scope.project.id,
          caseId,
          ...identity,
          kind: command.kind,
          originalSha256: command.originalSha256,
          note: command.note,
          actorMembershipId: actor.workspaceMembershipId,
          idempotencyKey: key,
          fingerprint,
          recordedAt: this.clock.now(),
        });
      return { pieceId, provenance: command.kind };
    });
  }
}
