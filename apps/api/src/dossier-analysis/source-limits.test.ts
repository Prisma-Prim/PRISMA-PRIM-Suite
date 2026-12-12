import {
  ConflictException,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  requireSelectionCapacity,
  requireStoredSelectionBounds,
} from './source-limits.js';

describe('Dossier source selection limits', () => {
  const mib = 1024 * 1024;
  const pdf = { kind: 'pdf', size: 25 * mib } as const;
  const docx = { kind: 'docx', size: 5 * mib } as const;

  it('admits a mixed selection of exactly 100 MiB and checks the same limit on recapture', () => {
    const selected = [pdf, pdf, pdf, docx, docx, docx, docx];
    expect(() => requireSelectionCapacity(selected, docx)).not.toThrow();
    const full = [...selected, docx];
    expect(() => requireStoredSelectionBounds(full)).not.toThrow();
    for (const kind of ['pdf', 'docx'] as const) {
      const extra = { kind, size: 1 };
      expect(() => requireStoredSelectionBounds([...full, extra])).toThrow(
        NotFoundException,
      );
      const check = () => requireSelectionCapacity(full, extra);
      expect(check).toThrow(ConflictException);
      expect(check).toThrow(
        expect.objectContaining({
          response: {
            statusCode: 409,
            error: 'Conflict',
            code: 'dossier_analysis_total_too_large',
            message: 'Selected sources exceed the 100 MiB analysis limit.',
          },
        }),
      );
    }
  });

  it('preserves the single PDF refusal independently of cumulative size', () => {
    const check = () =>
      requireSelectionCapacity([], { ...pdf, size: pdf.size + 1 });
    expect(check).toThrow(PayloadTooLargeException);
    expect(check).toThrow(
      expect.objectContaining({
        response: {
          statusCode: 413,
          error: 'Payload Too Large',
          code: 'dossier_analysis_pdf_too_large',
          message:
            'The preserved PDF exceeds the 25 MiB bound of one analysis source. It stays preserved. Select a smaller copy or another document.',
        },
      }),
    );
    expect(() =>
      requireSelectionCapacity([], { ...docx, size: docx.size + 1 }),
    ).toThrow(PayloadTooLargeException);
  });

  it('keeps the count limit even for small files', () => {
    const small = { kind: 'pdf', size: 10 } as const;
    const selected = Array.from({ length: 25 }, () => small);
    expect(() => requireStoredSelectionBounds(selected)).not.toThrow();
    expect(() => requireStoredSelectionBounds([...selected, small])).toThrow(
      NotFoundException,
    );
    expect(() => requireSelectionCapacity(selected, small)).toThrow(
      'The source limit has been reached.',
    );
  });
});
