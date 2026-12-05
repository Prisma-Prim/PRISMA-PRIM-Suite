import { describe, expect, it } from 'vitest';
import { casePieces } from './agent-review-response';

// Fictional pieces of one Case; no real Client data.
const CASE_ID = '00000000-0000-4000-8000-000000005801';

function piece(index: number) {
  return {
    pieceId: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    documentTitle: `Fictional piece ${index}`,
    category: 'document:questionnaire',
    versionNumber: 1,
    kind: 'pdf',
    state: 'readable',
    unitsTotal: 1,
    unitsReadable: 1,
    sha256: 'a'.repeat(64),
    provenance: 'as_uploaded',
    origin: 'received',
    approval: 'official',
    declarations: [],
  };
}

function dossier(count: number) {
  return {
    caseId: CASE_ID,
    originalsEstablished: false,
    canDeclare: true,
    pieces: Array.from({ length: count }, (_, index) => piece(index + 1)),
  };
}

describe('Case pieces reader', () => {
  it('reads a dossier of as many pieces as the server lists, 1000', () => {
    expect(casePieces(dossier(1000)).pieces).toHaveLength(1000);
  });

  it('refuses a list longer than the server ever sends', () => {
    expect(() => casePieces(dossier(1001))).toThrow();
  });
});
