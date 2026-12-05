import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import {
  requireBoundedIdempotencyKey,
  requireUuid,
} from '../access/access-command-validation.js';
import type { ActorContext } from '../access/access.types.js';
import { runClientReferenceTransaction } from '../client/client-reference-transaction.js';
import { SERVER_CLOCK, type ServerClock } from '../clock/server-clock.js';
import { commandFingerprint } from '../command/idempotent-command.js';
import { DatabaseContext } from '../database/database-context.js';
import {
  auditPieceReadings,
  auditReadingJobs,
  auditReadingStepReceipts,
} from '../database/schema/audit-assistance.js';
import {
  extractDocumentText,
  type TextExtraction,
} from '../document-text-extraction/index.js';
import type { DeclaredAgentLabels } from './audit-agent-identity.js';
import {
  AuditAgentScope,
  hidden,
  type SelectionScope,
} from './audit-agent-scope.js';
import { idempotencyConflict } from './audit-agent.service.js';
import {
  AuditDossierPieces,
  type DossierPiece,
  type DossierView,
  type PieceState,
} from './dossier-pieces.js';
import { AuditAgentInteractions, InteractionTrace } from './interactions.js';
import {
  PIECE_TIME_LIMIT_MS,
  READING_LEASE_MS,
  READING_STEP_BUDGET_MS,
} from './reading-time-bounds.js';

/** A piece is not started with less than this left of the step budget. */
const MINIMUM_PIECE_BUDGET_MS = 2_000;

type JobRow = typeof auditReadingJobs.$inferSelect;

export interface ReadingStepReceipt {
  processed: { pieceId: string; state: PieceState }[];
  remaining: number;
  dossierState: DossierView['dossierState'];
  counts: DossierView['counts'];
}

function busy(): ConflictException {
  return new ConflictException({
    code: 'busy',
    message: 'Another reading step holds this dossier; retry shortly.',
  });
}

function readingState(extraction: TextExtraction) {
  switch (extraction.state) {
    case 'complete':
      return 'readable' as const;
    case 'partial':
    case 'unreadable':
    case 'failed':
      return extraction.state;
  }
}

/** Bounded, leased, resumable reading of a selected dossier (PRD §6). */
@Injectable()
export class AuditReadingSteps {
  constructor(
    private readonly database: DatabaseContext,
    private readonly scope: AuditAgentScope,
    private readonly dossierPieces: AuditDossierPieces,
    private readonly interactions: AuditAgentInteractions,
    @Inject(SERVER_CLOCK) private readonly clock: ServerClock,
  ) {}

  private write<T>(work: () => Promise<T>) {
    return runClientReferenceTransaction({ database: this.database, work });
  }

  private async lockKey(actor: ActorContext, key: string) {
    const lockKey = JSON.stringify([
      'audit-reading-step',
      actor.workspaceId,
      actor.workspaceMembershipId,
      key,
    ]);
    await this.database.connection.execute(
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`,
    );
  }

  private async lockedJob(scope: SelectionScope): Promise<JobRow> {
    const now = this.clock.now();
    await this.database.connection
      .insert(auditReadingJobs)
      .values({
        id: randomUUID(),
        workspaceId: scope.selection.workspaceId,
        companyId: scope.companyId,
        projectId: scope.project.id,
        caseId: scope.caseRow.id,
        revision: 0,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing({
        target: [auditReadingJobs.companyId, auditReadingJobs.caseId],
      });
    const [job] = await this.database.connection
      .select()
      .from(auditReadingJobs)
      .where(
        and(
          eq(auditReadingJobs.workspaceId, scope.selection.workspaceId),
          eq(auditReadingJobs.companyId, scope.companyId),
          eq(auditReadingJobs.caseId, scope.caseRow.id),
        ),
      )
      .for('update');
    if (!job || job.projectId !== scope.project.id)
      throw new ConflictException('The reading job is unavailable.');
    return job;
  }

  private async receipt(actor: ActorContext, jobId: string, key: string) {
    const [row] = await this.database.connection
      .select()
      .from(auditReadingStepReceipts)
      .where(
        and(
          eq(auditReadingStepReceipts.jobId, jobId),
          eq(
            auditReadingStepReceipts.actorMembershipId,
            actor.workspaceMembershipId,
          ),
          eq(auditReadingStepReceipts.idempotencyKey, key),
        ),
      );
    return row;
  }

  step(
    actor: ActorContext,
    labels: DeclaredAgentLabels,
    selectionIdValue: unknown,
    body: unknown,
    keyValue: string | undefined,
  ) {
    const trace = new InteractionTrace(actor, 'read_pieces', labels);
    return this.interactions.traced(trace, () =>
      this.run(trace, selectionIdValue, body, keyValue),
    );
  }

  private async run(
    trace: InteractionTrace,
    selectionIdValue: unknown,
    body: unknown,
    keyValue: string | undefined,
  ): Promise<unknown> {
    const { actor } = trace;
    const started = performance.now();
    const selectionId = requireUuid(selectionIdValue);
    const key = requireBoundedIdempotencyKey(keyValue, 200);
    const maxPieces = stepSize(body);
    const fingerprint = commandFingerprint({
      operation: 'read_pieces',
      selectionId,
      maxPieces,
    });
    trace.targets = { selectionId };
    const leaseId = randomUUID();
    const mode = { lock: true, dossierWrite: true } as const;

    const first = await this.write(async () => {
      const scope = await this.scope.selectionWithinTransaction(
        actor,
        selectionId,
        mode,
      );
      trace.caseId = scope.caseRow.id;
      const job = await this.lockedJob(scope);
      trace.targets = { selectionId, jobId: job.id };
      await this.lockKey(actor, key);
      const stored = await this.receipt(actor, job.id, key);
      if (stored) {
        if (stored.fingerprint !== fingerprint) throw idempotencyConflict();
        trace.outcome = 'replayed';
        await this.interactions.recordWithinTransaction(trace, {
          companyId: scope.companyId,
        });
        return { kind: 'replay' as const, receipt: stored.receipt };
      }
      const now = this.clock.now();
      if (
        job.leaseId !== null &&
        job.leaseExpiresAt !== null &&
        job.leaseExpiresAt > now
      )
        throw busy();
      const view = await hidden(() =>
        this.dossierPieces.listWithinTransaction(actor, scope, true),
      );
      const pending = view.pieces
        .filter((piece) => piece.state === 'pending')
        .slice(0, maxPieces);
      const loaded: {
        piece: DossierPiece;
        bytes: Uint8Array;
        kind: 'pdf' | 'docx';
      }[] = [];
      for (const piece of pending)
        loaded.push({
          piece,
          ...(await hidden(() =>
            this.dossierPieces.bytesWithinTransaction(actor, scope, piece),
          )),
        });
      // An expired lease is taken over: reading is local and deterministic.
      await this.database.connection
        .update(auditReadingJobs)
        .set({
          leaseId: loaded.length ? leaseId : null,
          leaseExpiresAt: loaded.length
            ? new Date(now.getTime() + READING_LEASE_MS)
            : null,
          updatedAt: now,
        })
        .where(eq(auditReadingJobs.id, job.id));
      return { kind: 'new' as const, jobId: job.id, loaded };
    });
    if (first.kind === 'replay') return first.receipt;

    let completed = false;
    try {
      const results: { piece: DossierPiece; extraction: TextExtraction }[] = [];
      for (const { piece, bytes, kind } of first.loaded) {
        const remaining = started + READING_STEP_BUDGET_MS - performance.now();
        if (remaining < MINIMUM_PIECE_BUDGET_MS) break;
        const timeoutMs = Math.min(
          PIECE_TIME_LIMIT_MS,
          Math.floor(remaining - MINIMUM_PIECE_BUDGET_MS / 2),
        );
        const extraction = await extractDocumentText({
          bytes,
          kind,
          timeoutMs,
        });
        // Cut short by the step budget, not by the piece itself: stays pending.
        if (
          timeoutMs < PIECE_TIME_LIMIT_MS &&
          extraction.state === 'failed' &&
          extraction.issues.some((issue) => issue.code === 'time_limit')
        )
          break;
        results.push({ piece, extraction });
      }

      const response = await this.write(async () => {
        const scope = await this.scope.selectionWithinTransaction(
          actor,
          selectionId,
          mode,
        );
        const job = await this.lockedJob(scope);
        if (job.id !== first.jobId) throw busy();
        await this.lockKey(actor, key);
        const stored = await this.receipt(actor, job.id, key);
        if (stored) {
          if (stored.fingerprint !== fingerprint) throw idempotencyConflict();
          trace.outcome = 'replayed';
          await this.interactions.recordWithinTransaction(trace, {
            companyId: scope.companyId,
          });
          return stored.receipt;
        }
        const now = this.clock.now();
        const current = await hidden(() =>
          this.dossierPieces.listWithinTransaction(actor, scope, true),
        );
        const live = new Map(
          current.pieces.map((piece) => [piece.pieceId, piece]),
        );
        const processed: ReadingStepReceipt['processed'] = [];
        for (const { piece, extraction } of results) {
          const target = live.get(piece.pieceId);
          // A piece that changed or vanished meanwhile is not recorded.
          if (!target || target.source.kind === 'none') continue;
          const source = target.source;
          const state = readingState(extraction);
          await this.database.connection
            .insert(auditPieceReadings)
            .values({
              id: target.pieceId,
              workspaceId: actor.workspaceId,
              companyId: scope.companyId,
              projectId: scope.project.id,
              documentId: target.documentId,
              versionId: target.versionId,
              representationId:
                source.kind === 'pdf' ? source.representationId : null,
              docxSourceId: source.kind === 'docx' ? source.docxSourceId : null,
              sha256: source.sha256,
              parserVersion: extraction.parserVersion,
              state,
              unitsTotal: extraction.unitsTotal,
              unitsReadable: extraction.unitsReadable,
              issues: extraction.issues,
              passages: extraction.passages.map((passage) => ({
                locator: passage.locator,
                page: passage.page,
                text: passage.text,
                sha256: passage.sha256,
              })),
              readAt: now,
            })
            .onConflictDoNothing();
          processed.push({ pieceId: target.pieceId, state });
        }
        // Authority and locks are already held: the lighter read inventory suffices.
        const after = await this.dossierPieces.listWithinTransaction(
          actor,
          scope,
          false,
        );
        // Recorded readings win over this step's own view of a piece.
        for (const entry of processed) {
          const stored = after.pieces.find(
            (piece) => piece.pieceId === entry.pieceId,
          );
          if (stored) entry.state = stored.state;
        }
        const receipt: ReadingStepReceipt = {
          processed,
          remaining: after.counts.pending,
          dossierState: after.dossierState,
          counts: after.counts,
        };
        await this.database.connection
          .update(auditReadingJobs)
          .set({
            revision: job.revision + 1,
            updatedAt: now,
            ...(job.leaseId === leaseId
              ? { leaseId: null, leaseExpiresAt: null }
              : {}),
          })
          .where(eq(auditReadingJobs.id, job.id));
        await this.database.connection.insert(auditReadingStepReceipts).values({
          workspaceId: actor.workspaceId,
          companyId: scope.companyId,
          jobId: job.id,
          actorMembershipId: actor.workspaceMembershipId,
          idempotencyKey: key,
          fingerprint,
          receipt,
          recordedAt: now,
        });
        await this.interactions.recordWithinTransaction(trace, {
          companyId: scope.companyId,
        });
        return receipt;
      });
      completed = true;
      return response;
    } finally {
      if (!completed && first.loaded.length)
        await this.release(first.jobId, leaseId);
    }
  }

  /** Best-effort release of this step's own lease after a failure. */
  private async release(jobId: string, leaseId: string) {
    try {
      await this.database.transaction(() =>
        this.database.connection
          .update(auditReadingJobs)
          .set({ leaseId: null, leaseExpiresAt: null })
          .where(
            and(
              eq(auditReadingJobs.id, jobId),
              eq(auditReadingJobs.leaseId, leaseId),
            ),
          ),
      );
    } catch {
      // The lease expires by itself (READING_LEASE_MS).
    }
  }
}

function stepSize(body: unknown): number {
  if (!body || typeof body !== 'object' || Array.isArray(body))
    throw new BadRequestException('Invalid reading step.');
  const map = new Map(Object.entries(body));
  const maxPieces = map.get('maxPieces');
  if (
    map.size !== 1 ||
    typeof maxPieces !== 'number' ||
    !Number.isSafeInteger(maxPieces) ||
    maxPieces < 1 ||
    maxPieces > 5
  )
    throw new BadRequestException('maxPieces must be an integer from 1 to 5.');
  return maxPieces;
}
