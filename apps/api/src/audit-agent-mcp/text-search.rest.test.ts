import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
} from '../audit-assistance/audit-agent-coverage.test-support.js';
import { openLiveAgent, type LiveAgent } from './live-agent.test-support.js';

/**
 * A form field the dossier analysis does not look for (here the total
 * headcount) still has evidence in the passages. Through the
 * prisma-audit-agent MCP server against the real API, an agent finds it with
 * search_dossier_text, sees every passage of a piece with list_piece_passages,
 * reads the passage, cites it and submits a draft PRISMA accepts.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000004501';
const PASSAGE = 'Numar total de angajati: 1 250 persoane.';
const PARAGRAPHS = 120;

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: searching and listing passages through MCP',
  { timeout: 300_000 },
  () => {
    let world: CoverageWorld;
    let agent: LiveAgent;
    let selectionId = '';
    let questionnaire = '';
    let register = '';

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_mcp_text_search',
        workspaceId: WORKSPACE_ID,
      });
      await world.fixture.grant(
        CERTIFICATION_OWNER,
        '/company-document-project-organizer-assignments',
      );
      agent = await openLiveAgent({
        origin: world.origin,
        workspaceId: WORKSPACE_ID,
        companyId: world.fixture.companyId,
        subject: CERTIFICATION_OWNER,
      });
      const caseId = await world.fixture.caseWithApplication();
      await world.attachPdf({
        caseId,
        role: 'other',
        title: 'Fictional questionnaire',
        bytes: await fictionalPdf([
          ['FICTIONAL QUESTIONNAIRE - no official value', PASSAGE],
        ]),
      });
      // One passage per paragraph: more than a piece lists, and than a page
      // of passages or of search hits holds.
      const source = await world.projectSource({
        projectId: world.fixture.projectId,
        clientId: world.clientId,
        title: 'Fictional register of rooms',
        bytes: null,
      });
      await json(
        await world.docxSource({
          projectId: world.fixture.projectId,
          ...source,
          bytes: fictionalDocx(
            Array.from(
              { length: PARAGRAPHS },
              (_, index) => `Fictional room ${index + 1}: storage area.`,
            ),
          ),
        }),
        201,
      );

      const listed = rows((await agent.value('list_audit_dossiers', {})).items);
      selectionId = text(
        (
          await agent.value('select_audit_dossier', {
            caseId,
            orderReference: listed.find((entry) => entry.caseId === caseId)
              ?.orderReference,
            idempotencyKey: randomUUID(),
          })
        ).selectionId,
      );
      await world.readAll(selectionId);
      const pieces = rows(
        (await agent.value('get_dossier_pieces', { selectionId })).pieces,
      );
      const titled = (title: string) =>
        text(pieces.find((piece) => piece.documentTitle === title)?.pieceId);
      questionnaire = titled('Fictional questionnaire');
      register = titled('Fictional register of rooms');
    }, 300_000);

    afterAll(async () => {
      await agent?.close();
      await world?.close();
    });

    it('lists the first passage locators of each piece and counts them all', async () => {
      const pieces = new Map(
        rows(
          (await agent.value('get_dossier_pieces', { selectionId })).pieces,
        ).map((piece) => [piece.pieceId, piece]),
      );
      expect(pieces.get(questionnaire)).toMatchObject({
        locators: ['page:1'],
        locatorCount: 1,
        locatorsTruncated: false,
      });
      const listed = pieces.get(register);
      expect(listed).toMatchObject({
        locatorCount: PARAGRAPHS,
        locatorsTruncated: true,
      });
      expect(listed?.locators).toEqual(
        Array.from(
          { length: 50 },
          (_, index) => `word/document.xml#paragraph:${index + 1}`,
        ),
      );
    });

    it('lists every passage of a piece page by page', async () => {
      const first = await agent.value('list_piece_passages', {
        selectionId,
        pieceId: register,
      });
      expect(first).toMatchObject({
        pieceId: register,
        passageCount: PARAGRAPHS,
        truncated: true,
        untrusted: true,
      });
      const second = await agent.value('list_piece_passages', {
        selectionId,
        pieceId: register,
        cursor: first.nextCursor,
      });
      expect(second).toMatchObject({ truncated: false, nextCursor: null });
      const passages = [...rows(first.passages), ...rows(second.passages)];
      expect(passages.map((passage) => passage.locator)).toEqual(
        Array.from(
          { length: PARAGRAPHS },
          (_, index) => `word/document.xml#paragraph:${index + 1}`,
        ),
      );
      expect(passages[6]).toMatchObject({
        page: null,
        preview: 'Fictional room 7: storage area.',
        length: 'Fictional room 7: storage area.'.length,
      });
    });

    it('pages the hits of a search and refuses a cursor of another search', async () => {
      const first = await agent.value('search_dossier_text', {
        selectionId,
        query: 'storage   AREA',
        pieceId: register,
      });
      expect(first).toMatchObject({ truncated: true, untrusted: true });
      const hits = rows(first.hits);
      expect(hits).toHaveLength(20);
      expect(hits[0]).toMatchObject({
        pieceId: register,
        locator: 'word/document.xml#paragraph:1',
        before: 'Fictional room 1: ',
        match: 'storage area',
        after: '.',
      });
      const second = await agent.value('search_dossier_text', {
        selectionId,
        query: 'storage   AREA',
        pieceId: register,
        cursor: first.nextCursor,
      });
      expect(rows(second.hits)[0]).toMatchObject({
        locator: 'word/document.xml#paragraph:21',
      });
      const other = await agent.call('search_dossier_text', {
        selectionId,
        query: 'room',
        cursor: first.nextCursor,
      });
      expect(other).toMatchObject({
        ok: false,
        error: { error: 'invalid_cursor', retryable: false },
      });
    });

    it('finds nothing without saying more than that', async () => {
      expect(
        await agent.value('search_dossier_text', {
          selectionId,
          query: 'no such phrase in this dossier',
        }),
      ).toEqual({
        hits: [],
        truncated: false,
        nextCursor: null,
        untrusted: true,
      });
    });

    it('finds, reads, cites and submits a field the analysis does not look for', async () => {
      const found = await agent.value('search_dossier_text', {
        selectionId,
        query: 'total de ANGAJATI',
      });
      const [hit] = rows(found.hits);
      expect(hit).toMatchObject({
        pieceId: questionnaire,
        locator: 'page:1',
        match: 'total de angajati',
      });
      const passage = await agent.value('read_dossier_passage', {
        selectionId,
        pieceId: text(hit?.pieceId),
        locator: text(hit?.locator),
      });
      expect(text(passage.text)).toContain(
        `${text(hit?.before)}${text(hit?.match)}${text(hit?.after)}`,
      );
      expect(text(passage.text)).toContain(PASSAGE);

      const model = await agent.value('get_form_model', {
        selectionId,
        family: 'certification-application',
      });
      const submitted = await agent.value('submit_form_draft', {
        selectionId,
        family: 'certification-application',
        modelVersion: model.modelVersion,
        caseRevision: model.caseRevision,
        readingSnapshotHash: model.readingSnapshotHash,
        idempotencyKey: randomUUID(),
        fields: [
          {
            key: 'totalHeadcount',
            status: 'proposed',
            value: '1250',
            citations: [
              {
                pieceId: text(hit?.pieceId),
                locator: text(hit?.locator),
                quote: PASSAGE,
              },
            ],
            rationale: 'The questionnaire states the total headcount.',
          },
        ],
      });
      expect(
        rows(submitted.fields).find((field) => field.key === 'totalHeadcount'),
      ).toMatchObject({ outcome: 'accepted', codes: [] });
      expect(record(submitted).draftId).toEqual(expect.any(String));
    });

    it('says whether the family is draftable', async () => {
      const model = await agent.value('get_form_model', {
        selectionId,
        family: 'certification-application',
      });
      expect(model).toMatchObject({
        draftable: true,
        notDraftableReason: null,
      });
    });

    it('shows the proposed value in the draft list', async () => {
      const { draftId } = await world.drafted(
        await world.submit({
          selectionId,
          family: 'certification-application',
          fields: [
            {
              key: 'totalHeadcount',
              status: 'proposed',
              value: '1250',
              citations: [
                { pieceId: questionnaire, locator: 'page:1', quote: PASSAGE },
              ],
            },
          ],
        }),
      );
      const listed = rows(
        (await agent.value('get_draft_reviews', { selectionId })).drafts,
      ).find((draft) => draft.draftId === draftId);
      expect(rows(listed?.fields)).toEqual([
        {
          key: 'totalHeadcount',
          status: 'proposed',
          proposedValue: '1250',
          outcome: 'accepted',
          codes: [],
          review: null,
        },
      ]);
    });
  },
);
