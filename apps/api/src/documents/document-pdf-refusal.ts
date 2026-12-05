import { BadRequestException } from '@nestjs/common';

/**
 * Each cause of a `document_pdf_invalid` refusal, with what the uploader
 * corrects. A reason describes only the request the caller sent, never a
 * stored Document, a Version or another tenant.
 */
const DOCUMENT_PDF_REFUSALS = {
  upload_request_malformed:
    'The upload request is malformed. Reload the page, then send the file again.',
  media_type_not_pdf: 'The file is not sent as a PDF. Choose a PDF file.',
  file_name_not_pdf:
    'The file name must end in .pdf after at least one character. Rename the file.',
  file_name_too_long:
    'The file name has more than 120 characters. Shorten the file name.',
  file_name_unsafe:
    'The file name starts or ends with a space, or holds a slash, a backslash or an invisible character. Rename the file.',
  transfer_incomplete:
    'The file did not arrive completely. Send the file again.',
  file_empty: 'The file is empty. Choose the complete PDF.',
  pdf_header_missing:
    'The file does not start with a PDF header. Export the document as PDF again.',
  pdf_end_missing:
    'The file does not end with the PDF end marker, so it may be cut off. Get the complete file again.',
  pdf_encrypted:
    'The PDF is encrypted or protected by a password. Send a copy without protection.',
  pdf_unreadable:
    'The PDF structure cannot be read, so the file may be damaged. Export the document as PDF again.',
} as const;

export type DocumentPdfRefusalReason = keyof typeof DOCUMENT_PDF_REFUSALS;

/** One stable code for every refused PDF; the reason names its cause. */
export function documentPdfRefused(
  reason: DocumentPdfRefusalReason,
): BadRequestException {
  return new BadRequestException({
    code: 'document_pdf_invalid',
    reason,
    message: DOCUMENT_PDF_REFUSALS[reason],
  });
}
