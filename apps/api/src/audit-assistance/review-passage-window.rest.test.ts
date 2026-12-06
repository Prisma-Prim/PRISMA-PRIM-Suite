import { createHash } from 'node:crypto';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  fictionalPdf,
  json,
  openCoverageWorld,
  record,
  rows,
  text,
  viewField,
  type CoverageWorld,
} from './audit-agent-coverage.test-support.js';

/**
 * The human channel shows each citation with a bounded window of its passage
 * around the exact quote (agent audit assistance contract, "Human channel
 * shapes"), so a page of any length never makes the proposals register
 * unreadable: the window keeps the quote exact, states where it lies in the
 * passage and whether it is cut, and the passage hash stays the whole
 * passage's. Fictional data only.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000004001';
const LEGAL_LINE = 'Legal name: Lactis Demo SRL';
const SCOPE_LINE = 'Scope: Production of pasteurised milk and yoghurt';
const ARCHIVE_HEADCOUNT = 'Archive headcount: 1 250 workers.';
const CURRENT_HEADCOUNT = 'Current headcount: 250 workers.';
/** The most the Clarity decoder reads of one passage. */
const CLARITY_PASSAGE_LIMIT = 200_000;
const FILLER_LINES = 2100;

/** One page of 2100 filler lines, about 250,000 characters, with the quoted line in the middle. */
async function oversizedPagePdf(): Promise<Uint8Array<ArrayBuffer>> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const instant = new Date('2026-01-15T00:00:00Z');
  pdf.setCreationDate(instant);
  pdf.setModificationDate(instant);
  const page = pdf.addPage([595, 842]);
  const citedLines = new Map([
    [0, ARCHIVE_HEADCOUNT],
    [50, CURRENT_HEADCOUNT],
    [FILLER_LINES / 2, LEGAL_LINE],
  ]);
  for (let index = 0; index < FILLER_LINES; index += 1) {
    const line =
      citedLines.get(index) ??
      `Fictional filler line ${String(index).padStart(4, '0')} of an oversized questionnaire page, without any official value at all.`;
    page.drawText(line, { x: 10, y: 835 - index * 0.39, size: 1, font });
  }
  return new Uint8Array(await pdf.save({ useObjectStreams: false }));
}

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: bounded passage windows',
  { timeout: 180_000 },
  () => {
    let world: CoverageWorld;
    let caseId = '';
    let selectionId = '';
    let draftId = '';
    let longPiece = '';
    let shortPiece = '';

    /** The whole passage, read part by part as the agent channel serves it. */
    async function fullPassage(pieceId: string) {
      const parts: string[] = [];
      let offset: unknown = 0;
      let part: Record<string, unknown> = {};
      while (typeof offset === 'number') {
        const query = new URLSearchParams({
          pieceId,
          locator: 'page:1',
          offset: String(offset),
        });
        part = await json(
          await world.agent(`/selections/${selectionId}/passages?${query}`),
          200,
        );
        parts.push(text(part.text));
        offset = part.nextOffset;
      }
      const whole = parts.join('');
      expect(whole.length).toBe(part.length);
      expect(createHash('sha256').update(whole, 'utf8').digest('hex')).toBe(
        part.sha256,
      );
      return { text: whole, sha256: part.sha256 };
    }

    async function citedPassage(fieldKey: string) {
      const field = viewField(await world.draftView(caseId, draftId), fieldKey);
      const [citation] = rows(field.citations);
      return record(citation?.passage);
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_passage_window',
        workspaceId: WORKSPACE_ID,
      });
      caseId = await world.fixture.caseWithApplication();
      await world.attachPdf({
        caseId,
        role: 'questionnaire',
        title: 'Fictional oversized questionnaire',
        bytes: await oversizedPagePdf(),
      });
      await world.attachPdf({
        caseId,
        role: 'evidence',
        title: 'Fictional short evidence',
        bytes: await fictionalPdf([
          ['FICTIONAL EVIDENCE - no official value', SCOPE_LINE],
        ]),
      });
      selectionId = await world.select(caseId);
      await world.readAll(selectionId);
      const pieces = rows((await world.pieces(selectionId)).pieces);
      longPiece = text(
        pieces.find(
          (entry) =>
            entry.documentTitle === 'Fictional oversized questionnaire',
        )?.pieceId,
      );
      shortPiece = text(
        pieces.find(
          (entry) => entry.documentTitle === 'Fictional short evidence',
        )?.pieceId,
      );
      draftId = (
        await world.drafted(
          await world.submit({
            selectionId,
            family: 'certification-application',
            fields: [
              {
                key: 'declaredLegalName',
                status: 'proposed',
                value: 'Lactis Demo SRL',
                citations: [
                  { pieceId: longPiece, locator: 'page:1', quote: LEGAL_LINE },
                ],
              },
              {
                key: 'requestedScope',
                status: 'proposed',
                value: 'Production of pasteurised milk and yoghurt',
                citations: [
                  { pieceId: shortPiece, locator: 'page:1', quote: SCOPE_LINE },
                ],
              },
            ],
          }),
        )
      ).draftId;
    }, 240_000);

    afterAll(async () => {
      await world?.close();
    });

    it('shows a window of a passage over the Clarity limit around its exact quote', async () => {
      const full = await fullPassage(longPiece);
      const whole = text(full.text);
      expect(whole.length).toBeGreaterThan(CLARITY_PASSAGE_LIMIT);
      const passage = await citedPassage('declaredLegalName');
      const window = text(passage.text);
      expect(window.length).toBeLessThanOrEqual(2 * 2000 + LEGAL_LINE.length);
      expect(window).toContain(LEGAL_LINE);
      expect(passage).toMatchObject({
        sha256: full.sha256,
        truncated: true,
      });
      const start = Number(passage.start);
      const end = Number(passage.end);
      expect(start).toBeGreaterThan(0);
      expect(end).toBeLessThan(whole.length);
      expect(whole.slice(start, end)).toBe(window);
      // Cut at word boundaries: the window starts and ends on whole words.
      expect(/\s/u.test(whole.charAt(start - 1))).toBe(true);
      expect(/\s/u.test(whole.charAt(end))).toBe(true);
    });

    it('shows a short passage whole', async () => {
      const full = await fullPassage(shortPiece);
      expect(await citedPassage('requestedScope')).toEqual({
        text: full.text,
        sha256: full.sha256,
        start: 0,
        end: text(full.text).length,
        truncated: false,
      });
    });

    it('shows the occurrence that grounds a repeated numeric quote', async () => {
      const submitted = await world.drafted(
        await world.submit({
          selectionId,
          family: 'certification-application',
          fields: [
            {
              key: 'totalHeadcount',
              status: 'proposed',
              value: '250',
              citations: [
                { pieceId: longPiece, locator: 'page:1', quote: '250' },
              ],
            },
          ],
        }),
      );
      expect(submitted.fields).toMatchObject({
        totalHeadcount: { outcome: 'accepted', codes: [] },
      });
      const field = viewField(
        await world.draftView(caseId, submitted.draftId),
        'totalHeadcount',
      );
      const [citation] = rows(field.citations);
      const window = text(record(citation?.passage).text);
      expect({
        archive: window.includes(ARCHIVE_HEADCOUNT),
        current: window.includes(CURRENT_HEADCOUNT),
      }).toEqual({ archive: false, current: true });
    });
  },
);
