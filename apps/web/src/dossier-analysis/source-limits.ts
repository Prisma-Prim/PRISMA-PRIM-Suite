import { MAXIMUM_DOCUMENT_PDF_BYTES } from '../documents/document-pdf-bound';

/** Analysis counts original bytes for both individual selections and intake batches. */
export const MAX_SOURCE_BYTES = {
  pdf: MAXIMUM_DOCUMENT_PDF_BYTES,
  docx: 5 * 1024 ** 2,
} as const;
export const MAX_ANALYSIS_BYTES = 100 * 1024 ** 2;
export const sourceMebibytes = {
  pdf: MAX_SOURCE_BYTES.pdf / 1024 ** 2,
  docx: MAX_SOURCE_BYTES.docx / 1024 ** 2,
  total: MAX_ANALYSIS_BYTES / 1024 ** 2,
} as const;
