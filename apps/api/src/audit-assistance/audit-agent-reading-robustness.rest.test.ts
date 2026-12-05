import { createHash, randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pdfWithNulGlyph } from '../document-text-extraction/hostile-text.test-support.js';
import {
  DOCUMENT_TEXT_MAX_PASSAGES_JSON_BYTES,
  DOCUMENT_TEXT_PARSER_VERSION,
  extractDocumentText,
  passagesJsonBytes,
  type TextExtraction,
} from '../document-text-extraction/index.js';
import {
  CERTIFICATION_OWNER,
  fictionalDocx,
  fictionalPdf,
  json,
  openCoverageWorld,
  record,
  rows,
  text,
  until,
  type CoverageWorld,
} from './audit-agent-coverage.test-support.js';
import type { ReadingRuntime } from './reading-runtime.js';
import {
  PIECE_TIME_LIMIT_MS,
  READING_LEASE_MS,
  READING_STEP_BUDGET_MS,
  STEP_OPENING_LOCK_WAIT_MS,
  STEP_TRANSACTION_ALLOWANCE_MS,
} from './reading-time-bounds.js';

/**
 * A slow or failing piece degrades into saved, resumable reading progress and
 * never blocks the rest of its dossier (agent audit assistance PRD §6),
 * through the real API on PostgreSQL.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000002701';
const REGISTER_ROWS = 25_000;

/** The sha256 of a piece's bytes, which scripts its extraction. */
function bytesKey(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** A complete one-page reading of this text, as a parser could return it. */
function scriptedReading(passage: string): TextExtraction {
  return {
    state: 'complete',
    parserVersion: DOCUMENT_TEXT_PARSER_VERSION,
    passages: [
      {
        locator: 'page:1',
        page: 1,
        text: passage,
        sha256: createHash('sha256').update(passage).digest('hex'),
      },
    ],
    issues: [],
    unitsTotal: 1,
    unitsReadable: 1,
  };
}

/** What the extraction worker returns when it is terminated at its limit. */
function timeLimited(): TextExtraction {
  return {
    state: 'failed',
    parserVersion: DOCUMENT_TEXT_PARSER_VERSION,
    passages: [],
    issues: [{ code: 'time_limit', locator: null }],
    unitsTotal: 0,
    unitsReadable: 0,
  };
}

/** One held extraction: the test sees it start and decides when it ends. */
class Hold {
  private markStarted = () => {};
  private open = () => {};
  readonly started = new Promise<void>((resolve) => {
    this.markStarted = resolve;
  });
  readonly released = new Promise<void>((resolve) => {
    this.open = resolve;
  });
  start() {
    this.markStarted();
  }
  release() {
    this.open();
  }
}

type Script =
  | { readonly kind: 'answer'; readonly extraction: TextExtraction }
  | { readonly kind: 'slow'; readonly costMs: number };

/**
 * The reading runtime of this test wiring: real extraction on a fake
 * monotonic clock, except for the pieces whose exact bytes a test scripted.
 * Only scripted slowness moves the clock, so every budget decision is
 * deterministic. Production always uses the system runtime; nothing here is
 * reachable from configuration.
 */
class ScriptedReadingRuntime implements ReadingRuntime {
  private readonly scripts = new Map<string, Script>();
  private readonly holds = new Map<string, Hold[]>();
  private clock = 0;
  /** The time limit of every extraction started, in order. */
  readonly timeouts: number[] = [];

  /** The extraction of these exact bytes returns this result. */
  answer(bytes: Uint8Array, extraction: TextExtraction) {
    this.scripts.set(bytesKey(bytes), { kind: 'answer', extraction });
  }

  /**
   * Extracting these exact bytes takes `costMs` on the runtime's clock; at
   * its time limit the worker is terminated, as the real one is.
   */
  slow(bytes: Uint8Array, costMs: number) {
    this.scripts.set(bytesKey(bytes), { kind: 'slow', costMs });
  }

  /**
   * The next extraction of these exact bytes waits, once started, until the
   * test releases it: a step the test keeps running as long as it needs.
   */
  holdNext(bytes: Uint8Array): Hold {
    const hold = new Hold();
    const key = bytesKey(bytes);
    this.holds.set(key, [...(this.holds.get(key) ?? []), hold]);
    return hold;
  }

  now() {
    return this.clock;
  }

  async extract(input: Parameters<ReadingRuntime['extract']>[0]) {
    this.timeouts.push(input.timeoutMs);
    const key = bytesKey(input.bytes);
    const hold = this.holds.get(key)?.shift();
    if (hold) {
      hold.start();
      await hold.released;
    }
    const script = this.scripts.get(key);
    if (!script) return extractDocumentText(input);
    switch (script.kind) {
      case 'answer':
        return script.extraction;
      case 'slow':
        this.clock += Math.min(script.costMs, input.timeoutMs);
        return script.costMs < input.timeoutMs
          ? extractDocumentText(input)
          : timeLimited();
    }
  }
}

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: reading robustness',
  { timeout: 300_000 },
  () => {
    let world: CoverageWorld;
    const runtime = new ScriptedReadingRuntime();
    let selectionId = '';
    const piece = new Map<string, string>();
    const TITLES = {
      form: 'Fictional readable form',
      glyph: 'Fictional form with an unmapped glyph',
      register: 'Fictional register of short rows (DOCX)',
    } as const;

    function pieceId(name: keyof typeof TITLES) {
      return text(piece.get(name));
    }

    async function listed() {
      return rows((await world.pieces(selectionId)).pieces);
    }

    /** A new dossier of fictional one-page PDFs, in its own Project and Case. */
    async function dossier(name: string, pages: readonly string[]) {
      const { clientId, entityId, projectId } = await world.clientProject({
        name,
      });
      const caseId = await world.openCase({ projectId, entityId, facts: null });
      const bytes: Uint8Array<ArrayBuffer>[] = [];
      for (const [index, page] of pages.entries()) {
        const content = await fictionalPdf([[page]]);
        bytes.push(content);
        await world.projectSource({
          projectId,
          clientId,
          title: `${name} piece ${index + 1}`,
          bytes: content,
        });
      }
      const selection = await world.select(caseId);
      const post = (options: { key?: string; signal?: AbortSignal } = {}) =>
        world.agent(`/selections/${selection}/reading-steps`, {
          method: 'POST',
          body: { maxPieces: 5 },
          ...options,
        });
      const step = async () => json(await post(), 200);
      return { caseId, projectId, selection, bytes, post, step };
    }

    /** The lease held on a Case's reading job, if any. */
    async function leaseOf(caseId: string) {
      const result = await world.fixture.databasePool.query<{
        lease: string | null;
      }>(
        'SELECT lease_id::text AS lease FROM audit_reading_jobs WHERE case_id = $1',
        [caseId],
      );
      return result.rows[0]?.lease ?? null;
    }

    /** Retries a call while it answers busy; returns the first stored result. */
    async function eventually(call: () => Promise<Response>) {
      let body: unknown = null;
      await until(async () => {
        const response = await call();
        if (response.status === 409) {
          await response.body?.cancel();
          return false;
        }
        body = await json(response, 200);
        return true;
      }, 'the step to be stored');
      return record(body);
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_reading_robust',
        workspaceId: WORKSPACE_ID,
        readingRuntime: runtime,
      });
      await world.fixture.grant(
        CERTIFICATION_OWNER,
        '/company-document-project-organizer-assignments',
      );
      const caseId = await world.fixture.caseWithApplication();
      await world.attachPdf({
        caseId,
        role: 'questionnaire',
        title: TITLES.form,
        bytes: await fictionalPdf([
          [
            'FICTIONAL APPLICATION - no official value',
            'Legal name: Lactis Demo SRL',
          ],
        ]),
      });
      await world.attachPdf({
        caseId,
        role: 'evidence',
        title: TITLES.glyph,
        bytes: pdfWithNulGlyph(),
      });
      const register = await world.projectSource({
        projectId: world.fixture.projectId,
        clientId: world.clientId,
        title: TITLES.register,
        bytes: null,
      });
      // Little text, but one stored passage, with its JSON keys, per row.
      await json(
        await world.docxSource({
          projectId: world.fixture.projectId,
          ...register,
          bytes: fictionalDocx(
            Array.from({ length: REGISTER_ROWS }, (_, index) => `R${index}`),
          ),
        }),
        201,
      );
      selectionId = await world.select(caseId);
      for (const entry of await listed())
        for (const [name, title] of Object.entries(TITLES))
          if (entry.documentTitle === title)
            piece.set(name, text(entry.pieceId));
      expect(piece.size).toBe(Object.keys(TITLES).length);
    }, 240_000);

    afterAll(async () => {
      await world?.close();
    });

    it('stores a NUL glyph piece and a register of short rows in one step, without blocking the others', async () => {
      const receipt = await json(
        await world.agent(`/selections/${selectionId}/reading-steps`, {
          method: 'POST',
          body: { maxPieces: 5 },
        }),
        200,
      );
      expect(receipt).toMatchObject({ remaining: 0 });
      const pieces = await listed();
      const state = (name: keyof typeof TITLES) =>
        pieces.find((entry) => entry.pieceId === pieceId(name));
      expect(state('form')).toMatchObject({ state: 'readable' });
      expect(state('glyph')).toMatchObject({ state: 'readable' });
      // The rows past the stored size bound are withheld, never claimed read.
      expect(state('register')).toMatchObject({
        state: 'partial',
        reason: 'partially_readable',
        unitsTotal: REGISTER_ROWS,
      });

      const passage = await json(
        await world.agent(
          `/selections/${selectionId}/passages?pieceId=${pieceId('glyph')}&locator=page:1`,
        ),
        200,
      );
      expect(passage).toMatchObject({ text: 'LactisDemo' });

      // The extractor measures stored passages exactly as the database does.
      const stored = await world.fixture.databasePool.query<{
        bytes: unknown;
        passages: unknown;
      }>(
        'SELECT octet_length(passages::text) AS bytes, passages FROM audit_piece_readings WHERE id = $1',
        [pieceId('register')],
      );
      const row = record(stored.rows[0]);
      const passages = rows(row.passages).map((entry) => ({
        locator: text(entry.locator),
        page: entry.page === null ? null : Number(entry.page),
        text: text(entry.text),
        sha256: text(entry.sha256),
      }));
      expect(passages.length).toBeGreaterThan(REGISTER_ROWS / 2);
      expect(row.bytes).toBe(passagesJsonBytes(passages));
      expect(row.bytes).toBeLessThanOrEqual(
        DOCUMENT_TEXT_MAX_PASSAGES_JSON_BYTES,
      );
    });

    it('records a piece whose reading the database refuses as failed and stores the rest of its step', async () => {
      const { clientId, entityId, projectId } = await world.clientProject({
        name: 'Fictional Refused Dairy',
      });
      const caseId = await world.openCase({ projectId, entityId, facts: null });
      const pieces = {
        nul: await fictionalPdf([['FICTIONAL PIECE A - no official value']]),
        surrogate: await fictionalPdf([
          ['FICTIONAL PIECE B - no official value'],
        ]),
        clean: await fictionalPdf([['FICTIONAL PIECE C - no official value']]),
      };
      // Content the extractor no longer returns, as any other parser could.
      runtime.answer(pieces.nul, scriptedReading('Lactis\u0000Demo'));
      runtime.answer(pieces.surrogate, scriptedReading('Lactis\ud800Demo'));
      for (const [name, bytes] of Object.entries(pieces))
        await world.projectSource({
          projectId,
          clientId,
          title: `Fictional ${name} piece`,
          bytes,
        });
      const selection = await world.select(caseId);
      const step = () =>
        world.agent(`/selections/${selection}/reading-steps`, {
          method: 'POST',
          body: { maxPieces: 5 },
        });

      expect(await json(await step(), 200)).toMatchObject({
        remaining: 0,
        counts: { pending: 0, readable: 1, failed: 2 },
      });
      const listedPieces = rows((await world.pieces(selection)).pieces);
      const named = (name: keyof typeof pieces) =>
        listedPieces.find(
          (entry) => entry.documentTitle === `Fictional ${name} piece`,
        );
      for (const refused of ['nul', 'surrogate'] as const)
        expect(named(refused)).toMatchObject({
          state: 'failed',
          reason: 'text_not_storable',
          unitsReadable: 0,
        });
      expect(named('clean')).toMatchObject({ state: 'readable' });
      // Nothing stays pending at the head of later steps.
      expect(await json(await step(), 200)).toMatchObject({
        processed: [],
        remaining: 0,
      });
    });

    it('stops a piece at its time limit as a failed time_limit blocker that never proves absence and is not retried', async () => {
      const read = await dossier('Fictional Slow Dairy', [
        'FICTIONAL SLOW PIECE - no official value',
        'FICTIONAL QUICK PIECE - no official value',
      ]);
      const [slowBytes] = read.bytes;
      if (!slowBytes) throw new Error('Expected the slow piece.');
      runtime.slow(slowBytes, PIECE_TIME_LIMIT_MS + 5_000);
      const startedBefore = runtime.timeouts.length;

      const receipts: Record<string, unknown>[] = [];
      for (let step = 0; step < 5; step += 1) {
        const receipt = await read.step();
        receipts.push(receipt);
        if (receipt.nextAction === 'reading_finished') break;
      }
      expect(receipts.at(-1)).toMatchObject({
        remaining: 0,
        nextAction: 'reading_finished',
        dossierState: 'incomplete',
        counts: { readable: 1, failed: 1, pending: 0 },
      });
      const processed = receipts.flatMap((receipt) => rows(receipt.processed));
      expect(processed).toHaveLength(2);
      expect(processed).toContainEqual(
        expect.objectContaining({ state: 'failed', reason: 'time_limit' }),
      );
      // Every piece got its whole time limit: none was cut by the budget.
      expect(runtime.timeouts.slice(startedBefore)).toEqual([
        PIECE_TIME_LIMIT_MS,
        PIECE_TIME_LIMIT_MS,
      ]);
      expect(
        await json(
          await world.agent(`/selections/${read.selection}/findings`),
          200,
        ),
      ).toMatchObject({
        dossierState: 'incomplete',
        absenceEstablished: false,
      });

      // A later step starts no extraction: the blocker is never retried in a loop.
      const startedAfter = runtime.timeouts.length;
      expect(await read.step()).toMatchObject({
        processed: [],
        remaining: 0,
        nextAction: 'reading_finished',
      });
      expect(runtime.timeouts.length).toBe(startedAfter);
    });

    it('stops starting pieces once the step budget is used and resumes from saved progress', async () => {
      const read = await dossier(
        'Fictional Busy Register',
        Array.from(
          { length: 5 },
          (_, index) =>
            `FICTIONAL REGISTER PAGE ${index + 1} - no official value`,
        ),
      );
      // Pieces start at 0, 4 and 8 s; at 12 s a whole 20 s limit no longer
      // fits the 30 s budget.
      for (const bytes of read.bytes) runtime.slow(bytes, 4_000);
      expect(READING_STEP_BUDGET_MS).toBe(30_000);
      expect(PIECE_TIME_LIMIT_MS).toBe(20_000);

      const first = await read.step();
      expect(rows(first.processed)).toHaveLength(3);
      expect(first).toMatchObject({
        remaining: 2,
        timeBudgetReached: true,
        nextAction: 'continue_reading',
        counts: { readable: 3, pending: 2 },
      });
      // The progress is saved before the step answers.
      expect(record((await world.pieces(read.selection)).counts)).toMatchObject(
        { readable: 3, pending: 2 },
      );

      const second = await read.step();
      expect(rows(second.processed)).toHaveLength(2);
      expect(second).toMatchObject({
        remaining: 0,
        timeBudgetReached: false,
        nextAction: 'reading_finished',
        dossierState: 'complete',
        counts: { readable: 5, pending: 0 },
      });
    });

    it('answers a same-key retry during a step slower than its caller with busy and a wait, then with the stored result', async () => {
      const read = await dossier('Fictional Slow Caller Dairy', [
        'FICTIONAL HELD PIECE - no official value',
      ]);
      const [bytes] = read.bytes;
      if (!bytes) throw new Error('Expected the held piece.');
      const hold = runtime.holdNext(bytes);
      try {
        const key = randomUUID();
        const caller = new AbortController();
        const first = read.post({ key, signal: caller.signal }).then(
          () => 'answered',
          () => 'caller gone',
        );
        await hold.started;
        // The caller's deadline passes: it stops waiting, the step goes on.
        caller.abort();
        expect(await first).toBe('caller gone');

        // The holder's own REST deadline is the earliest useful retry.
        const wait =
          (READING_STEP_BUDGET_MS + STEP_TRANSACTION_ALLOWANCE_MS) / 1000;
        expect(await json(await read.post({ key }), 409)).toMatchObject({
          code: 'busy',
          retryAfterSeconds: wait,
        });
        // A concurrent step with another key is refused the same way.
        expect(await json(await read.post(), 409)).toMatchObject({
          code: 'busy',
          retryAfterSeconds: wait,
        });

        hold.release();
        const stored = await eventually(() => read.post({ key }));
        expect(stored).toMatchObject({
          processed: [{ state: 'readable', reason: null }],
          remaining: 0,
          nextAction: 'reading_finished',
        });
        expect(await json(await read.post({ key }), 200)).toEqual(stored);
        expect(await leaseOf(read.caseId)).toBeNull();
      } finally {
        hold.release();
      }
    });

    it('lets a step take over an expired lease, keeps it when the stalled step finishes, and stores each piece once', async () => {
      const read = await dossier('Fictional Stalled Step Dairy', [
        'FICTIONAL TAKEN OVER PIECE - no official value',
      ]);
      const [bytes] = read.bytes;
      if (!bytes) throw new Error('Expected the piece.');
      const stalled = runtime.holdNext(bytes);
      const takeover = runtime.holdNext(bytes);
      try {
        const first = read.post();
        await stalled.started;
        const stalledLease = await leaseOf(read.caseId);
        expect(stalledLease).not.toBeNull();
        // The first step outlives its lease.
        await world.fixture.databasePool.query(
          `UPDATE audit_reading_jobs
              SET lease_expires_at = lease_expires_at - make_interval(secs => $2)
            WHERE case_id = $1`,
          [read.caseId, READING_LEASE_MS / 1000 + 1],
        );
        const second = read.post();
        await takeover.started;
        const takenOver = await leaseOf(read.caseId);
        expect(takenOver).not.toBeNull();
        expect(takenOver).not.toBe(stalledLease);

        stalled.release();
        expect(await json(await first, 200)).toMatchObject({ remaining: 0 });
        // The late step leaves the new holder's lease in place.
        expect(await leaseOf(read.caseId)).toBe(takenOver);
        expect(await json(await read.post(), 409)).toMatchObject({
          code: 'busy',
        });

        takeover.release();
        expect(await json(await second, 200)).toMatchObject({
          remaining: 0,
          nextAction: 'reading_finished',
        });
        expect(await leaseOf(read.caseId)).toBeNull();
        const readings = await world.fixture.databasePool.query<{
          total: number;
        }>(
          'SELECT count(*)::int AS total FROM audit_piece_readings WHERE project_id = $1',
          [read.projectId],
        );
        expect(readings.rows[0]?.total).toBe(1);
      } finally {
        stalled.release();
        takeover.release();
      }
    });

    it('answers busy after its opening lock wait instead of waiting out the caller', async () => {
      const read = await dossier('Fictional Locked Dairy', [
        'FICTIONAL LOCKED PIECE - no official value',
      ]);
      const hold = await world.fixture.holdTable('audit_reading_jobs', 'SHARE');
      try {
        const started = performance.now();
        // The caller gives up when the step's transactions would have.
        const refused = await json(
          await read.post({
            signal: AbortSignal.timeout(STEP_TRANSACTION_ALLOWANCE_MS),
          }),
          409,
        );
        const waited = performance.now() - started;
        expect(refused).toMatchObject({
          code: 'busy',
          retryAfterSeconds: STEP_OPENING_LOCK_WAIT_MS / 1000,
        });
        expect(waited).toBeGreaterThanOrEqual(STEP_OPENING_LOCK_WAIT_MS - 250);
      } finally {
        await hold.release();
      }
      expect(await read.step()).toMatchObject({ remaining: 0 });
    });
  },
);
