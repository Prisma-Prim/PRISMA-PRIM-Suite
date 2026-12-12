import type { DossierPiece } from './dossier-pieces.js';
import {
  parseStoredDraftCitations,
  type DraftCitation,
} from './draft-validation.js';

type ResolvedCitation = { citation: DraftCitation; piece: DossierPiece };
type LiveEvidence =
  | { ok: true; citations: ResolvedCitation[] }
  | {
      ok: false;
      code: 'citation_not_found' | 'generated_source' | 'citation_unverifiable';
    };

/** Recheck every stored quote at its exact locator on a currently visible, non-generated piece. */
export function liveDraftEvidence(
  stored: unknown,
  pieceById: (id: string) => DossierPiece | undefined,
): LiveEvidence {
  const citations = parseStoredDraftCitations(stored);
  if (!citations?.length) return { ok: false, code: 'citation_not_found' };
  const resolved: ResolvedCitation[] = [];
  for (const citation of citations) {
    const piece = pieceById(citation.pieceId);
    if (!piece) return { ok: false, code: 'citation_not_found' };
    resolved.push({ piece, citation });
  }
  if (resolved.some(({ piece }) => piece.provenance === 'declared_generated'))
    return { ok: false, code: 'generated_source' };
  if (
    resolved.some(
      ({ piece, citation }) =>
        !piece.reading?.passages.some(
          (passage) =>
            passage.locator === citation.locator &&
            passage.text.includes(citation.quote),
        ),
    )
  )
    return { ok: false, code: 'citation_unverifiable' };
  return { ok: true, citations: resolved };
}
