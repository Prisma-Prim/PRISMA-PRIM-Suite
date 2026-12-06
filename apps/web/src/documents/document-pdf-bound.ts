/**
 * The server's bound on one preserved native Document PDF (ADR 0008). Every
 * screen that validates or downloads such a PDF reads it here.
 */
export const MAXIMUM_DOCUMENT_PDF_BYTES = 10 * 1024 * 1024;
