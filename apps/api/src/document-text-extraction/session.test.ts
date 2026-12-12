import { strToU8, zipSync } from 'fflate';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { pdfWithNulGlyph } from './hostile-text.test-support.js';
import {
  extractDocumentText,
  openTextExtractionSession,
  type TextExtractionInput,
} from './index.js';

/**
 * Extractions that share one worker give exactly what a worker of their own
 * gives, whatever ran before them in that worker, a terminated one included.
 */

const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const RELATIONSHIPS =
  'http://schemas.openxmlformats.org/package/2006/relationships';

/** A fictional DOCX of these paragraphs and one table row. */
function fictionalDocx(paragraphs: readonly string[], row: readonly string[]) {
  const body =
    paragraphs
      .map((text) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`)
      .join('') +
    `<w:tbl><w:tr>${row
      .map((text) => `<w:tc><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`)
      .join('')}</w:tr></w:tbl>`;
  const parts = {
    '[Content_Types].xml': `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
    '_rels/.rels': `<Relationships xmlns="${RELATIONSHIPS}"><Relationship Id="root" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/_rels/document.xml.rels': `<Relationships xmlns="${RELATIONSHIPS}"></Relationships>`,
    'word/document.xml': `<?xml version="1.0"?><w:document xmlns:w="${WORD}"><w:body>${body}</w:body></w:document>`,
  };
  return zipSync(
    Object.fromEntries(
      Object.entries(parts).map(([name, xml]) => [name, strToU8(xml)]),
    ),
  );
}

async function fictionalPdf(pages: readonly (string | null)[]) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (const text of pages) {
    const page = pdf.addPage();
    if (text !== null) page.drawText(text, { font, x: 40, y: 700 });
  }
  return pdf.save();
}

async function inputs(): Promise<TextExtractionInput[]> {
  return [
    {
      kind: 'pdf',
      bytes: await fictionalPdf([
        'FICTIONAL APPLICATION - no official value',
        'Legal name: Lactis Demo SRL',
      ]),
    },
    { kind: 'pdf', bytes: await fictionalPdf(['Readable page', null]) },
    { kind: 'pdf', bytes: await fictionalPdf([null]) },
    { kind: 'pdf', bytes: new Uint8Array([1, 2, 3]) },
    { kind: 'pdf', bytes: pdfWithNulGlyph() },
    {
      kind: 'docx',
      bytes: fictionalDocx(
        ['Denumire: Lactis Demo SRL', 'Адрес: ул. Вымышленная 1'],
        ['Scope', 'Production of fictional cheese'],
      ),
    },
    { kind: 'docx', bytes: new Uint8Array([80, 75, 3, 4, 0]) },
  ];
}

describe('a text extraction session', () => {
  it('gives each extraction exactly what a worker of its own gives, in any order', async () => {
    const all = await inputs();
    const alone = [];
    for (const input of all) alone.push(await extractDocumentText(input));
    // Every outcome a worker gives, a failed parse included.
    expect(new Set(alone.map((result) => result.state))).toEqual(
      new Set(['complete', 'partial', 'unreadable', 'failed']),
    );

    const session = openTextExtractionSession();
    try {
      const shared = [];
      for (const input of all) shared.push(await session.extract(input));
      expect(shared).toEqual(alone);
      // The same worker again, in reverse: no state carries over.
      const reversed = [];
      for (const input of [...all].reverse())
        reversed.push(await session.extract(input));
      expect(reversed.reverse()).toEqual(alone);
    } finally {
      await session.close();
    }
  });

  it('starts a new worker after one that missed its time limit, with the same results', async () => {
    const [first, second] = await inputs();
    if (!first || !second) throw new Error('Expected two inputs.');
    const expected = await extractDocumentText(second);
    const session = openTextExtractionSession();
    try {
      expect(await session.extract({ ...first, timeoutMs: 1 })).toEqual({
        state: 'failed',
        parserVersion: expected.parserVersion,
        passages: [],
        issues: [{ code: 'time_limit', locator: null }],
        unitsTotal: 0,
        unitsReadable: 0,
      });
      expect(await session.extract(second)).toEqual(expected);
      expect(await session.extract(second)).toEqual(expected);
    } finally {
      await session.close();
    }
    await expect(session.extract(second)).rejects.toThrow(
      'The extraction session is closed.',
    );
  });
});
