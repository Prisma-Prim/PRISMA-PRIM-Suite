import { DOCUMENT_TEXT_PARSER_VERSION } from '../document-text-extraction/index.js';
import {
  analyzeDossier,
  FIELDS,
  type EvidenceSource,
  type FieldName,
} from '../dossier-analysis-engine/index.js';
import type { EngineFieldEvidence } from './draft-validation.js';
import {
  pieceOrigin,
  type DossierPiece,
  type DossierView,
  type PieceProvenance,
  type ReadingState,
} from './dossier-pieces.js';

/** PRD §6.1 facts of the cited piece: declared nature, origin and native approval. */
export interface PieceFacts {
  provenance: PieceProvenance;
  origin: 'received' | 'generated';
  approval: DossierPiece['versionStatus'];
  sha256: string | null;
}

export function pieceFacts(piece: DossierPiece): PieceFacts {
  return {
    provenance: piece.provenance,
    origin: pieceOrigin(piece.provenance),
    approval: piece.versionStatus,
    sha256: piece.sha256,
  };
}

export interface FindingCandidate extends PieceFacts {
  value: string;
  pieceId: string;
  category: string;
  locator: string;
  quote: string;
}

export interface FindingComparison {
  outcome: 'match' | 'conflict' | 'clarify';
  basis: 'literal' | 'normalized' | 'prose';
  values: { value: string; pieceId: string; locator: string }[];
}

export interface FieldFinding {
  field: FieldName;
  evidence: 'found' | 'none_in_readable' | 'not_establishable';
  candidates: FindingCandidate[];
  comparisons: FindingComparison[];
}

export interface DossierFindings {
  absenceEstablished: boolean;
  fields: FieldFinding[];
}

const EXTRACTION_STATE = {
  readable: 'complete',
  partial: 'partial',
  unreadable: 'unreadable',
  failed: 'failed',
} as const satisfies Record<
  ReadingState,
  EvidenceSource['extraction']['state']
>;

/** Evidence sources of the readable passages of a dossier; unreadable pieces contribute nothing. */
function evidenceSources(pieces: readonly DossierPiece[]): EvidenceSource[] {
  const sources: EvidenceSource[] = [];
  for (const piece of pieces) {
    const reading = piece.reading;
    const source = piece.source;
    if (
      reading === null ||
      source.kind === 'none' ||
      (reading.state !== 'readable' && reading.state !== 'partial')
    )
      continue;
    sources.push({
      id: piece.pieceId,
      documentId: piece.documentId,
      documentVersionId: piece.versionId,
      representationId: source.kind === 'pdf' ? source.representationId : null,
      sourceSha256: source.sha256,
      fileName: source.fileName,
      documentTitle: piece.documentTitle,
      documentType: piece.documentType,
      versionNumber: piece.versionNumber,
      versionStatus: piece.versionStatus,
      // The engine never reads the language; PRISMA records none for a native
      // PDF representation and the findings never expose it.
      language: source.kind === 'docx' ? source.language : 'en',
      extraction: {
        state: EXTRACTION_STATE[reading.state],
        parserVersion: DOCUMENT_TEXT_PARSER_VERSION,
        passages: reading.passages,
        issues: reading.issues,
        unitsTotal: reading.unitsTotal,
        unitsReadable: reading.unitsReadable,
      },
    });
  }
  return sources;
}

/** The Dossier Analysis engine over the selection's readable passages. */
export function dossierFindings(
  view: DossierView,
  only: FieldName | null = null,
): DossierFindings {
  const result = analyzeDossier({
    sources: evidenceSources(view.pieces),
    missingDocuments: [],
  });
  const pieces = new Map(view.pieces.map((piece) => [piece.pieceId, piece]));
  // An unread, unreadable or unevaluated piece, or a truncated candidate set,
  // never establishes that a value is absent.
  const absenceEstablished =
    view.dossierState === 'complete' && !result.coverage.truncatedCandidates;
  const selected: readonly FieldName[] = only === null ? FIELDS : [only];
  const fields = selected.map((field): FieldFinding => {
    const candidates = result.candidates
      .filter((candidate) => candidate.field === field)
      .flatMap((candidate): FindingCandidate[] => {
        const piece = pieces.get(candidate.citation.sourceId);
        // Every engine source is a piece of this view.
        if (!piece) return [];
        return [
          {
            value: candidate.value,
            pieceId: piece.pieceId,
            category: piece.category,
            locator: candidate.citation.locator,
            quote: candidate.citation.quote,
            ...pieceFacts(piece),
          },
        ];
      });
    const comparisons = result.comparisons
      .filter((comparison) => comparison.field === field)
      .map((comparison) => ({
        outcome: comparison.outcome,
        basis: comparison.basis,
        values: [comparison.left, comparison.right].map((side) => ({
          value: side.value,
          pieceId: side.citation.sourceId,
          locator: side.citation.locator,
        })),
      }));
    return {
      field,
      evidence: candidates.length
        ? 'found'
        : absenceEstablished
          ? 'none_in_readable'
          : 'not_establishable',
      candidates,
      comparisons,
    };
  });
  return { absenceEstablished, fields };
}

/** Per engine field: readable candidates and recorded contradictions, for draft validation. */
export function engineEvidence(
  findings: DossierFindings,
): (field: FieldName) => EngineFieldEvidence {
  return (field) => {
    const finding = findings.fields.find((entry) => entry.field === field);
    return {
      candidates: finding?.candidates.length ?? 0,
      conflict:
        finding?.comparisons.some(
          (comparison) => comparison.outcome === 'conflict',
        ) ?? false,
      contradiction:
        finding?.comparisons.some(
          (comparison) =>
            comparison.outcome === 'conflict' ||
            comparison.outcome === 'clarify',
        ) ?? false,
    };
  };
}
