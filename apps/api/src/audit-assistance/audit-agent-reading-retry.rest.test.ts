import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pdfAtSize } from '../document-text-extraction/pdf-size.test-support.js';
import {
  CERTIFICATION_OWNER,
  fictionalPdf,
  json,
  openCoverageWorld,
  rows,
  text,
  type CoverageWorld,
} from './audit-agent-coverage.test-support.js';
import { PIECE_TIME_LIMIT_MS } from './reading-time-bounds.js';
import {
  failedReading,
  ScriptedReadingRuntime,
  scriptedReading,
} from './scripted-reading-runtime.test-support.js';

/**
 * A transient reading failure (the worker's time limit, a crash) is read once
 * more, by a later step and with its whole time limit; a second failure stays
 * (agent audit assistance PRD §6). The reading keeps its identity, and the
 * database refuses every other rewrite of a reading.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000004601';
const NEVER_REWRITTEN =
  'A piece reading is never rewritten; a new identity is read instead.';

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: bounded reading and retries',
  { timeout: 300_000 },
  () => {
    let world: CoverageWorld;
    const runtime = new ScriptedReadingRuntime();

    /** A new dossier of fictional one-page PDFs titled `<name> piece <n>`. */
    async function dossier(
      name: string,
      pages: readonly (string | Uint8Array<ArrayBuffer>)[],
    ) {
      const { clientId, entityId, projectId } = await world.clientProject({
        name,
      });
      const caseId = await world.openCase({ projectId, entityId, facts: null });
      const bytes: Uint8Array<ArrayBuffer>[] = [];
      for (const [index, page] of pages.entries()) {
        const content =
          typeof page === 'string' ? await fictionalPdf([[page]]) : page;
        bytes.push(content);
        await world.projectSource({
          projectId,
          clientId,
          title: `${name} piece ${index + 1}`,
          bytes: content,
        });
      }
      const selection = await world.select(caseId);
      const step = async (key?: string) =>
        json(
          await world.agent(`/selections/${selection}/reading-steps`, {
            method: 'POST',
            body: { maxPieces: 5 },
            key,
          }),
          200,
        );
      return { projectId, selection, bytes, step };
    }

    /** The stored readings of one piece, by its document title. */
    async function readings(projectId: string, title: string) {
      const result = await world.fixture.databasePool.query<{
        id: string;
        state: string;
        attempts: number;
      }>(
        `SELECT r.id, r.state, r.attempts FROM audit_piece_readings r
           JOIN working_documents d ON d.id = r.document_id
          WHERE r.project_id = $1 AND d.title = $2`,
        [projectId, title],
      );
      return result.rows;
    }

    /** What PostgreSQL answers to an update of one reading. */
    async function update(set: string, id: string) {
      try {
        await world.fixture.databasePool.query(
          `UPDATE audit_piece_readings SET ${set} WHERE id = $1`,
          [id],
        );
        return { code: 'updated', message: '' };
      } catch (error) {
        return {
          code: text(Reflect.get(Object(error), 'code')),
          message: text(Reflect.get(Object(error), 'message')),
        };
      }
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_reading_retry',
        workspaceId: WORKSPACE_ID,
        readingRuntime: runtime,
      });
      // Project sources are filed by a document project organizer.
      await world.fixture.grant(
        CERTIFICATION_OWNER,
        '/company-document-project-organizer-assignments',
      );
    }, 240_000);

    afterAll(async () => {
      await world?.close();
    });

    it('reads the first 100 MiB in order and leaves the next piece for another step', async () => {
      const line = 'FICTIONAL SOURCE FOR THE READING BUDGET';
      const small = await fictionalPdf([[line]]);
      const large = new Uint8Array(pdfAtSize(small, 25 * 1024 * 1024));
      runtime.answer(large, scriptedReading(line));
      runtime.answer(small, scriptedReading(line));
      const read = await dossier('Fictional byte budget', [
        large,
        large,
        large,
        large,
        small,
      ]);
      const listed = rows((await world.pieces(read.selection)).pieces);
      expect(listed).toHaveLength(5);
      const first = await read.step();
      expect(rows(first.processed).map((piece) => piece.pieceId)).toEqual(
        listed.slice(0, 4).map((piece) => piece.pieceId),
      );
      expect(first).toMatchObject({
        remaining: 1,
        counts: { readable: 4, pending: 1 },
        timeBudgetReached: false,
        nextAction: 'continue_reading',
      });
      expect(runtime.extractions(small)).toBe(0);
      expect(await read.step()).toMatchObject({
        processed: [{ pieceId: listed[4]?.pieceId, attemptsUsed: 1 }],
        remaining: 0,
        counts: { readable: 5, pending: 0 },
        nextAction: 'reading_finished',
      });
      expect(runtime.extractions(large)).toBe(4);
      expect(runtime.extractions(small)).toBe(1);
    });

    it('reads newly admitted PDFs and retries only a stored refusal above the old 5 MiB limit', async () => {
      const name = 'Fictional PDF size change';
      const previousLimit = 5 * 1024 * 1024;
      const page = await fictionalPdf([['FICTIONAL SOURCE WITH NATIVE TEXT']]);
      const refused = new Uint8Array(pdfAtSize(page, previousLimit + 1));
      const fresh = new Uint8Array(pdfAtSize(page, previousLimit + 2));
      const read = await dossier(name, [refused, fresh, page]);
      // Reproduce the former parser's refusal once. The new reading and retry
      // use the real extraction worker. A size issue alone cannot reopen a small PDF.
      runtime.answerNext(refused, failedReading('source_size_limit'));
      runtime.answerNext(page, failedReading('source_size_limit'));
      const first = await read.step('before-size-change');
      const [old] = await readings(read.projectId, `${name} piece 1`);
      expect(old).toMatchObject({ state: 'failed', attempts: 1 });
      const listed = rows((await world.pieces(read.selection)).pieces);
      expect(listed).toMatchObject([
        {
          state: 'failed',
          reason: 'source_size_limit',
          attemptsUsed: 1,
          attemptsLeft: 1,
        },
        { state: 'readable', attemptsUsed: 1, attemptsLeft: 0 },
        {
          state: 'failed',
          reason: 'source_size_limit',
          attemptsUsed: 1,
          attemptsLeft: 0,
        },
      ]);
      expect(first).toMatchObject({
        remaining: 1,
        nextAction: 'continue_reading',
      });
      expect(await read.step()).toMatchObject({
        processed: [
          {
            pieceId: listed[0]?.pieceId,
            state: 'readable',
            attemptsUsed: 2,
            attemptsLeft: 0,
          },
        ],
        remaining: 0,
        nextAction: 'reading_finished',
      });
      expect(await readings(read.projectId, `${name} piece 1`)).toEqual([
        { id: old?.id, state: 'readable', attempts: 2 },
      ]);
      expect((await read.step('before-size-change')).processed).toEqual(
        first.processed,
      );
      expect((await read.step()).processed).toEqual([]);
      expect(runtime.extractions(refused)).toBe(2);
      expect(runtime.extractions(fresh)).toBe(1);
      expect(runtime.extractions(page)).toBe(1);
    });

    it('reads a piece stopped once at its time limit again, with its whole limit, and completes the dossier', async () => {
      const name = 'Fictional Held Dairy';
      const read = await dossier(name, [
        'FICTIONAL HELD PIECE - no official value',
        'FICTIONAL QUICK PIECE - no official value',
      ]);
      const [held] = read.bytes;
      if (!held) throw new Error('Expected the held piece.');
      runtime.slowNext(held, PIECE_TIME_LIMIT_MS + 5_000);
      const startedBefore = runtime.timeouts.length;

      const first = await read.step();
      expect(rows(first.processed)).toEqual([
        expect.objectContaining({
          state: 'failed',
          reason: 'time_limit',
          attemptsUsed: 1,
          attemptsLeft: 1,
        }),
      ]);
      // The quick piece and the held piece's retry are both left to read.
      expect(first).toMatchObject({
        remaining: 2,
        nextAction: 'continue_reading',
        dossierState: 'incomplete',
      });
      const [failed] = await readings(read.projectId, `${name} piece 1`);
      expect(failed).toMatchObject({ state: 'failed', attempts: 1 });
      const failedId = text(failed?.id);

      // Only the one retry may rewrite a failed reading.
      for (const set of [
        `issues = '[{"code":"parser_error","locator":null}]'::jsonb`,
        'attempts = attempts + 2',
        `attempts = attempts + 1, sha256 = repeat('a', 64)`,
        `attempts = attempts + 1, parser_version = 'another-parser'`,
      ])
        expect(await update(set, failedId)).toEqual({
          code: '23514',
          message: NEVER_REWRITTEN,
        });

      const second = await read.step();
      expect(rows(second.processed)).toEqual([
        expect.objectContaining({
          state: 'readable',
          attemptsUsed: 1,
          attemptsLeft: 0,
        }),
        expect.objectContaining({
          pieceId: rows(first.processed)[0]?.pieceId,
          state: 'readable',
          reason: null,
          attemptsUsed: 2,
          attemptsLeft: 0,
        }),
      ]);
      expect(second).toMatchObject({
        remaining: 0,
        nextAction: 'reading_finished',
        dossierState: 'complete',
        counts: { readable: 2, failed: 0, pending: 0 },
      });
      // Each attempt had its whole time limit.
      expect(runtime.timeouts.slice(startedBefore)).toEqual([
        PIECE_TIME_LIMIT_MS,
        PIECE_TIME_LIMIT_MS,
        PIECE_TIME_LIMIT_MS,
      ]);
      expect(runtime.extractions(held)).toBe(2);
      // The same reading, read again in place.
      expect(await readings(read.projectId, `${name} piece 1`)).toEqual([
        { id: failedId, state: 'readable', attempts: 2 },
      ]);
      // A readable reading is never rewritten.
      const [quick] = await readings(read.projectId, `${name} piece 2`);
      expect(
        await update(
          `attempts = attempts + 1, state = 'failed'`,
          text(quick?.id),
        ),
      ).toEqual({ code: '23514', message: NEVER_REWRITTEN });
      expect(await update('attempts = attempts + 1', failedId)).toEqual({
        code: '23514',
        message: NEVER_REWRITTEN,
      });
    });

    it('stops after two attempts at a piece that never finishes: the dossier stays incomplete and proves no absence', async () => {
      const name = 'Fictional Stalled Dairy';
      const read = await dossier(name, [
        'FICTIONAL STALLED PIECE - no official value',
        'FICTIONAL QUICK PIECE - no official value',
      ]);
      const [stalled] = read.bytes;
      if (!stalled) throw new Error('Expected the stalled piece.');
      runtime.slow(stalled, PIECE_TIME_LIMIT_MS + 5_000);

      const receipts: Record<string, unknown>[] = [];
      for (let step = 0; step < 6; step += 1) {
        const receipt = await read.step();
        receipts.push(receipt);
        if (receipt.nextAction === 'reading_finished') break;
      }
      expect(receipts).toHaveLength(2);
      expect(receipts.at(-1)).toMatchObject({
        remaining: 0,
        nextAction: 'reading_finished',
        dossierState: 'incomplete',
        counts: { readable: 1, failed: 1, pending: 0 },
      });
      const stalledId = rows(receipts[0]?.processed)[0]?.pieceId;
      expect(
        receipts
          .flatMap((receipt) => rows(receipt.processed))
          .filter((entry) => entry.pieceId === stalledId),
      ).toEqual([
        expect.objectContaining({
          state: 'failed',
          reason: 'time_limit',
          attemptsUsed: 1,
          attemptsLeft: 1,
        }),
        expect.objectContaining({
          state: 'failed',
          reason: 'time_limit',
          attemptsUsed: 2,
          attemptsLeft: 0,
        }),
      ]);
      expect(runtime.extractions(stalled)).toBe(2);
      expect(
        await json(
          await world.agent(`/selections/${read.selection}/findings`),
          200,
        ),
      ).toMatchObject({
        dossierState: 'incomplete',
        absenceEstablished: false,
      });

      // Nothing is left to start: no third attempt, now or later.
      const before = runtime.timeouts.length;
      expect(await read.step()).toMatchObject({
        processed: [],
        remaining: 0,
        nextAction: 'reading_finished',
      });
      expect(runtime.timeouts.length).toBe(before);
      const [reading] = await readings(read.projectId, `${name} piece 1`);
      expect(reading).toMatchObject({ state: 'failed', attempts: 2 });
      // Past its second attempt a reading is never read again in place.
      expect(
        await update(
          `attempts = attempts + 1, state = 'readable'`,
          text(reading?.id),
        ),
      ).toMatchObject({ code: '23514' });
    });
  },
);
