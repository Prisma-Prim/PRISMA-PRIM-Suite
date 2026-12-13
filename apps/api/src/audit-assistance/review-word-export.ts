import { strToU8, zipSync } from 'fflate';
import type { RegisterLanguage } from '../certification/certification-register.labels.js';
import type {
  auditDraftFieldReviews,
  auditFormDraftFields,
} from '../database/schema/audit-assistance.js';
import type { DossierPiece } from './dossier-pieces.js';
import {
  parseStoredDraftCitations,
  type DraftCitation,
} from './draft-validation.js';
import type { FormModelVersion } from './form-models.js';
import { liveDraftEvidence } from './live-draft-evidence.js';
import type { DraftView } from './review-contract.js';
import { reviewExportLanguage } from './review-export.js';
import { REVIEW_EXPORT_LABELS } from './review-export.labels.js';

export const REVIEW_WORD_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** Disabled independently of the ordinary review PDF. */
export function wordReviewEnabled(): boolean {
  return process.env.AUDIT_REVIEW_WORD_ENABLED === 'true';
}

/** The same availability predicate used by the authorized list and download. */
export function wordReviewAvailable(
  status: DraftView['status'],
  model: FormModelVersion | null,
): boolean {
  return (
    wordReviewEnabled() && status === 'in_review' && model?.status === 'current'
  );
}

export function wordExportLanguage(query: unknown): RegisterLanguage | null {
  if (
    !query ||
    typeof query !== 'object' ||
    Array.isArray(query) ||
    !('format' in query) ||
    query.format !== 'docx'
  )
    return null;
  return reviewExportLanguage(
    Object.fromEntries(
      Object.entries(query).filter(([key]) => key !== 'format'),
    ),
  );
}

interface ExactPdfCitation {
  title: string;
  provenance: DossierPiece['provenance'];
  documentId: string;
  versionId: string;
  representationId: string;
  sha256: string;
  locator: string;
  quote: string;
}

type PendingReason =
  'human' | 'omitted' | 'missing' | 'unreviewed' | 'changed' | 'unproven';
export type WordField =
  | {
      kind: 'supported';
      key: string;
      value: string;
      citations: readonly ExactPdfCitation[];
    }
  | { kind: 'pending'; key: string; reason: PendingReason };

type RawField = Pick<
  typeof auditFormDraftFields.$inferSelect,
  'fieldKey' | 'status' | 'outcome' | 'citations' | 'value'
>;
type FieldReview = Pick<typeof auditDraftFieldReviews.$inferSelect, 'decision'>;

function isXmlCharacter(character: string): boolean {
  const point = character.codePointAt(0);
  return (
    point !== undefined &&
    (point === 9 ||
      point === 10 ||
      point === 13 ||
      (point >= 0x20 && point <= 0xd7ff) ||
      (point >= 0xe000 && point <= 0xfffd) ||
      (point >= 0x10000 && point <= 0x10ffff))
  );
}

function isWordQuotation(text: string): boolean {
  // OOXML parses literal carriage returns as newlines. Refuse rather than
  // silently altering quoted evidence.
  return !text.includes('\r') && [...text].every(isXmlCharacter);
}

function exactPdfCitation(
  citation: DraftCitation,
  piece: DossierPiece,
): ExactPdfCitation | null {
  if (
    piece.source.kind !== 'pdf' ||
    piece.versionStatus === 'superseded' ||
    !isWordQuotation(citation.quote)
  )
    return null;
  return {
    title: piece.documentTitle,
    provenance: piece.provenance,
    documentId: piece.documentId,
    versionId: piece.versionId,
    representationId: piece.source.representationId,
    sha256: piece.source.sha256,
    locator: citation.locator,
    quote: citation.quote,
  };
}

/** Page text is loaded only for a bounded set that could support accepted fields. */
export function wordPdfCandidates(input: {
  model: FormModelVersion;
  fields: readonly RawField[];
  latest: ReadonlyMap<string, FieldReview>;
  pieces: ReadonlyMap<string, DossierPiece>;
  maxPieces: number;
}) {
  const requiredKeys = new Set<string>();
  let overLimit = false;
  const cited = new Set<string>();
  const byKey = new Map(input.fields.map((field) => [field.fieldKey, field]));
  for (const { key, evidence } of input.model.fields) {
    if (evidence === 'human') continue;
    const field = byKey.get(key);
    const review = input.latest.get(key);
    if (
      field?.status !== 'proposed' ||
      field.outcome !== 'accepted' ||
      review?.decision !== 'accept'
    )
      continue;
    const citations = parseStoredDraftCitations(field.citations);
    // A supplementary DOCX cannot support a Word field. Every other
    // accepted, human-reviewed field needs a complete PDF proof in a pack.
    if (
      citations?.some(
        ({ pieceId }) => input.pieces.get(pieceId)?.source.kind === 'docx',
      )
    )
      continue;
    requiredKeys.add(key);
    if (!citations?.length) continue;
    const ids = new Set(citations.map((citation) => citation.pieceId));
    if (
      [...ids].some((id) => {
        const piece = input.pieces.get(id);
        return (
          !piece ||
          piece.source.kind !== 'pdf' ||
          piece.provenance === 'declared_generated' ||
          piece.versionStatus === 'superseded' ||
          (piece.reading?.state !== 'readable' &&
            piece.reading?.state !== 'partial')
        );
      })
    )
      continue;
    const additional = [...ids].filter((id) => !cited.has(id));
    if (cited.size + additional.length <= input.maxPieces)
      for (const id of additional) cited.add(id);
    else overLimit = true;
  }
  return { pieceIds: cited, requiredKeys, overLimit };
}

/** A citation is printed only if the caller proved its preserved bytes. */
export async function reviewWordFields(input: {
  model: FormModelVersion;
  fields: readonly RawField[];
  latest: ReadonlyMap<string, FieldReview>;
  basisMatches: boolean;
  pieces: ReadonlyMap<string, DossierPiece>;
  verifyPreservedPdf: (piece: DossierPiece) => Promise<boolean>;
}): Promise<WordField[]> {
  const rows = new Map(input.fields.map((field) => [field.fieldKey, field]));
  const output: WordField[] = [];
  for (const { key, evidence: policy } of input.model.fields) {
    const field = rows.get(key);
    const latest = input.latest.get(key);
    const pending = (reason: PendingReason) =>
      output.push({ kind: 'pending', key, reason });
    if (policy === 'human') {
      pending('human');
    } else if (!field) {
      pending('omitted');
    } else if (
      latest?.decision === 'correct' ||
      latest?.decision === 'reject'
    ) {
      pending('changed');
    } else if (field.status === 'to_complete') {
      pending('missing');
    } else if (!latest || latest.decision !== 'accept') {
      pending('unreviewed');
    } else if (
      !input.basisMatches ||
      field.outcome !== 'accepted' ||
      field.value === null ||
      !isWordQuotation(field.value)
    ) {
      pending('unproven');
    } else {
      const evidence = liveDraftEvidence(field.citations, (id) =>
        input.pieces.get(id),
      );
      const citations: ExactPdfCitation[] = [];
      if (evidence.ok) {
        for (const { citation, piece } of evidence.citations) {
          const exact = exactPdfCitation(citation, piece);
          if (!exact || !(await input.verifyPreservedPdf(piece))) break;
          citations.push(exact);
        }
      }
      if (!evidence.ok || citations.length !== evidence.citations.length) {
        pending('unproven');
      } else {
        output.push({ kind: 'supported', key, value: field.value, citations });
      }
    }
  }
  return output;
}

export const WORD_REVIEW_LABELS: Record<
  RegisterLanguage,
  {
    supported: string;
    pending: string;
    document: string;
    version: string;
    representation: string;
    reasons: Record<PendingReason, string>;
  }
> = {
  en: {
    supported: 'Supported and human-reviewed — draft only',
    document: 'Document',
    version: 'Version',
    representation: 'Representation',
    pending: 'Open items — not findings',
    reasons: {
      human: 'To be completed by a person',
      omitted: 'Not covered by this draft',
      missing: 'Information or evidence is missing',
      unreviewed: 'Awaiting human review',
      changed: 'Rejected or corrected; do not reuse the proposal’s citations',
      unproven: 'Current evidence needs verification',
    },
  },
  fr: {
    supported: 'Justifiés et relus — brouillon uniquement',
    document: 'Document',
    version: 'Version',
    representation: 'Représentation',
    pending: 'Points en attente — pas des constats',
    reasons: {
      human: 'À compléter par une personne',
      omitted: 'Non traité dans ce brouillon',
      missing: 'Information ou preuve manquante',
      unreviewed: 'En attente de revue humaine',
      changed:
        'Rejeté ou corrigé ; ne pas reprendre les preuves de la proposition',
      unproven: 'Preuve actuelle à vérifier',
    },
  },
  ro: {
    supported: 'Susținute și revizuite — numai pentru revizuire',
    document: 'Document',
    version: 'Versiune',
    representation: 'Reprezentare',
    pending: 'Puncte deschise — nu sunt constatări',
    reasons: {
      human: 'De completat de către o persoană',
      omitted: 'Netratat în acest proiect de document',
      missing: 'Lipsesc informații sau dovezi',
      unreviewed: 'În așteptarea revizuirii umane',
      changed: 'Respins sau corectat; nu se reutilizează citatele propunerii',
      unproven: 'Dovezile actuale trebuie verificate',
    },
  },
  ru: {
    supported: 'Обосновано и проверено человеком — черновик',
    document: 'Документ',
    version: 'Версия',
    representation: 'Представление',
    pending: 'Открытые вопросы — не заключения',
    reasons: {
      human: 'Заполняется человеком',
      omitted: 'Не рассмотрено в этом черновике',
      missing: 'Нет информации или подтверждения',
      unreviewed: 'Ожидает проверки человеком',
      changed:
        'Отклонено или исправлено; ссылки предложения нельзя использовать повторно',
      unproven: 'Необходимо проверить текущие доказательства',
    },
  },
};

function xml(text: string): string {
  return [...text]
    .map((character) => (isXmlCharacter(character) ? character : '□'))
    .join('')
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;');
}

function paragraph(text: string, bold = false): string {
  return `<w:p><w:r>${bold ? '<w:rPr><w:b/></w:rPr>' : ''}${text
    .split('\n')
    .map((line) => `<w:t xml:space="preserve">${xml(line)}</w:t>`)
    .join('<w:br/>')}</w:r></w:p>`;
}

const WORD_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const REL_NS =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE_REL_NS =
  'http://schemas.openxmlformats.org/package/2006/relationships';

/** A plain editable review document, without signing, links or certification body layout. */
export function renderReviewWord(input: {
  model: Pick<FormModelVersion, 'family' | 'modelVersion'>;
  fields: readonly WordField[];
  language: RegisterLanguage;
  orderReference: string;
  draftId: string;
  draftRevision: number;
  caseRevision: number;
}): Uint8Array {
  const labels = REVIEW_EXPORT_LABELS[input.language];
  const copy = WORD_REVIEW_LABELS[input.language];
  const fieldLabel = (key: string) => labels.field[key] ?? key;
  const body = [
    paragraph(labels.notice, true),
    paragraph(`${labels.title}: ${labels.family[input.model.family]}`, true),
    paragraph(labels.scope),
    paragraph(`${labels.modelVersion}: ${input.model.modelVersion}`),
    paragraph(`${labels.draftId}: ${input.draftId} · v${input.draftRevision}`),
    paragraph(
      `${input.orderReference} · ${labels.boundRevision}: ${input.caseRevision}`,
    ),
    paragraph(copy.supported, true),
  ];
  for (const field of input.fields) {
    if (field.kind !== 'supported') continue;
    body.push(paragraph(`${fieldLabel(field.key)}: ${field.value}`, true));
    for (const citation of field.citations) {
      body.push(
        paragraph(`${citation.title} · ${citation.locator}`),
        paragraph(labels.provenance[citation.provenance]),
        paragraph(citation.quote),
        paragraph(
          `${copy.document} ${citation.documentId} · ${copy.version} ${citation.versionId} · ${copy.representation} ${citation.representationId}`,
        ),
        paragraph(`SHA-256 ${citation.sha256}`),
      );
    }
  }
  body.push(paragraph(copy.pending, true));
  for (const field of input.fields) {
    if (field.kind === 'pending')
      body.push(
        paragraph(`${fieldLabel(field.key)}: ${copy.reasons[field.reason]}`),
      );
  }
  const parts = {
    '[Content_Types].xml':
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/></Types>',
    '_rels/.rels': `<Relationships xmlns="${PACKAGE_REL_NS}"><Relationship Id="rId1" Type="${REL_NS}/officeDocument" Target="word/document.xml"/></Relationships>`,
    'word/_rels/document.xml.rels': `<Relationships xmlns="${PACKAGE_REL_NS}"><Relationship Id="rId1" Type="${REL_NS}/header" Target="header1.xml"/></Relationships>`,
    'word/header1.xml': `<w:hdr xmlns:w="${WORD_NS}">${paragraph(labels.notice, true)}</w:hdr>`,
    'word/document.xml': `<w:document xmlns:w="${WORD_NS}" xmlns:r="${REL_NS}"><w:body>${body.join('')}<w:sectPr><w:headerReference w:type="default" r:id="rId1"/></w:sectPr></w:body></w:document>`,
  };
  return zipSync(
    Object.fromEntries(
      Object.entries(parts).map(([name, text]) => [name, strToU8(text)]),
    ),
    { mtime: new Date('2026-01-15T00:00:00Z') },
  );
}
