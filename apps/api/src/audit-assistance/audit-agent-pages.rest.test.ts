import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CERTIFICATION_OWNER,
  fictionalPdf,
  json,
  openCoverageWorld,
  rows,
  text,
  type CoverageWorld,
} from './audit-agent-coverage.test-support.js';
import {
  ScriptedReadingRuntime,
  scriptedReading,
} from './scripted-reading-runtime.test-support.js';

/**
 * The agent channel's lists come in pages (agent audit assistance PRD §5): a
 * page says truncated and gives an opaque cursor for the next one, every
 * entry appears once over the pages, and a cursor continues only the request
 * and the dossier reading it was made for.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000004601';
const CASES = 26;
const PIECES = 81;

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: paged dossiers and pieces',
  { timeout: 400_000 },
  () => {
    let world: CoverageWorld;
    const created: string[] = [];
    let piecesCase = '';
    let selectionId = '';

    /** Every page of a list, following nextCursor. */
    async function allPages(path: string, query: Record<string, string> = {}) {
      const pages: Record<string, unknown>[] = [];
      let cursor: string | null = null;
      do {
        const search = new URLSearchParams({
          ...query,
          ...(cursor === null ? {} : { cursor }),
        }).toString();
        const page = await json(
          await world.agent(search ? `${path}?${search}` : path),
          200,
        );
        pages.push(page);
        cursor = page.nextCursor === null ? null : text(page.nextCursor);
        expect(page.truncated).toBe(cursor !== null);
      } while (cursor !== null && pages.length < 10);
      return pages;
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      const readingRuntime = new ScriptedReadingRuntime();
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_agent_pages',
        workspaceId: WORKSPACE_ID,
        readingRuntime,
      });
      piecesCase = await world.fixture.caseWithApplication();
      const bytes = await fictionalPdf([['Fictional delivery note']]);
      readingRuntime.answer(bytes, scriptedReading('Fictional delivery note'));
      for (let index = 1; index <= PIECES; index += 1)
        await world.attachPdf({
          caseId: piecesCase,
          role: 'other',
          title: `Fictional delivery note ${index}`,
          bytes,
        });
      // Selected while the first page still lists every dossier.
      selectionId = await world.select(piecesCase);
      const { projectId, entityId } = await world.clientProject({
        name: 'Fictional Paged Bakery',
      });
      for (let index = 0; index < CASES; index += 1)
        created.push(
          await world.openCase({ projectId, entityId, facts: null }),
        );
    }, 400_000);

    afterAll(async () => {
      await world?.close();
    });

    it('lists every dossier once over pages of twenty-five', async () => {
      const pages = await allPages('/dossiers');
      expect(rows(pages[0]?.items)).toHaveLength(25);
      expect(pages.at(-1)).toMatchObject({
        truncated: false,
        nextCursor: null,
      });
      const ids = pages.flatMap((page) =>
        rows(page.items).map((item) => text(item.caseId)),
      );
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids).toEqual(expect.arrayContaining([...created, piecesCase]));
    });

    it('keeps the dossiers whose order reference starts with the filter', async () => {
      const listed = (await allPages('/dossiers')).flatMap((page) =>
        rows(page.items),
      );
      const target = listed.find((item) => item.caseId === created[3]);
      const orderReference = text(target?.orderReference);
      const filtered = await allPages('/dossiers', { orderReference });
      expect(filtered).toHaveLength(1);
      expect(rows(filtered[0]?.items)).toEqual([target]);
      expect(
        rows(
          (
            await json(
              await world.agent('/dossiers?orderReference=NO-SUCH-ORDER'),
              200,
            )
          ).items,
        ),
      ).toEqual([]);
    });

    it('refuses a dossier cursor of another filter or made up', async () => {
      const [first] = await allPages('/dossiers');
      const cursor = text(first?.nextCursor);
      for (const path of [
        `/dossiers?orderReference=CERT-&cursor=${cursor}`,
        '/dossiers?cursor=bm90LWEtY3Vyc29y',
        '/dossiers?cursor=not+a+cursor',
      ])
        expect(await json(await world.agent(path), 400)).toMatchObject({
          code: 'invalid_cursor',
        });
    });

    it('refuses a dossier cursor whose position is malformed before any query', async () => {
      const [first] = await allPages('/dossiers');
      const position: unknown = JSON.parse(
        Buffer.from(text(first?.nextCursor), 'base64url').toString('utf8'),
      );
      if (!Array.isArray(position) || position.length !== 3)
        throw new Error('Expected a three-part dossier position.');
      // A genuine position with one typed part replaced: the Case id is last
      // and the order reference before it.
      const tampered = (part: 1 | 2, value: unknown) =>
        Buffer.from(
          JSON.stringify(
            position.map((entry, at) => (at === part ? value : entry)),
          ),
          'utf8',
        ).toString('base64url');
      for (const cursor of [
        tampered(2, 'a'.repeat(36)),
        tampered(2, '-'.repeat(36)),
        tampered(1, 'CERT-\u0000'),
      ])
        expect(
          await json(await world.agent(`/dossiers?cursor=${cursor}`), 400),
        ).toMatchObject({ code: 'invalid_cursor' });
    });

    it('continues a filter of long order references in any script', async () => {
      // 63 CJK characters and a letter: within the native 64-unit bound.
      const stem = '界'.repeat(63);
      const { projectId, entityId } = await world.clientProject({
        name: 'Fictional Long Reference Mill',
      });
      const references = Array.from(
        { length: CASES },
        (_, index) => `${stem}${String.fromCharCode(65 + index)}`,
      );
      for (const orderReference of references)
        await world.openCase({
          projectId,
          entityId,
          facts: null,
          orderReference,
        });
      const pages = await allPages('/dossiers', { orderReference: stem });
      expect(pages.map((page) => rows(page.items).length)).toEqual([25, 1]);
      expect(
        pages.flatMap((page) =>
          rows(page.items).map((item) => item.orderReference),
        ),
      ).toEqual(references);
    });

    it('lists every piece once over pages of twenty-five', async () => {
      const pages = await allPages(`/selections/${selectionId}/pieces`);
      expect(pages).toHaveLength(4);
      expect(rows(pages[0]?.pieces)).toHaveLength(25);
      const titles = pages.flatMap((page) =>
        rows(page.pieces).map((piece) => text(piece.documentTitle)),
      );
      expect(new Set(titles).size).toBe(titles.length);
      expect(titles).toEqual(
        expect.arrayContaining(
          Array.from(
            { length: PIECES },
            (_, index) => `Fictional delivery note ${index + 1}`,
          ),
        ),
      );
    });

    it('refuses a piece cursor made on an earlier reading of the dossier', async () => {
      const first = await json(
        await world.agent(`/selections/${selectionId}/pieces`),
        200,
      );
      const cursor = text(first.nextCursor);
      await world.readAll(selectionId);
      expect(
        await json(
          await world.agent(
            `/selections/${selectionId}/pieces?cursor=${cursor}`,
          ),
          409,
        ),
      ).toMatchObject({ code: 'stale_reading' });
      expect(
        await json(
          await world.agent(
            `/selections/${selectionId}/findings?cursor=${cursor}`,
          ),
          400,
        ),
      ).toMatchObject({ code: 'invalid_cursor' });
    });

    it('loads verified passage content only for the current page', async () => {
      await world.readAll(selectionId);
      const path = `/selections/${selectionId}/pieces`;
      const measured = await world.fixture.measureApplicationQueries(() =>
        allPages(path),
      );
      const pages = measured.value;
      const readingQueries = measured.queries.filter((query) =>
        query.includes('from "audit_piece_readings"'),
      );
      const passageQueries = readingQueries.filter((query) =>
        query.includes('"passages"'),
      );
      expect(readingQueries).toHaveLength(pages.length * 2);
      expect(passageQueries).toHaveLength(pages.length);
      // Three tenant/Project filters, then at most one id per listed piece.
      expect(
        passageQueries.map((query) => query.match(/\$\d+/gu)?.length),
      ).toEqual([28, 28, 28, 9]);
      const pieces = pages.flatMap((page) => rows(page.pieces));
      expect(pieces).toHaveLength(PIECES);
      expect(new Set(pieces.map((piece) => piece.pieceId)).size).toBe(PIECES);
      for (const piece of pieces)
        expect(piece).toMatchObject({
          state: 'readable',
          locators: ['page:1'],
          locatorCount: 1,
          locatorsTruncated: false,
        });
    });

    it('refuses a cursor after a document rename changes the piece order', async () => {
      const title = 'AAA fictional draft source';
      await world.fixture.grant(
        CERTIFICATION_OWNER,
        '/company-document-project-organizer-assignments',
      );
      const { documentId } = await world.projectSource({
        projectId: world.fixture.projectId,
        clientId: world.clientId,
        title,
        bytes: null,
      });
      const path = `/selections/${selectionId}/pieces`;
      const first = await json(await world.agent(path), 200);
      expect(rows(first.pieces)[0]).toMatchObject({ documentTitle: title });
      const cursor = text(first.nextCursor);
      const documentPath = `/documents/${documentId}`;
      const document = await json(
        await world.fixture.call(CERTIFICATION_OWNER, documentPath),
        200,
      );
      await json(
        await world.fixture.call(CERTIFICATION_OWNER, documentPath, {
          method: 'PATCH',
          body: {
            expectedRevision: document.workingRevision,
            title: 'ZZZ fictional draft source',
          },
        }),
        200,
      );
      expect(
        await json(await world.agent(`${path}?cursor=${cursor}`), 409),
      ).toMatchObject({ code: 'stale_reading' });
    });
  },
);
