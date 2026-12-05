import { PDFDocument } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applicationFacts } from '../certification/certification.test-support.js';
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
 * A reader must never reject a value the server can legitimately produce.
 * Each case builds, through PRISMA's public routes, a fictional dossier at a
 * limit the server allows, then reads it through the prisma-audit-agent MCP
 * server against the real API: the call answers, and whatever the server
 * leaves out is said to be left out.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000004201';

/** A 1×1 PNG: drawn alone, it makes a page without native text. */
const PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

/**
 * Pages with an image and a drawn rectangle and no text: the reader records
 * three issues per page (image, vector and no native text).
 */
async function noisyPdf(pages: number): Promise<Uint8Array<ArrayBuffer>> {
  const pdf = await PDFDocument.create();
  const instant = new Date('2026-01-15T00:00:00Z');
  pdf.setCreationDate(instant);
  pdf.setModificationDate(instant);
  const image = await pdf.embedPng(PIXEL_PNG);
  for (let index = 0; index < pages; index += 1) {
    const page = pdf.addPage([595, 842]);
    page.drawImage(image, { x: 60, y: 300, width: 400, height: 400 });
    page.drawRectangle({ x: 40, y: 40, width: 100, height: 50 });
  }
  return new Uint8Array(await pdf.save({ useObjectStreams: false }));
}

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: MCP readers accept every value the server produces',
  { timeout: 600_000 },
  () => {
    let world: CoverageWorld;
    let agent: LiveAgent;
    let dossierSelection = '';
    let sitesSelection = '';

    async function docx(title: string, paragraphs: readonly string[]) {
      const source = await world.projectSource({
        projectId: world.fixture.projectId,
        clientId: world.clientId,
        title,
        bytes: null,
      });
      await json(
        await world.docxSource({
          projectId: world.fixture.projectId,
          ...source,
          bytes: fictionalDocx(paragraphs),
        }),
        201,
      );
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_mcp_reader_limits',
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

      // One dossier at the reading and analysis limits.
      const caseId = await world.fixture.caseWithApplication();
      await world.attachPdf({
        caseId,
        role: 'other',
        title: 'Fictional scanned annex with drawings',
        bytes: await noisyPdf(170),
      });
      // 201 candidates for one field in one piece.
      await docx(
        'Fictional list of former names',
        Array.from(
          { length: 201 },
          (_, index) => `Legal name: Fictional Former Name ${index + 1} SRL`,
        ),
      );
      // 33 pieces naming the legal entity differently: 528 comparisons. They
      // are Case attachments: a Project holds at most 25 analysis sources.
      for (let index = 1; index <= 33; index += 1)
        await world.attachPdf({
          caseId,
          role: 'other',
          title: `Fictional supplier declaration ${index}`,
          bytes: await fictionalPdf([
            [`Legal name: Fictional Supplier ${index} SRL`],
          ]),
        });
      // One candidate whose value and quote are 4050 characters long.
      await docx('Fictional long address', [
        `Address: ${'Str. Exemplu '.repeat(311)}1234567`,
      ]);
      dossierSelection = await world.select(caseId);
      await world.readAll(dossierSelection);

      // A native application at the native limits: 20 sites of 500 + 500.
      const sitesCase = await world.fixture.caseWithApplication(
        applicationFacts({
          sites: Array.from({ length: 20 }, (_, index) => ({
            address: `${String(index).padStart(2, '0')} ${'A'.repeat(497)}`,
            activity: 'B'.repeat(500),
          })),
        }),
      );
      sitesSelection = await world.select(sitesCase);
    }, 600_000);

    afterAll(async () => {
      await agent?.close();
      await world?.close();
    });

    it('lists the pieces of a dossier with a piece of more than 500 reading issues', async () => {
      const result = await agent.call('get_dossier_pieces', {
        selectionId: dossierSelection,
      });
      expect(result.ok, JSON.stringify(result)).toBe(true);
      if (!result.ok) return;
      const noisy = rows(result.value.pieces).find(
        (piece) =>
          piece.documentTitle === 'Fictional scanned annex with drawings',
      );
      expect(noisy).toMatchObject({
        state: 'unreadable',
        issuesTruncated: true,
      });
      const counts = rows(noisy?.issueCounts);
      expect(
        counts.reduce(
          (sum, entry) =>
            sum + (typeof entry.count === 'number' ? entry.count : 0),
          0,
        ),
      ).toBe(510);
      expect(counts).toEqual(
        expect.arrayContaining([
          { code: 'image_content', count: 170 },
          { code: 'vector_content', count: 170 },
          { code: 'no_native_text', count: 170 },
        ]),
      );
    });

    it('returns the findings of a field with more candidates and comparisons than one reply lists', async () => {
      const result = await agent.call('get_dossier_findings', {
        selectionId: dossierSelection,
        field: 'legalName',
      });
      expect(result.ok, JSON.stringify(result)).toBe(true);
      if (!result.ok) return;
      const [legalName] = rows(result.value.fields);
      expect(legalName).toMatchObject({
        field: 'legalName',
        candidatesTruncated: true,
        comparisonsTruncated: true,
      });
      expect(rows(legalName?.candidates).length).toBeGreaterThan(0);
      expect(rows(legalName?.comparisons).length).toBeGreaterThan(0);
    });

    it('continues a cut field on the next findings page, once each', async () => {
      const seen: string[] = [];
      let cursor: unknown;
      let pages = 0;
      do {
        const page = await agent.value('get_dossier_findings', {
          selectionId: dossierSelection,
          field: 'legalName',
          ...(cursor === undefined ? {} : { cursor }),
        });
        pages += 1;
        const [legalName] = rows(page.fields);
        expect(legalName?.field).toBe('legalName');
        for (const candidate of rows(legalName?.candidates))
          seen.push(JSON.stringify(candidate));
        cursor = page.nextCursor ?? undefined;
        expect(page.truncated).toBe(cursor !== undefined);
      } while (cursor !== undefined && pages < 10);
      expect(pages).toBeGreaterThan(1);
      expect(cursor).toBeUndefined();
      expect(new Set(seen).size).toBe(seen.length);
      // The 201 former names and the 33 suppliers, at least.
      expect(seen.length).toBeGreaterThanOrEqual(234);
    });

    it('returns a finding whose quote is longer than 4000 characters', async () => {
      const result = await agent.call('get_dossier_findings', {
        selectionId: dossierSelection,
        field: 'address',
      });
      expect(result.ok, JSON.stringify(result)).toBe(true);
      if (!result.ok) return;
      const [address] = rows(result.value.fields);
      const long = rows(address?.candidates).find(
        (candidate) => text(candidate.quote).length === 4050,
      );
      expect(long).toBeDefined();
    });

    it('returns the form model of a native application with twenty full sites', async () => {
      const result = await agent.call('get_form_model', {
        selectionId: sitesSelection,
        family: 'certification-application',
      });
      expect(result.ok, JSON.stringify(result)).toBe(true);
      if (!result.ok) return;
      const sites = text(record(result.value.nativeValues).sites);
      expect(sites.length).toBe(20 * (500 + 3 + 500) + 19);
    });
  },
);
