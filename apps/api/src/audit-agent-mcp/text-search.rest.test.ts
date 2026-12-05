import { randomUUID } from 'node:crypto';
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
  },
);
