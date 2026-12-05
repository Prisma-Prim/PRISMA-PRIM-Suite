import { MAXIMUM_DOCUMENT_PDF_BYTES } from './use-verified-pdf-download';

/** The causes the server states with a `document_pdf_invalid` refusal. */
const statedRefusals = [
  'upload_request_malformed',
  'media_type_not_pdf',
  'file_name_not_pdf',
  'file_name_too_long',
  'file_name_unsafe',
  'transfer_incomplete',
  'file_empty',
  'pdf_header_missing',
  'pdf_end_missing',
  'pdf_encrypted',
  'pdf_unreadable',
] as const;

/**
 * Why a PDF is refused: a cause the server states, a size only the browser
 * refuses under this code, or no cause this interface knows.
 */
export type DocumentPdfRefusal =
  (typeof statedRefusals)[number] | 'too_large' | 'unspecified';

/** What the browser can tell before sending; file names in the server's order. */
export function selectedPdfRefusal(file: File): DocumentPdfRefusal | undefined {
  if (file.type !== 'application/pdf') return 'media_type_not_pdf';
  if (file.size < 1) return 'file_empty';
  if (file.size > MAXIMUM_DOCUMENT_PDF_BYTES) return 'too_large';
  if (file.name !== file.name.trim() || /[\p{Cc}\p{Cf}/\\]/u.test(file.name))
    return 'file_name_unsafe';
  if (file.name.length < 5 || !/\.pdf$/iu.test(file.name))
    return 'file_name_not_pdf';
  if (file.name.length > 120) return 'file_name_too_long';
  return undefined;
}

/** The cause a refused upload states; another code or reason stays unspecified. */
export function statedPdfRefusal(refusal: {
  code?: string;
  reason?: string;
}): DocumentPdfRefusal {
  if (refusal.code !== 'document_pdf_invalid') return 'unspecified';
  return (
    statedRefusals.find((known) => known === refusal.reason) ?? 'unspecified'
  );
}
