import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { DrizzleQueryError, and, eq, sql } from 'drizzle-orm';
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
import type { TextExtraction } from '../document-text-extraction/index.js';
import { DOSSIER_LIMITS } from '../dossier-analysis/source-limits.js';
import type { DeclaredAgentLabels } from './audit-agent-identity.js';
import {
  AuditAgentScope,
  hidden,
  type SelectionScope,
} from './audit-agent-scope.js';
import { idempotencyConflict } from './audit-agent.service.js';
import {
  AuditDossierPieces,
  PIECE_STATES,
  STATE_LISTING,
  pieceReason,
  type DossierPiece,
  type PieceBytes,
  type DossierView,
  type PieceState,
} from './dossier-pieces.js';
import { AuditAgentInteractions, InteractionTrace } from './interactions.js';
import { READING_RUNTIME, type ReadingRuntime } from './reading-runtime.js';
import {
  PIECE_TIME_LIMIT_MS,
  READING_LEASE_MS,
  READING_STEP_BUDGET_MS,
  STEP_OPENING_LOCK_WAIT_MS,
  busyRetryAfterSeconds,
} from './reading-time-bounds.js';

type JobRow = typeof auditReadingJobs.$inferSelect;

export interface ReadingStepReceipt {
  /**
   * Each piece the step read, with its recorded state, blocking reason, the
   * readings it has had and how many more a later step may start.
   */
  processed: {
    pieceId: string;
    state: PieceState;
    reason: string | null;
    attemptsUsed: number;
    attemptsLeft: number;
  }[];
  /** Pieces a later step still reads, including eligible retries. */
  remaining: number;
  dossierState: DossierView['dossierState'];
  counts: DossierView['counts'];
  /** The step stopped starting pieces because its time budget was used. */
  timeBudgetReached: boolean;
  /** Another step, with a new idempotency key, or nothing left to read. */
  nextAction: 'continue_reading' | 'reading_finished';
}

function stepProgress({
  toRead: remaining,
  dossierState,
  counts,
}: DossierView): Pick<
  ReadingStepReceipt,
  'remaining' | 'dossierState' | 'counts' | 'nextAction'
> {
  return {
    remaining,
    dossierState,
    counts,
    nextAction: remaining > 0 ? 'continue_reading' : 'reading_finished',
  };
}

function visibleReceipt(
  stored: unknown,
  view: DossierView,
): ReadingStepReceipt {
  if (
    typeof stored !== 'object' ||
    stored === null ||
    !('processed' in stored) ||
    !Array.isArray(stored.processed) ||
    !('timeBudgetReached' in stored) ||
    typeof stored.timeBudgetReached !== 'boolean'
  )
    throw new InternalServerErrorException();

  const visible = new Set(view.pieces.map((piece) => piece.pieceId));
  const entries: unknown[] = stored.processed;
  const processed: ReadingStepReceipt['processed'] = [];
  for (const entry of entries) {
    if (
      typeof entry !== 'object' ||
      entry === null ||
      !('pieceId' in entry) ||
      typeof entry.pieceId !== 'string'
    )
      throw new InternalServerErrorException();
    if (!visible.has(entry.pieceId)) continue;
    if (
      !('state' in entry) ||
      !('reason' in entry) ||
      (entry.reason !== null && typeof entry.reason !== 'string') ||
      !('attemptsUsed' in entry) ||
      typeof entry.attemptsUsed !== 'number' ||
      !('attemptsLeft' in entry) ||
      typeof entry.attemptsLeft !== 'number'
    )
      throw new InternalServerErrorException();
    const state = PIECE_STATES.find((state) => state === entry.state);
    if (!state) throw new InternalServerErrorException();
    processed.push({
      pieceId: entry.pieceId,
      state,
      reason: entry.reason,
      attemptsUsed: entry.attemptsUsed,
      attemptsLeft: entry.attemptsLeft,
    });
  }
  return {
    processed,
    ...stepProgress(view),
    timeBudgetReached: stored.timeBudgetReached,
  };
}

/**
 * Another step holds the dossier. `retryAfterSeconds` says when the same
 * call, with the same idempotency key, returns that step's stored result or
 * starts the next step.
 */
function busy(retryAfterSeconds: number): ConflictException {
  return new ConflictException({
    code: 'busy',
    message: `Another reading step holds this dossier; retry with the same idempotency key in ${retryAfterSeconds} seconds.`,
    retryAfterSeconds,
  });
}

/** `lock_timeout` ran out while waiting for a lock. */
const LOCK_NOT_AVAILABLE = '55P03';

/** The SQLSTATE of a PostgreSQL error, through Drizzle's wrapper. */
function postgresCode(error: unknown): string | null {
  const cause = error instanceof DrizzleQueryError ? error.cause : error;
  return typeof cause === 'object' &&
    cause !== null &&
    'code' in cause &&
    typeof cause.code === 'string'
    ? cause.code
    : null;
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

/** The blocking reason of a piece whose extracted content the database refused. */
const NOT_STORABLE = 'text_not_storable';

/** The failed reading of a piece whose preserved bytes are missing or damaged. */
function unavailableSource(parserVersion: string): TextExtraction {
  return {
    state: 'failed',
    parserVersion,
    passages: [],
    issues: [{ code: 'source_unavailable', locator: null }],
    unitsTotal: 0,
    unitsReadable: 0,
  };
}

/**
 * PostgreSQL refused the values themselves: a data exception (class 22, such
 * as U+0000 in `jsonb`), a check violation or a program limit. Storing the
 * same reading again would fail the same way, unlike a lock or connection
 * error, which leaves the step to be retried.
 */
function refusedValues(error: unknown): boolean {
  const code = postgresCode(error);
  return (
    code !== null &&
    (code.startsWith('22') || code === '23514' || code.startsWith('54'))
  );
}

/** A step reads pending pieces before retrying eligible failed readings. */
function toRead(view: DossierView, maxPieces: number): DossierPiece[] {
  const queue = [
    ...view.pieces.filter(
      (piece) => piece.reading === null && piece.attemptsLeft > 0,
    ),
    ...view.pieces.filter(
      (piece) => piece.reading !== null && piece.attemptsLeft > 0,
    ),
  ];
  // Both source sizes are immutable. Select the prefix before fetching bytes
  // so a piece deferred to the next step never enters this step's buffers.
  const selected: DossierPiece[] = [];
  let bytes = 0;
  for (const piece of queue) {
    if (piece.source.kind === 'none') continue;
    if (bytes + piece.source.size > DOSSIER_LIMITS.batchBytes) break;
    selected.push(piece);
    bytes += piece.source.size;
    if (selected.length === maxPieces) break;
  }
  return selected;
}

type LoadedPiece = { piece: DossierPiece; bytes: PieceBytes };

/** Bounded, leased, resumable reading of a selected dossier (PRD §6). */
@Injectable()
export class AuditReadingSteps {
  constructor(
    private readonly database: DatabaseContext,
    private readonly scope: AuditAgentScope,
    private readonly dossierPieces: AuditDossierPieces,
    private readonly interactions: AuditAgentInteractions,
    @Inject(SERVER_CLOCK) private readonly clock: ServerClock,
    @Inject(READING_RUNTIME) private readonly runtime: ReadingRuntime,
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

  private async replayWithinTransaction(
    trace: InteractionTrace,
    scope: SelectionScope,
    storedReceipt: unknown,
  ) {
    const current = await hidden(() =>
      this.dossierPieces.listWithinTransaction(
        trace.actor,
        scope,
        true,
        STATE_LISTING,
      ),
    );
    const receipt = visibleReceipt(storedReceipt, current);
    trace.outcome = 'replayed';
    await this.interactions.recordWithinTransaction(trace, {
      companyId: scope.companyId,
    });
    return receipt;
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
      // Opening never waits long behind another step: it answers busy instead.
      await this.database.connection.execute(
        sql`SELECT set_config('lock_timeout', ${`${STEP_OPENING_LOCK_WAIT_MS}ms`}, true)`,
      );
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
        const receipt = await this.replayWithinTransaction(
          trace,
          scope,
          stored.receipt,
        );
        return { kind: 'replay' as const, receipt };
      }
      const now = this.clock.now();
      if (
        job.leaseId !== null &&
        job.leaseExpiresAt !== null &&
        job.leaseExpiresAt > now
      )
        throw busy(
          busyRetryAfterSeconds({ now, leaseExpiresAt: job.leaseExpiresAt }),
        );
      // The states alone, unlocked: only the pieces this step reads are then
      // rechecked and locked, as their bytes are loaded.
      const light = await hidden(() =>
        this.dossierPieces.listWithinTransaction(
          actor,
          scope,
          false,
          STATE_LISTING,
        ),
      );
      let loaded = await this.loadBytes(actor, scope, toRead(light, maxPieces));
      if (loaded === null) {
        // A revocation the unlocked listing missed: list with every piece locked.
        const locked = await hidden(() =>
          this.dossierPieces.listWithinTransaction(
            actor,
            scope,
            true,
            STATE_LISTING,
          ),
        );
        loaded = await this.loadBytes(actor, scope, toRead(locked, maxPieces));
        if (loaded === null) throw new NotFoundException();
      }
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
    }).catch((error: unknown) => {
      if (postgresCode(error) === LOCK_NOT_AVAILABLE)
        throw busy(
          busyRetryAfterSeconds({
            now: this.clock.now(),
            leaseExpiresAt: null,
          }),
        );
      throw error;
    });
    if (first.kind === 'replay') return first.receipt;

    let completed = false;
    try {
      const { results, timeBudgetReached } = await this.extract(first.loaded);

      const response = await this.write(async () => {
        const scope = await this.scope.selectionWithinTransaction(
          actor,
          selectionId,
          mode,
        );
        const job = await this.lockedJob(scope);
        if (job.id !== first.jobId)
          throw busy(
            busyRetryAfterSeconds({
              now: this.clock.now(),
              leaseExpiresAt: null,
            }),
          );
        await this.lockKey(actor, key);
        const stored = await this.receipt(actor, job.id, key);
        if (stored) {
          if (stored.fingerprint !== fingerprint) throw idempotencyConflict();
          return this.replayWithinTransaction(trace, scope, stored.receipt);
        }
        const now = this.clock.now();
        const current = await hidden(() =>
          this.dossierPieces.listWithinTransaction(
            actor,
            scope,
            false,
            STATE_LISTING,
          ),
        );
        const live = new Map(
          current.pieces.map((piece) => [piece.pieceId, piece]),
        );
        // A piece that changed or vanished meanwhile, or a reading by another
        // parser version than the dossier's, is not recorded.
        const recordable = results.flatMap(({ piece, extraction }) => {
          const target = live.get(piece.pieceId);
          return target &&
            extraction.parserVersion === this.runtime.parserVersion()
            ? [{ piece, extraction, target }]
            : [];
        });
        // Only the pieces recorded are rechecked, with locks: one hidden
        // meanwhile is left out.
        const readable = await this.dossierPieces.lockReadableWithinTransaction(
          actor,
          scope,
          recordable.map(({ target }) => target),
        );
        const recorded: string[] = [];
        for (const { piece, extraction, target } of recordable) {
          if (
            !readable.has(target.pieceId) ||
            target.source.kind === 'none' ||
            target.readingId === null
          )
            continue;
          const source = target.source;
          // A retry rewrites the failed reading it started from, if still current.
          const previous = piece.reading?.attempts ?? null;
          const reading = {
            id: target.readingId,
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
            unitsTotal: extraction.unitsTotal,
            readAt: now,
            attempts: (previous ?? 0) + 1,
          };
          recorded.push(target.pieceId);
          const stored = await this.storeReading(
            {
              ...reading,
              state: readingState(extraction),
              unitsReadable: extraction.unitsReadable,
              issues: extraction.issues,
              passages: extraction.passages.map((passage) => ({
                locator: passage.locator,
                page: passage.page,
                text: passage.text,
                sha256: passage.sha256,
              })),
            },
            previous,
          );
          // Recorded as a visible blocker, so the piece is never pending again.
          if (!stored)
            await this.writeReading(
              {
                ...reading,
                state: 'failed',
                unitsReadable: 0,
                issues: [{ code: NOT_STORABLE, locator: null }],
                passages: [],
              },
              previous,
            );
        }
        // Only the pieces recorded changed in this transaction.
        const after = await this.dossierPieces.withReadingsWithinTransaction(
          actor,
          scope,
          current,
          new Set(recorded),
        );
        // Recorded readings, possibly another step's, win over this step's view.
        const pieces = new Map(
          after.pieces.map((piece) => [piece.pieceId, piece]),
        );
        const processed = recorded.flatMap((pieceId) => {
          const piece = pieces.get(pieceId);
          return piece
            ? [
                {
                  pieceId,
                  state: piece.state,
                  reason: pieceReason(piece),
                  attemptsUsed: piece.attemptsUsed,
                  attemptsLeft: piece.attemptsLeft,
                },
              ]
            : [];
        });
        const receipt: ReadingStepReceipt = {
          processed,
          ...stepProgress(after),
          timeBudgetReached,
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

  /**
   * The verified bytes of these pieces, each rechecked and locked; null when
   * one is hidden, which only a listing with every piece locked settles.
   */
  private async loadBytes(
    actor: ActorContext,
    scope: SelectionScope,
    pieces: readonly DossierPiece[],
  ): Promise<LoadedPiece[] | null> {
    const loaded: LoadedPiece[] = [];
    for (const piece of pieces)
      try {
        loaded.push({
          piece,
          bytes: await hidden(() =>
            this.dossierPieces.bytesWithinTransaction(actor, scope, piece),
          ),
        });
      } catch (error) {
        if (error instanceof NotFoundException) return null;
        throw error;
      }
    return loaded;
  }

  /**
   * Extracts the loaded pieces in turn within the step's budget, through one
   * extraction session the step closes before it records anything.
   */
  private async extract(loaded: readonly LoadedPiece[]) {
    // The budget counts extraction only, from when the pieces are loaded.
    const budgetStarted = this.runtime.now();
    let timeBudgetReached = false;
    const results: { piece: DossierPiece; extraction: TextExtraction }[] = [];
    const session = this.runtime.session();
    try {
      for (const { piece, bytes } of loaded) {
        // Damaged bytes are recorded as such, without an extraction.
        if (!bytes.available) {
          results.push({
            piece,
            extraction: unavailableSource(this.runtime.parserVersion()),
          });
          continue;
        }
        // A piece starts only with its whole time limit left in the budget, so
        // a `time_limit` is always the piece's own; the first always starts.
        if (
          this.runtime.now() - budgetStarted + PIECE_TIME_LIMIT_MS >
          READING_STEP_BUDGET_MS
        ) {
          timeBudgetReached = true;
          break;
        }
        results.push({
          piece,
          extraction: await session.extract({
            bytes: bytes.bytes,
            kind: bytes.kind,
            timeoutMs: PIECE_TIME_LIMIT_MS,
          }),
        });
      }
    } finally {
      await session.close();
    }
    return { results, timeBudgetReached };
  }

  /**
   * A piece's first reading, or the retry of the failed reading made at
   * attempt `previous`. A reading recorded meanwhile by another step wins.
   */
  private async writeReading(
    reading: typeof auditPieceReadings.$inferInsert,
    previous: number | null,
  ) {
    const connection = this.database.connection;
    if (previous === null) {
      await connection
        .insert(auditPieceReadings)
        .values(reading)
        .onConflictDoNothing();
      return;
    }
    // The only rewrite the table's trigger permits: same identity, next attempt.
    await connection
      .update(auditPieceReadings)
      .set({
        state: reading.state,
        unitsTotal: reading.unitsTotal,
        unitsReadable: reading.unitsReadable,
        issues: reading.issues,
        passages: reading.passages,
        readAt: reading.readAt,
        attempts: reading.attempts,
      })
      .where(
        and(
          eq(auditPieceReadings.id, reading.id),
          eq(auditPieceReadings.state, 'failed'),
          eq(auditPieceReadings.attempts, previous),
        ),
      );
  }

  /**
   * Stores one piece's reading behind a savepoint of the step's transaction.
   * False when PostgreSQL refuses the extracted content itself: the savepoint
   * is rolled back, so the step's other pieces and its receipt still commit.
   */
  private async storeReading(
    reading: typeof auditPieceReadings.$inferInsert,
    previous: number | null,
  ): Promise<boolean> {
    const connection = this.database.connection;
    await connection.execute(sql`SAVEPOINT audit_piece_reading`);
    try {
      await this.writeReading(reading, previous);
    } catch (error) {
      if (!refusedValues(error)) throw error;
      await connection.execute(sql`ROLLBACK TO SAVEPOINT audit_piece_reading`);
      return false;
    }
    await connection.execute(sql`RELEASE SAVEPOINT audit_piece_reading`);
    return true;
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
