import { createHash } from 'node:crypto';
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
  type CoverageWorld,
} from './audit-agent-coverage.test-support.js';
import type { ReadingRuntime } from './reading-runtime.js';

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

/**
 * The reading runtime of this test wiring: real extraction, except for the
 * pieces whose exact bytes a test scripted. Production always uses the system
 * runtime; nothing here is reachable from configuration.
 */
class ScriptedReadingRuntime implements ReadingRuntime {
  private readonly answers = new Map<string, TextExtraction>();

  /** The extraction of these exact bytes returns this result. */
  answer(bytes: Uint8Array, extraction: TextExtraction) {
    this.answers.set(bytesKey(bytes), extraction);
  }

  now() {
    return performance.now();
  }

  extract(input: Parameters<ReadingRuntime['extract']>[0]) {
    return (
      this.answers.get(bytesKey(input.bytes)) ?? extractDocumentText(input)
    );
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
  },
);
