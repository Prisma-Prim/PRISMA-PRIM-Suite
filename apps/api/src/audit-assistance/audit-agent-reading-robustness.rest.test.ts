import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pdfWithNulGlyph } from '../document-text-extraction/hostile-text.test-support.js';
import {
  DOCUMENT_TEXT_MAX_PASSAGES_JSON_BYTES,
  passagesJsonBytes,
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

/**
 * A slow or failing piece degrades into saved, resumable reading progress and
 * never blocks the rest of its dossier (agent audit assistance PRD §6),
 * through the real API on PostgreSQL.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000002701';
const REGISTER_ROWS = 25_000;

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: reading robustness',
  { timeout: 300_000 },
  () => {
    let world: CoverageWorld;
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
  },
);
