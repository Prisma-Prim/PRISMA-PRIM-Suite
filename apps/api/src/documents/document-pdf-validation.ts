import { PDFDocument } from 'pdf-lib';
import {
  documentPdfRefused,
  type DocumentPdfRefusalReason,
} from './document-pdf-refusal.js';

/** Inspect PDF structure through the parser; never rewrite the preserved bytes. */
export async function requireDocumentPdfStructure(
  bytes: Buffer,
): Promise<void> {
  const refusal = await structureRefusal(bytes);
  if (refusal) throw documentPdfRefused(refusal);
}

async function structureRefusal(
  bytes: Buffer,
): Promise<DocumentPdfRefusalReason | undefined> {
  try {
    // The parser's own encryption error is a plain Error once compiled, so it
    // cannot be told from a damaged file. Load the document either way and
    // refuse an encrypted one from the state the parser reports.
    const document = await PDFDocument.load(bytes, {
      ignoreEncryption: true,
      throwOnInvalidObject: true,
      updateMetadata: false,
    });
    if (document.isEncrypted) return 'pdf_encrypted';
    // Loading alone can defer invalid catalog/page-tree errors. Traverse the
    // public page API and its inherited media boxes before publishing content.
    const pages = document.getPages();
    if (document.catalog.Pages().Count().asNumber() !== pages.length)
      return 'pdf_unreadable';
    for (const page of pages) page.getMediaBox();
    return undefined;
  } catch {
    // Most protected PDFs keep their objects in encrypted object streams, which
    // no parser can decode; their trailer still names the encryption
    // dictionary in clear.
    return /\/Encrypt\s*(?:\d+\s+\d+\s+R\b|<<)/u.test(bytes.toString('latin1'))
      ? 'pdf_encrypted'
      : 'pdf_unreadable';
  }
}
