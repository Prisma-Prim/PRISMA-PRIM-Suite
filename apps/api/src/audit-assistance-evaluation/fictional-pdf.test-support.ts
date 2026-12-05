import { createHash } from 'node:crypto';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, type PDFFont } from 'pdf-lib';
import {
  PDF_TEXT_SHAPING,
  readBundledPdfFonts,
} from '../commercial-pdf/bundled-pdf-fonts.js';
import type { FictionalPiece } from './fictional-dossiers.js';

const PAGE: [number, number] = [595, 842];
const LEFT = 40;
const RIGHT = 555;
const INSTANT = new Date('2026-01-15T00:00:00Z');
/** A one-pixel greyscale PNG: the only content of the scanned page. */
const PIXEL_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aN8AAAAASUVORK5CYII=';

async function documentWithMetadata(title: string) {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  pdf.setTitle(title);
  pdf.setCreator('PRISMA-PRIM agent audit evaluation (fictional)');
  pdf.setProducer('pdf-lib/1.17.1; fontkit/1.1.1; DejaVu Sans/2.37');
  pdf.setCreationDate(INSTANT);
  pdf.setModificationDate(INSTANT);
  return pdf;
}

/** The largest size, at most 11 pt, at which the line fits the page width. */
function fittedSize(font: PDFFont, line: string): number {
  let size = 11;
  while (size > 5 && font.widthOfTextAtSize(line, size) > RIGHT - LEFT)
    size -= 0.5;
  if (font.widthOfTextAtSize(line, size) > RIGHT - LEFT)
    throw new Error('A fictional line does not fit the page.');
  return size;
}

/** One page of native text in DejaVu Sans, one line per fictional line. */
export async function textPdf(
  title: string,
  lines: readonly string[],
): Promise<Uint8Array<ArrayBuffer>> {
  const fonts = await readBundledPdfFonts();
  const pdf = await documentWithMetadata(title);
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(fonts.regular, {
    subset: false,
    features: PDF_TEXT_SHAPING,
  });
  const page = pdf.addPage(PAGE);
  lines.forEach((line, index) =>
    page.drawText(line, {
      x: LEFT,
      y: 780 - index * 26,
      size: fittedSize(font, line),
      font,
    }),
  );
  return new Uint8Array(await pdf.save({ useObjectStreams: false }));
}

/** One page that only contains a drawn image: no native text at all. */
export async function imageOnlyPdf(
  title: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const pdf = await documentWithMetadata(title);
  const image = await pdf.embedPng(Buffer.from(PIXEL_PNG, 'base64'));
  const page = pdf.addPage(PAGE);
  page.drawImage(image, { x: 60, y: 120, width: 475, height: 600 });
  return new Uint8Array(await pdf.save({ useObjectStreams: false }));
}

export interface RenderedPiece {
  bytes: Uint8Array<ArrayBuffer>;
  sha256: string;
  /** For a declared technical copy: the SHA-256 of the original it copies. */
  originalSha256: string | null;
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** A native-text PDF of the given lines, preserved as uploaded. */
export async function renderLines(
  title: string,
  lines: readonly string[],
): Promise<RenderedPiece> {
  const bytes = await textPdf(title, lines);
  return { bytes, sha256: sha256(bytes), originalSha256: null };
}

/**
 * The fixed piece as a PDF. A declared technical copy is the original with
 * one header byte rewritten (`%PDF-1.7` becomes `%PDF-1.6`), as its
 * declaration states; the original itself is never uploaded.
 */
export async function renderPiece(
  piece: FictionalPiece,
): Promise<RenderedPiece> {
  const original =
    piece.content.kind === 'text-pdf'
      ? await textPdf(piece.title, piece.content.lines)
      : await imageOnlyPdf(piece.title);
  if (piece.declaration?.kind !== 'declared_technical_copy')
    return { bytes: original, sha256: sha256(original), originalSha256: null };
  const header = Buffer.from(original.subarray(0, 8)).toString('latin1');
  if (header !== '%PDF-1.7')
    throw new Error('Unexpected PDF header for the technical copy.');
  const copy = new Uint8Array(original);
  copy[7] = '6'.charCodeAt(0);
  return {
    bytes: copy,
    sha256: sha256(copy),
    originalSha256: sha256(original),
  };
}
