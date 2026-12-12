import { expect, it } from 'vitest';
import { readSigningPdfReference } from './reported-signing-response';
import { signingPdf } from './reported-signing.fixture';

it('reads a conserved signing PDF of exactly 25 MiB and refuses one byte more', () => {
  const bound = 25 * 1024 * 1024;
  expect(readSigningPdfReference({ ...signingPdf, size: bound }).size).toBe(
    bound,
  );
  expect(() =>
    readSigningPdfReference({ ...signingPdf, size: bound + 1 }),
  ).toThrow();
});
