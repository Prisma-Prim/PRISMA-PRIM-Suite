import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CERTIFICATION_OWNER,
  fictionalDocx,
  fictionalPdf,
  json,
  openCoverageWorld,
  rows,
  text,
  type CoverageWorld,
} from './audit-agent-coverage.test-support.js';

/**
 * A piece whose preserved bytes no longer match their recorded checksum
 * (storage damage, a bad restore) is recorded as a failed reading with reason
 * `source_unavailable`, and the step reads the dossier's other pieces: one
 * damaged piece never blocks its dossier in an error loop (agent audit
 * assistance PRD §6). The damage is made directly in PostgreSQL, past the
 * preservation guards no route can pass.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000004401';
const TITLES = {
  pdf: 'Fictional damaged PDF',
  docx: 'Fictional damaged DOCX',
  clean: 'Fictional clean PDF',
} as const;

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: a piece whose stored bytes are damaged',
  { timeout: 240_000 },
  () => {
    let world: CoverageWorld;
    let selectionId = '';

    /** Flips one byte of a preserved original, keeping its size and checksum. */
    async function damage(table: string, trigger: string, sql: string) {
      const pool = world.fixture.databasePool;
      await pool.query(`ALTER TABLE ${table} DISABLE TRIGGER ${trigger}`);
      try {
        expect((await pool.query(sql)).rowCount).toBe(1);
      } finally {
        await pool.query(`ALTER TABLE ${table} ENABLE TRIGGER ${trigger}`);
      }
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_unavailable_bytes',
        workspaceId: WORKSPACE_ID,
      });
      // Project sources are filed by a document project organizer.
      await world.fixture.grant(
        CERTIFICATION_OWNER,
        '/company-document-project-organizer-assignments',
      );
      const { clientId, entityId, projectId } = await world.clientProject({
        name: 'Fictional Damaged Dairy',
      });
      const caseId = await world.openCase({ projectId, entityId, facts: null });
      for (const name of ['pdf', 'clean'] as const)
        await world.projectSource({
          projectId,
          clientId,
          title: TITLES[name],
          bytes: await fictionalPdf([
            [`FICTIONAL ${name.toUpperCase()} PIECE - no official value`],
          ]),
        });
      const docx = await world.projectSource({
        projectId,
        clientId,
        title: TITLES.docx,
        bytes: null,
      });
      await json(
        await world.docxSource({
          projectId,
          ...docx,
          bytes: fictionalDocx(['FICTIONAL DOCX PIECE - no official value']),
        }),
        201,
      );
      await damage(
        'document_pdfs',
        'document_pdfs_preservation_guard',
        `UPDATE document_pdfs p SET content = set_byte(p.content, 20, get_byte(p.content, 20) # 255)
           FROM working_documents d
          WHERE d.id = p.document_id AND d.title = '${TITLES.pdf}'`,
      );
      await damage(
        'dossier_analysis_sources',
        'dossier_analysis_source_immutable',
        `UPDATE dossier_analysis_sources s SET original = set_byte(s.original, 20, get_byte(s.original, 20) # 255)
           FROM working_documents d
          WHERE d.id = s.document_id AND d.title = '${TITLES.docx}' AND s.kind = 'docx'`,
      );
      selectionId = await world.select(caseId);
    }, 240_000);

    afterAll(async () => {
      await world?.close();
    });

    it('records damaged pieces as failed source_unavailable and reads the others, without a loop', async () => {
      const receipts: Record<string, unknown>[] = [];
      for (let step = 0; step < 5; step += 1) {
        const receipt = await json(
          await world.agent(`/selections/${selectionId}/reading-steps`, {
            method: 'POST',
            body: { maxPieces: 5 },
          }),
          200,
        );
        receipts.push(receipt);
        if (receipt.nextAction === 'reading_finished') break;
      }
      expect(receipts.at(-1)).toMatchObject({
        remaining: 0,
        nextAction: 'reading_finished',
        dossierState: 'incomplete',
        counts: { readable: 1, failed: 2, pending: 0 },
      });
      const pieces = rows((await world.pieces(selectionId)).pieces);
      const named = (title: string) =>
        pieces.find((entry) => text(entry.documentTitle) === title);
      for (const title of [TITLES.pdf, TITLES.docx])
        expect(named(title)).toMatchObject({
          state: 'failed',
          reason: 'source_unavailable',
          unitsReadable: 0,
        });
      expect(named(TITLES.clean)).toMatchObject({ state: 'readable' });
      // A later step has nothing left to start.
      expect(
        await json(
          await world.agent(`/selections/${selectionId}/reading-steps`, {
            method: 'POST',
            body: { maxPieces: 5 },
          }),
          200,
        ),
      ).toMatchObject({ processed: [], remaining: 0 });
    });
  },
);
