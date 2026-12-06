import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DOCUMENT_TEXT_PARSER_VERSION } from '../document-text-extraction/index.js';
import {
  CERTIFICATION_OWNER,
  code,
  fictionalDocx,
  fictionalPdf,
  json,
  openCoverageWorld,
  record,
  rows,
  text,
  until,
  viewField,
  type CoverageWorld,
} from './audit-agent-coverage.test-support.js';

/**
 * How the agent channel reads a dossier, through the real API on PostgreSQL:
 * the exact reading state of every piece (readable, partial, unreadable,
 * pending, not evaluated), a supplementary DOCX read as native text and cited
 * by a draft, unsupported or unprocessable files kept as visible blockers, and
 * a dossier larger than the 25-source Dossier Analysis ceiling read in
 * bounded, resumable steps (agent audit assistance PRD §6).
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000002301';
const LARGE_DOSSIER_PIECES = 40;
/** The fixed server instant of the certification fixture. */
const NOW = Date.parse('2026-11-07T08:00:00.000Z');

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: reading states, DOCX and a large dossier',
  { timeout: 300_000 },
  () => {
    let world: CoverageWorld;
    let caseId = '';
    let selectionId = '';
    const piece = new Map<string, string>();

    const TITLES = {
      form: 'Fictional readable form',
      partial: 'Fictional partial annex',
      scan: 'Fictional scanned register',
      docx: 'Fictional supplier declaration (DOCX)',
      blankDocx: 'Fictional blank form (DOCX)',
      unsupported: 'Fictional workbook without representation',
    } as const;

    async function listed() {
      return rows((await world.pieces(selectionId)).pieces);
    }
    function byId(list: Record<string, unknown>[], name: keyof typeof TITLES) {
      const found = list.find((entry) => entry.pieceId === piece.get(name));
      if (!found) throw new Error(`Piece ${name} is not listed.`);
      return found;
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_reading_cov',
        workspaceId: WORKSPACE_ID,
      });
      await world.fixture.grant(
        CERTIFICATION_OWNER,
        '/company-document-project-organizer-assignments',
      );
      caseId = await world.fixture.caseWithApplication();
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
        title: TITLES.partial,
        bytes: await fictionalPdf([
          [
            'FICTIONAL ANNEX - no official value',
            'Total headcount: 130 employees',
          ],
          'image-only',
        ]),
      });
      await world.attachPdf({
        caseId,
        role: 'other',
        title: TITLES.scan,
        bytes: await fictionalPdf(['image-only']),
      });
      const docx = await world.projectSource({
        projectId: world.fixture.projectId,
        clientId: world.clientId,
        title: TITLES.docx,
        bytes: null,
      });
      await json(
        await world.docxSource({
          projectId: world.fixture.projectId,
          ...docx,
          bytes: fictionalDocx([
            'FICTIONAL SUPPLIER DECLARATION - no official value',
            'Address: Str. Exemplu 1, Demo City',
            'Legal name: Lactis Demo SRL',
          ]),
        }),
        201,
      );
      const blank = await world.projectSource({
        projectId: world.fixture.projectId,
        clientId: world.clientId,
        title: TITLES.blankDocx,
        bytes: null,
      });
      // Dossier Analysis admits a DOCX without native text: it is not a failure.
      await json(
        await world.docxSource({
          projectId: world.fixture.projectId,
          ...blank,
          bytes: fictionalDocx(['', '', '']),
        }),
        201,
      );
      const unsupported = await world.projectSource({
        projectId: world.fixture.projectId,
        clientId: world.clientId,
        title: TITLES.unsupported,
        bytes: null,
      });
      // A file that is not a DOCX never becomes a piece representation.
      expect(
        (
          await world.docxSource({
            projectId: world.fixture.projectId,
            ...unsupported,
            bytes: new Uint8Array(Buffer.from('Fictional,workbook\n1,2\n')),
          })
        ).status,
      ).toBe(400);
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

    it('shows pending and not evaluated pieces before reading, and never counts them as read', async () => {
      const before = await world.pieces(selectionId);
      expect(before).toMatchObject({
        dossierState: 'incomplete',
        counts: {
          pending: 5,
          readable: 0,
          partial: 0,
          unreadable: 0,
          failed: 0,
          not_evaluated: 1,
        },
      });
      const pieces = rows(before.pieces);
      expect(byId(pieces, 'unsupported')).toMatchObject({
        kind: null,
        state: 'not_evaluated',
        reason: 'no_supported_representation',
        unitsTotal: 0,
        unitsReadable: 0,
      });
      expect(byId(pieces, 'docx')).toMatchObject({
        kind: 'docx',
        state: 'pending',
        reason: 'not_yet_read',
      });
      expect(
        rows(before.blockers)
          .map((entry) => entry.reason)
          .sort(),
      ).toEqual([
        'no_supported_representation',
        ...Array.from({ length: 5 }, () => 'not_yet_read'),
      ]);

      const first = await json(
        await world.agent(`/selections/${selectionId}/reading-steps`, {
          method: 'POST',
          body: { maxPieces: 1 },
        }),
        200,
      );
      expect(rows(first.processed)).toHaveLength(1);
      // The not evaluated piece is never pending work, nor read.
      expect(first).toMatchObject({
        remaining: 4,
        dossierState: 'incomplete',
        counts: { pending: 4, not_evaluated: 1 },
      });
    });

    it('reads every piece into its exact state: readable, partial, unreadable or not evaluated', async () => {
      const receipts = await world.readAll(selectionId);
      expect(receipts.at(-1)).toMatchObject({ remaining: 0 });
      const view = await world.pieces(selectionId);
      expect(view).toMatchObject({
        // Every state but readable blocks completeness.
        dossierState: 'incomplete',
        counts: {
          pending: 0,
          readable: 2,
          partial: 1,
          unreadable: 2,
          failed: 0,
          not_evaluated: 1,
        },
      });
      const pieces = rows(view.pieces);
      expect(byId(pieces, 'form')).toMatchObject({
        kind: 'pdf',
        state: 'readable',
        unitsTotal: 1,
        unitsReadable: 1,
        issues: [],
        reason: null,
      });
      const partial = byId(pieces, 'partial');
      expect(partial).toMatchObject({
        kind: 'pdf',
        state: 'partial',
        unitsTotal: 2,
        unitsReadable: 1,
        reason: 'partially_readable',
      });
      expect(rows(partial.issues)).toEqual(
        expect.arrayContaining([
          { code: 'image_content', locator: 'page:2' },
          { code: 'no_native_text', locator: 'page:2' },
        ]),
      );
      expect(byId(pieces, 'scan')).toMatchObject({
        kind: 'pdf',
        state: 'unreadable',
        unitsTotal: 1,
        unitsReadable: 0,
        reason: 'no_native_text',
      });
      expect(byId(pieces, 'docx')).toMatchObject({
        kind: 'docx',
        state: 'readable',
        unitsTotal: 3,
        unitsReadable: 3,
        issues: [],
      });
      expect(byId(pieces, 'blankDocx')).toMatchObject({
        kind: 'docx',
        state: 'unreadable',
        unitsTotal: 3,
        unitsReadable: 0,
        reason: 'no_native_text',
      });
      expect(byId(pieces, 'unsupported')).toMatchObject({
        state: 'not_evaluated',
        reason: 'no_supported_representation',
      });
      expect(
        rows(view.blockers)
          .map((entry) => `${text(entry.state)}:${text(entry.reason)}`)
          .sort(),
      ).toEqual([
        'not_evaluated:no_supported_representation',
        'partial:partially_readable',
        'unreadable:no_native_text',
        'unreadable:no_native_text',
      ]);

      // The DOCX was read as native text, like a PDF, and recorded once.
      const stored = await world.fixture.databasePool.query<{
        state: string;
        parser_version: string;
        total: number;
      }>(
        `SELECT r.state, r.parser_version, count(*) OVER ()::int AS total
           FROM audit_piece_readings r
           JOIN working_documents d ON d.id = r.document_id
          WHERE r.project_id = $1 AND d.title = $2`,
        [world.fixture.projectId, TITLES.docx],
      );
      expect(stored.rows).toEqual([
        {
          state: 'readable',
          parser_version: DOCUMENT_TEXT_PARSER_VERSION,
          total: 1,
        },
      ]);
      const readings = await world.fixture.databasePool.query<{
        total: number;
      }>(
        'SELECT count(*)::int AS total FROM audit_piece_readings WHERE project_id = $1',
        [world.fixture.projectId],
      );
      expect(readings.rows[0]?.total).toBe(5);

      // The human channel states the same reading of each piece.
      const humanView = rows(
        (await json(await world.human(`/cases/${caseId}/pieces`), 200)).pieces,
      );
      for (const entry of pieces)
        expect(
          humanView.find((other) => other.pieceId === entry.pieceId),
        ).toMatchObject({
          state: entry.state,
          kind: entry.kind,
          unitsTotal: entry.unitsTotal,
          unitsReadable: entry.unitsReadable,
        });
    });

    it('never establishes absence while a piece is partial, unreadable or not evaluated', async () => {
      const findings = await json(
        await world.agent(`/selections/${selectionId}/findings`),
        200,
      );
      expect(findings).toMatchObject({
        dossierState: 'incomplete',
        absenceEstablished: false,
      });
      const fields = rows(findings.fields);
      // No piece states a tax identifier, yet that cannot be established.
      expect(fields.find((field) => field.field === 'taxId')).toMatchObject({
        evidence: 'not_establishable',
        candidates: [],
      });
      expect(
        fields.every((field) => field.evidence !== 'none_in_readable'),
      ).toBe(true);
    });

    it('returns DOCX passages and accepts a draft field citing them', async () => {
      const docxPiece = text(piece.get('docx'));
      const locator = 'word/document.xml#paragraph:2';
      const passage = await json(
        await world.agent(
          `/selections/${selectionId}/passages?pieceId=${docxPiece}&locator=${encodeURIComponent(locator)}`,
        ),
        200,
      );
      expect(passage).toMatchObject({
        pieceId: docxPiece,
        locator,
        text: 'Address: Str. Exemplu 1, Demo City',
        untrusted: true,
      });
      const address = rows(
        (
          await json(
            await world.agent(
              `/selections/${selectionId}/findings?field=address`,
            ),
            200,
          )
        ).fields,
      )[0];
      expect(rows(address?.candidates)).toEqual([
        expect.objectContaining({
          value: 'Str. Exemplu 1, Demo City',
          pieceId: docxPiece,
          category: 'document:project-source',
          locator,
          quote: 'Str. Exemplu 1, Demo City',
        }),
      ]);

      const at = (name: string, where: string, quote: string) => ({
        pieceId: text(piece.get(name)),
        locator: where,
        quote,
      });
      const submitted = await world.drafted(
        await world.submit({
          selectionId,
          family: 'certification-application',
          fields: [
            {
              key: 'declaredAddress',
              status: 'proposed',
              value: 'Str. Exemplu 1, Demo City',
              citations: [
                at('docx', locator, 'Address: Str. Exemplu 1, Demo City'),
              ],
            },
            {
              key: 'declaredLegalName',
              status: 'proposed',
              value: 'Lactis Demo SRL',
              citations: [
                at(
                  'docx',
                  'word/document.xml#paragraph:3',
                  'Legal name: Lactis Demo SRL',
                ),
                at('form', 'page:1', 'Legal name: Lactis Demo SRL'),
              ],
            },
            {
              key: 'totalHeadcount',
              status: 'proposed',
              value: '130',
              citations: [
                at('partial', 'page:1', 'Total headcount: 130 employees'),
              ],
            },
            // Unread units never support a value.
            {
              key: 'shiftCount',
              status: 'proposed',
              value: '2',
              citations: [at('partial', 'page:2', 'Shifts: 2')],
            },
            {
              key: 'effectiveFte',
              status: 'proposed',
              value: '120',
              citations: [at('scan', 'page:1', 'FTE: 120')],
            },
            {
              key: 'haccpStudyCount',
              status: 'proposed',
              value: '3',
              citations: [
                at('blankDocx', 'word/document.xml#paragraph:1', 'HACCP: 3'),
              ],
            },
          ],
        }),
      );
      const notFound = { outcome: 'rejected', codes: ['citation_not_found'] };
      expect(submitted.fields).toEqual({
        declaredAddress: { outcome: 'accepted', codes: [] },
        declaredLegalName: { outcome: 'accepted', codes: [] },
        totalHeadcount: { outcome: 'accepted', codes: [] },
        shiftCount: notFound,
        effectiveFte: notFound,
        haccpStudyCount: notFound,
      });
      const view = await world.draftView(caseId, submitted.draftId);
      expect(rows(viewField(view, 'declaredAddress').citations)).toEqual([
        expect.objectContaining({
          pieceId: docxPiece,
          documentTitle: TITLES.docx,
          locator,
          quote: 'Address: Str. Exemplu 1, Demo City',
          passage: expect.objectContaining({
            text: 'Address: Str. Exemplu 1, Demo City',
          }),
          // A DOCX source has no PDF representation to open.
          original: null,
        }),
      ]);
    });

    it('reads a 40-piece dossier in bounded, resumable steps without rereading or duplicates', async () => {
      const setupStarted = performance.now();
      const { clientId, entityId, projectId } = await world.clientProject({
        name: 'Fictional Large Dairy',
      });
      const largeCase = await world.openCase({
        projectId,
        entityId,
        facts: null,
      });
      for (let index = 1; index <= LARGE_DOSSIER_PIECES; index += 1) {
        const number = String(index).padStart(2, '0');
        await world.projectSource({
          projectId,
          clientId,
          title: `Fictional delivery register ${number}`,
          bytes: await fictionalPdf([
            [
              `FICTIONAL DELIVERY REGISTER ${number} - no official value`,
              `Entry ${number}: fictional delivery of raw milk`,
            ],
          ]),
        });
      }
      const setupMs = performance.now() - setupStarted;

      const large = await world.select(largeCase);
      const initial = await world.pieces(large);
      const all = rows(initial.pieces).map((entry) => text(entry.pieceId));
      expect(all).toHaveLength(LARGE_DOSSIER_PIECES);
      expect(LARGE_DOSSIER_PIECES).toBeGreaterThan(25);
      expect(record(initial.counts).pending).toBe(LARGE_DOSSIER_PIECES);

      const pool = world.fixture.databasePool;
      const readings = async () =>
        (
          await pool.query<{ total: number; distinct: number }>(
            `SELECT count(*)::int AS total, count(DISTINCT id)::int AS distinct
               FROM audit_piece_readings WHERE project_id = $1`,
            [projectId],
          )
        ).rows[0];
      const receipts = async () =>
        (
          await pool.query<{ receipt: unknown; key: string }>(
            `SELECT r.receipt, r.idempotency_key AS key
               FROM audit_reading_step_receipts r
               JOIN audit_reading_jobs j ON j.id = r.job_id
              WHERE j.case_id = $1`,
            [largeCase],
          )
        ).rows;
      const step = (key: string, signal?: AbortSignal) =>
        world.agent(`/selections/${large}/reading-steps`, {
          method: 'POST',
          key,
          body: { maxPieces: 5 },
          ...(signal ? { signal } : {}),
        });
      const processedOf = (receipt: Record<string, unknown>) =>
        rows(receipt.processed).map((entry) => text(entry.pieceId));
      const readingStarted = performance.now();

      // Step 1, then the progress is persisted for any later client.
      const first = await json(await step(randomUUID()), 200);
      expect(processedOf(first)).toHaveLength(5);
      expect(first.remaining).toBe(LARGE_DOSSIER_PIECES - 5);
      expect(record((await world.pieces(large)).counts)).toMatchObject({
        pending: LARGE_DOSSIER_PIECES - 5,
        readable: 5,
      });

      // Step 2: the client is interrupted before it receives the answer.
      const interruptedKey = randomUUID();
      const hold = await world.fixture.holdTable(
        'audit_agent_interactions',
        'SHARE',
      );
      const outcome = await (async () => {
        try {
          const controller = new AbortController();
          const pending = step(interruptedKey, controller.signal).then(
            () => 'answered',
            () => 'client gone',
          );
          await until(() => hold.waiting(), 'the step to reach its last write');
          controller.abort();
          return await pending;
        } finally {
          await hold.release();
        }
      })();
      expect(outcome).toBe('client gone');
      await until(
        async () => (await receipts()).length === 2,
        'the interrupted step to finish on the server',
      );
      expect(await readings()).toEqual({ total: 10, distinct: 10 });

      // Step 3: a crashed step left its lease; a live lease answers busy.
      await pool.query(
        'UPDATE audit_reading_jobs SET lease_id = $2, lease_expires_at = $3 WHERE case_id = $1',
        [largeCase, randomUUID(), new Date(NOW + 60_000)],
      );
      const takeoverKey = randomUUID();
      expect(await code(await step(takeoverKey), 409)).toBe('busy');
      expect(await readings()).toEqual({ total: 10, distinct: 10 });
      await pool.query(
        'UPDATE audit_reading_jobs SET lease_expires_at = $2 WHERE case_id = $1',
        [largeCase, new Date(NOW - 60_000)],
      );
      const takeover = await json(await step(takeoverKey), 200);

      // The interrupted client gets its recorded results and current progress.
      const resumed = await json(await step(interruptedKey), 200);
      const stored = (await receipts()).find(
        (entry) => entry.key === interruptedKey,
      );
      const current = await world.pieces(large);
      expect(resumed).toEqual({
        ...record(stored?.receipt),
        counts: current.counts,
        dossierState: current.dossierState,
        remaining: LARGE_DOSSIER_PIECES - 15,
        nextAction: 'continue_reading',
      });

      const steps = [first, resumed, takeover];
      while (steps.at(-1)?.remaining !== 0)
        steps.push(await json(await step(randomUUID()), 200));
      const readingMs = performance.now() - readingStarted;

      const processed = steps.flatMap(processedOf);
      for (const entry of steps)
        expect(processedOf(entry).length).toBeLessThanOrEqual(5);
      // Every piece read exactly once, none reread after an interruption.
      expect(processed).toHaveLength(LARGE_DOSSIER_PIECES);
      expect(new Set(processed)).toEqual(new Set(all));
      expect(await readings()).toEqual({
        total: LARGE_DOSSIER_PIECES,
        distinct: LARGE_DOSSIER_PIECES,
      });
      const stepReceipts = await receipts();
      expect(stepReceipts).toHaveLength(steps.length);
      expect(new Set(stepReceipts.map((entry) => entry.key)).size).toBe(
        steps.length,
      );
      const jobs = await pool.query<{ total: number; lease: string | null }>(
        'SELECT count(*) OVER ()::int AS total, lease_id AS lease FROM audit_reading_jobs WHERE case_id = $1',
        [largeCase],
      );
      expect(jobs.rows).toEqual([{ total: 1, lease: null }]);

      const done = await world.pieces(large);
      expect(done).toMatchObject({
        dossierState: 'complete',
        counts: { readable: LARGE_DOSSIER_PIECES, pending: 0 },
        blockers: [],
      });
      // Only a complete dossier, seen whole, establishes that a value is absent.
      for (const path of [
        '/company-mission-deliverable-access-assignments',
        '/company-received-contract-access-assignments',
      ])
        await world.fixture.grant(CERTIFICATION_OWNER, path);
      expect(
        await json(await world.agent(`/selections/${large}/findings`), 200),
      ).toMatchObject({ dossierState: 'complete', absenceEstablished: true });

      console.info(
        `[audit-agent large dossier] ${String(LARGE_DOSSIER_PIECES)} pieces: setup ${String(Math.round(setupMs))} ms, ${String(steps.length)} reading steps ${String(Math.round(readingMs))} ms`,
      );
    });
  },
);
