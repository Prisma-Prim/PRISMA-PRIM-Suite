import {
  ConflictException,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { DOCUMENT_TEXT_MAX_SOURCE_BYTES } from '../document-text-extraction/index.js';

/** Intake and the active Project selection each have their own budget. */
export const DOSSIER_LIMITS = {
  items: 25,
  fileBytes: DOCUMENT_TEXT_MAX_SOURCE_BYTES,
  batchBytes: 100 * 1024 * 1024,
} as const;

export class DossierSelectionTooLarge extends ConflictException {
  constructor() {
    super({
      statusCode: 409,
      error: 'Conflict',
      code: 'dossier_analysis_total_too_large',
      message: `Selected sources exceed the ${DOSSIER_LIMITS.batchBytes / 1024 ** 2} MiB analysis limit.`,
    });
  }
}

function selectionSize(current: readonly { size: number }[]) {
  return current.reduce((sum, row) => sum + row.size, 0);
}

/** Before loading PDFs, reject inconsistent stored selections without disclosing hidden sources. */
export function requireStoredSelectionBounds(
  current: readonly { size: number }[],
) {
  if (
    current.length > DOSSIER_LIMITS.items ||
    selectionSize(current) > DOSSIER_LIMITS.batchBytes
  )
    throw new NotFoundException();
}

/** Call only after checking visibility of the selection and proposed source. */
export function requireSelectionCapacity(
  current: readonly { size: number }[],
  adding: { kind: 'pdf' | 'docx'; size: number },
) {
  if (current.length >= DOSSIER_LIMITS.items)
    throw new ConflictException('The source limit has been reached.');
  if (adding.size > DOSSIER_LIMITS.fileBytes[adding.kind]) {
    if (adding.kind === 'pdf')
      throw new PayloadTooLargeException({
        statusCode: 413,
        error: 'Payload Too Large',
        code: 'dossier_analysis_pdf_too_large',
        message: `The preserved PDF exceeds the ${DOSSIER_LIMITS.fileBytes.pdf / 1024 ** 2} MiB bound of one analysis source. It stays preserved. Select a smaller copy or another document.`,
      });
    throw new PayloadTooLargeException();
  }
  if (selectionSize(current) + adding.size > DOSSIER_LIMITS.batchBytes)
    throw new DossierSelectionTooLarge();
}
