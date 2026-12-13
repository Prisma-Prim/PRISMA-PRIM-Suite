import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { DossierPiece, DossierView } from './dossier-pieces.js';
import { dossierFindings } from './findings.js';

function readablePiece(
  id: string,
  documentTitle: string,
  provenance: DossierPiece['provenance'],
  text: string,
): DossierPiece {
  const sha256 = 'a'.repeat(64);
  return {
    pieceId: id,
    documentId: `${id}-document`,
    documentTitle,
    documentType: 'questionnaire',
    versionId: `${id}-version`,
    versionNumber: 1,
    versionStatus: 'official',
    category: 'document:questionnaire',
    source: {
      kind: 'pdf',
      caseId: null,
      attachmentId: null,
      representationId: `${id}-pdf`,
      fileName: `${id}.pdf`,
      size: 1024,
      sha256,
    },
    sha256,
    readingId: `${id}-reading`,
    provenance,
    reading: {
      id: `${id}-reading`,
      parserVersion: 'fictional-parser',
      attempts: 1,
      state: 'readable',
      unitsTotal: 1,
      unitsReadable: 1,
      issues: [],
      passages: [
        {
          locator: 'page:1',
          page: 1,
          text,
          sha256: createHash('sha256').update(text).digest('hex'),
        },
      ],
    },
    state: 'readable',
    attemptsUsed: 1,
    attemptsLeft: 0,
  };
}

describe('dossierFindings', () => {
  it('keeps the received address when generated names fill the candidate limit', () => {
    const generated = Array.from(
      { length: 500 },
      (_, index) =>
        `Legal name: Generated ${String(index + 1).padStart(3, '0')}`,
    ).join('\n');
    const address = 'Address: str. Evidence 1';
    const view: DossierView = {
      pieces: [
        readablePiece(
          'generated',
          'A generated',
          'declared_generated',
          generated,
        ),
        readablePiece('received', 'Z received', 'as_uploaded', address),
      ],
      counts: {
        pending: 0,
        readable: 2,
        partial: 0,
        unreadable: 0,
        failed: 0,
        not_evaluated: 0,
      },
      toRead: 0,
      provenanceCounts: {
        as_uploaded: 1,
        declared_original: 0,
        declared_technical_copy: 0,
        declared_generated: 1,
      },
      originalsEstablished: false,
      dossierState: 'complete',
      wholeDossierVisible: true,
      readingSnapshotHash: 'b'.repeat(64),
    };

    const [finding] = dossierFindings(view, 'address').fields;
    expect(finding).toMatchObject({
      field: 'address',
      evidence: 'found',
      analysisComplete: true,
      candidates: [
        {
          value: 'str. Evidence 1',
          pieceId: 'received',
          locator: 'page:1',
          quote: 'str. Evidence 1',
          origin: 'received',
        },
      ],
    });

    const [names] = dossierFindings(view, 'legalName').fields;
    expect(names?.candidates).toHaveLength(499);
    expect(names?.candidates[0]).toMatchObject({
      value: 'Generated 001',
      origin: 'generated',
    });
  });
});
