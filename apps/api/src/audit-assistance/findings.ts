import { createHash } from 'node:crypto';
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
  /**
   * False when the engine's output bounds (its candidate cap, its 1 MiB
   * budgets or its 5000 comparisons) stopped it before it finished collecting
   * or comparing this field's candidates: the comparisons listed are then
   * only those it made, and no contradiction listed proves none.
   */
  analysisComplete: boolean;
}

export interface DossierFindings {
  absenceEstablished: boolean;
  fields: FieldFinding[];
  /** Per engine field, what validation may rely on: evidence pieces only. */
  evidence: ReadonlyMap<FieldName, EngineFieldEvidence>;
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

/** Engine sources of the readable passages of these pieces; unreadable pieces contribute nothing. */
function engineSources(pieces: readonly DossierPiece[]): EvidenceSource[] {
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
        parserVersion: reading.parserVersion,
        passages: reading.passages,
        issues: reading.issues,
        unitsTotal: reading.unitsTotal,
        unitsReadable: reading.unitsReadable,
      },
    });
  }
  return sources;
}

/**
 * Whether the engine finished a field. Its bounds stop it for every field at
 * once, without saying which pair it stopped at: past its candidate bounds any
 * field may miss a candidate, and past its comparison bounds any field with
 * candidates in two pieces may miss a comparison.
 */
function analysisCompleteness(
  result: ReturnType<typeof analyzeDossier>,
): (field: FieldName) => boolean {
  const { truncatedCandidates, truncatedComparisons } = result.coverage;
  return (field) => {
    if (truncatedCandidates) return false;
    if (!truncatedComparisons) return true;
    const pieces = new Set(
      result.candidates
        .filter((candidate) => candidate.field === field)
        .map((candidate) => candidate.citation.sourceId),
    );
    return pieces.size < 2;
  };
}

type Analysis = ReturnType<typeof analyzeDossier>;

/** The engine's last analyses, by the exact content they were made from. */
const ANALYSES = new Map<string, { result: Analysis; listed: Analysis }>();
const ANALYSES_KEPT = 8;

/**
 * What the engine reads of a dossier, without the passages themselves: a
 * reading's id and attempt name its passages, which are never rewritten.
 */
function analysisKey(
  view: DossierView,
  sources: readonly EvidenceSource[],
  evidence: ReadonlySet<string>,
): string {
  const readings = new Map(
    view.pieces.map((piece) => [
      piece.pieceId,
      piece.reading && [piece.reading.id, piece.reading.attempts],
    ]),
  );
  return createHash('sha256')
    .update(
      JSON.stringify(
        sources.map(({ extraction, ...source }) => [
          source,
          readings.get(source.id),
          evidence.has(source.id),
          extraction.state,
          extraction.parserVersion,
          extraction.issues,
          extraction.unitsTotal,
          extraction.unitsReadable,
          extraction.passages.length,
        ]),
      ),
    )
    .digest('hex');
}

/**
 * The engine over every readable piece, and over the evidence pieces alone
 * when some are not evidence; an unchanged dossier is not analysed again.
 */
function analyses(view: DossierView, sources: readonly EvidenceSource[]) {
  const evidencePieces = new Set(
    view.pieces
      .filter((piece) => piece.provenance !== 'declared_generated')
      .map((piece) => piece.pieceId),
  );
  const key = analysisKey(view, sources, evidencePieces);
  const known = ANALYSES.get(key);
  if (known) {
    ANALYSES.delete(key);
    ANALYSES.set(key, known);
    return known;
  }
  const evidenceSources = sources.filter((source) =>
    evidencePieces.has(source.id),
  );
  const result = analyzeDossier({
    sources: evidenceSources,
    missingDocuments: [],
  });
  const generatedSources = sources.filter(
    (source) => !evidencePieces.has(source.id),
  );
  const listed =
    generatedSources.length === 0
      ? result
      : analyzeDossier({
          sources: [...evidenceSources, ...generatedSources],
          missingDocuments: [],
        });
  ANALYSES.set(key, { result, listed });
  for (const oldest of ANALYSES.keys()) {
    if (ANALYSES.size <= ANALYSES_KEPT) break;
    ANALYSES.delete(oldest);
  }
  return { result, listed };
}

/**
 * The Dossier Analysis engine over the selection's readable passages. A piece
 * declared generated by PRISMA is no evidence (PRD §6.1): it never raises or
 * settles a comparison and never counts as a candidate for validation, but its
 * candidates stay listed, labelled with their generated origin.
 */
export function dossierFindings(
  view: DossierView,
  only: FieldName | null = null,
): DossierFindings {
  const { result, listed } = analyses(view, engineSources(view.pieces));
  const pieces = new Map(view.pieces.map((piece) => [piece.pieceId, piece]));
  // An unread, unreadable or unevaluated piece, a family the actor's grants
  // hide, or a truncated candidate set never establishes that a value is absent.
  const absenceEstablished =
    view.dossierState === 'complete' &&
    view.wholeDossierVisible &&
    !result.coverage.truncatedCandidates;
  const comparisons = (field: FieldName) =>
    result.comparisons.filter((comparison) => comparison.field === field);
  const complete = analysisCompleteness(result);
  const evidence = new Map(
    FIELDS.map((field): [FieldName, EngineFieldEvidence] => {
      const outcomes = comparisons(field).map(
        (comparison) => comparison.outcome,
      );
      return [
        field,
        {
          candidates: result.candidates.filter(
            (candidate) => candidate.field === field,
          ).length,
          conflict: outcomes.includes('conflict'),
          contradiction:
            outcomes.includes('conflict') || outcomes.includes('clarify'),
          analysisComplete: complete(field),
        },
      ];
    }),
  );
  const selected: readonly FieldName[] = only === null ? FIELDS : [only];
  const fields = selected.map((field): FieldFinding => {
    const candidates = listed.candidates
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
    return {
      field,
      evidence:
        (evidence.get(field)?.candidates ?? 0) > 0
          ? 'found'
          : absenceEstablished
            ? 'none_in_readable'
            : 'not_establishable',
      candidates,
      comparisons: comparisons(field).map((comparison) => ({
        outcome: comparison.outcome,
        basis: comparison.basis,
        values: [comparison.left, comparison.right].map((side) => ({
          value: side.value,
          pieceId: side.citation.sourceId,
          locator: side.citation.locator,
        })),
      })),
      analysisComplete: complete(field),
    };
  });
  return { absenceEstablished, fields, evidence };
}

const NO_EVIDENCE: EngineFieldEvidence = {
  candidates: 0,
  conflict: false,
  contradiction: false,
  analysisComplete: true,
};

/** Per engine field: evidence candidates and recorded contradictions, for draft validation. */
export function engineEvidence(
  findings: DossierFindings,
): (field: FieldName) => EngineFieldEvidence {
  return (field) => findings.evidence.get(field) ?? NO_EVIDENCE;
}
