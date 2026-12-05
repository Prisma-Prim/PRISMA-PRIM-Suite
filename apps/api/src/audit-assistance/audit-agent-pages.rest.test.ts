import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  fictionalPdf,
  json,
  openCoverageWorld,
  rows,
  text,
  type CoverageWorld,
} from './audit-agent-coverage.test-support.js';

/**
 * The agent channel's lists come in pages (agent audit assistance PRD §5): a
 * page says truncated and gives an opaque cursor for the next one, every
 * entry appears once over the pages, and a cursor continues only the request
 * and the dossier reading it was made for.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000004601';
const CASES = 26;
const PIECES = 27;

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
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_agent_pages',
        workspaceId: WORKSPACE_ID,
      });
      piecesCase = await world.fixture.caseWithApplication();
      for (let index = 1; index <= PIECES; index += 1)
        await world.attachPdf({
          caseId: piecesCase,
          role: 'other',
          title: `Fictional delivery note ${index}`,
          bytes: await fictionalPdf([[`Fictional delivery note ${index}`]]),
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
      expect(pages).toHaveLength(2);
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
  },
);
