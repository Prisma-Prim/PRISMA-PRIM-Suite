import { AGENT_READ_LIMITS } from './audit-agent-pages.js';
import {
  pieceReason,
  type DossierPiece,
  type DossierView,
} from './dossier-pieces.js';
import type { DossierFindings } from './findings.js';
import { liveDraftEvidence } from './live-draft-evidence.js';
import type { FormModelVersion } from './form-models.js';
import type { NativeStep } from './native-records.js';
import { parseStoredDraftCitations } from './draft-validation.js';
import { knownFormModel } from './form-models.js';
import { draftFreshness } from './draft-freshness.js';
import type { DraftFieldRow, DraftRow, ReviewRow } from './review.service.js';

type BriefField = Pick<
  DraftFieldRow,
  'fieldKey' | 'status' | 'outcome' | 'value' | 'citations'
> & {
  review: ReviewRow['decision'] | null;
};

function nextBlockerAction(
  piece: DossierPiece,
  pieces: readonly DossierPiece[],
) {
  if (piece.attemptsLeft > 0) {
    return { next: 'continue_reading', readablePieceId: null } as const;
  }
  const readable = pieces.find(
    (other) =>
      other.pieceId !== piece.pieceId &&
      other.documentId === piece.documentId &&
      other.versionId === piece.versionId &&
      other.state === 'readable' &&
      other.provenance !== 'declared_generated',
  );
  if (readable) {
    return {
      next: 'compare_readable_representation',
      readablePieceId: readable.pieceId,
    } as const;
  }
  return { next: 'provide_readable_version', readablePieceId: null } as const;
}

export function preparationCoverage(
  view: DossierView,
  findings: DossierFindings,
) {
  const blockers = view.pieces.filter((piece) => piece.state !== 'readable');
  return {
    dossierState: view.dossierState,
    remaining: view.toRead,
    absenceEstablished: findings.absenceEstablished,
    counts: view.counts,
    blockers: blockers.slice(0, AGENT_READ_LIMITS.pieces).map((piece) => ({
      pieceId: piece.pieceId,
      versionId: piece.versionId,
      documentTitle: piece.documentTitle,
      state: piece.state,
      reason: pieceReason(piece),
      ...nextBlockerAction(piece, view.pieces),
    })),
    blockersTruncated: blockers.length > AGENT_READ_LIMITS.pieces,
  };
}

/** A stored value and quote travel together. Even one invisible citation suppresses the entire field. */
function preparedFields(
  fields: readonly BriefField[],
  pieces: ReadonlyMap<string, DossierPiece>,
) {
  return fields.flatMap((field) => {
    if (
      field.status !== 'proposed' ||
      field.outcome === 'rejected' ||
      field.value === null
    )
      return [];
    const evidence = liveDraftEvidence(field.citations, (id) => pieces.get(id));
    if (!evidence.ok) return [];
    const citations = evidence.citations.map(({ piece, citation }) => {
      // Preserve whole Unicode scalars and an exact substring of the cited passage.
      const quote = Array.from(citation.quote).slice(0, 240).join('');
      return {
        pieceId: piece.pieceId,
        versionId: piece.versionId,
        versionNumber: piece.versionNumber,
        documentTitle: piece.documentTitle,
        provenance: piece.provenance,
        locator: citation.locator,
        quote,
        quoteTruncated: quote.length < citation.quote.length,
      };
    });
    return [
      {
        key: field.fieldKey,
        proposedValue: field.value,
        review: field.review,
        citations,
      },
    ];
  });
}

export function preparationFamily({
  model,
  draftable,
  nativeStep,
  current,
  draft,
  fields,
  findings,
  pieces,
}: {
  model: FormModelVersion;
  draftable: boolean;
  nativeStep: NativeStep | null;
  current: { caseRevision: number; readingSnapshotHash: string };
  draft: DraftRow | undefined;
  fields: readonly BriefField[];
  findings: DossierFindings;
  pieces: ReadonlyMap<string, DossierPiece>;
}) {
  const engineFields = new Set(model.fields.map((field) => field.engineField));
  const proposals = preparedFields(fields, pieces);
  const submittedModel =
    draft && knownFormModel(model.family, draft.modelVersion);
  // A reviewer can correct or reject an unsupported proposal too. Invisible citations
  // never create a hint that another reviewable field exists.
  const humanReviewPending =
    draft?.status === 'in_review' &&
    fields.some((field) => {
      if (
        field.review !== null ||
        !submittedModel?.fields.some(
          (item) => item.key === field.fieldKey && item.evidence === 'cited',
        )
      )
        return false;
      const citations = parseStoredDraftCitations(field.citations);
      return (
        citations !== null &&
        citations.every((citation) => pieces.has(citation.pieceId))
      );
    });
  return {
    family: model.family,
    modelVersion: model.modelVersion,
    draftable,
    nativeStep,
    humanOnlyFields: model.fields
      .filter((field) => field.evidence === 'human')
      .map((field) => field.key),
    humanReviewPending,
    findings: findings.fields
      .filter((field) => engineFields.has(field.field))
      .map((field) => ({
        field: field.field,
        evidence: field.evidence,
        analysisComplete: field.analysisComplete,
        conflict: field.comparisons.some(
          (comparison) => comparison.outcome === 'conflict',
        ),
        clarify: field.comparisons.some(
          (comparison) => comparison.outcome === 'clarify',
        ),
      })),
    draft: draft
      ? {
          draftId: draft.id,
          status: draft.status,
          modelVersion: draft.modelVersion,
          caseRevision: draft.caseRevision,
          readingSnapshotHash: draft.readingSnapshotHash,
          freshness: draftFreshness(draft, {
            ...current,
            modelVersion: model.modelVersion,
          }),
          fields: proposals,
        }
      : null,
  };
}
