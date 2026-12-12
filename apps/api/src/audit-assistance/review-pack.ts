import { createHash } from 'node:crypto';
import {
  BadRequestException,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { strToU8, zipSync } from 'fflate';
import { REGISTER_LABELS } from '../certification/certification-register.labels.js';
import type { PieceProvenance } from './dossier-pieces.js';
import type { FormModelVersion } from './form-models.js';
import type { DraftView } from './review-contract.js';
import { reviewExportLanguage } from './review-export.js';
import { REVIEW_EXPORT_LABELS } from './review-export.labels.js';
import {
  WORD_REVIEW_LABELS,
  type WordField,
  wordReviewAvailable,
} from './review-word-export.js';

/** The pack stays pinned to its own qualified model even if Word expands. */
export function reviewPackAvailable(
  status: DraftView['status'],
  model: FormModelVersion | null,
) {
  return (
    model?.family === 'certification-application' &&
    model.modelVersion === 'prisma-iso22000-2018-application/v2' &&
    wordReviewAvailable(status, model)
  );
}

export function reviewPackRequest(query: unknown) {
  if (
    !query ||
    typeof query !== 'object' ||
    Array.isArray(query) ||
    !('format' in query) ||
    query.format !== 'zip'
  )
    return null;
  if (
    !('expectedRevision' in query) ||
    typeof query.expectedRevision !== 'string' ||
    !/^[1-9]\d{0,9}$/u.test(query.expectedRevision) ||
    Number(query.expectedRevision) > 2147483647
  )
    throw new BadRequestException({
      code: 'invalid_export',
      message: 'A review pack requires a positive draft revision.',
    });
  const language = reviewExportLanguage(
    Object.fromEntries(
      Object.entries(query).filter(
        ([key]) => key !== 'format' && key !== 'expectedRevision',
      ),
    ),
  );
  return { language, expectedRevision: Number(query.expectedRevision) };
}

const MAXIMUM_ZIP_BYTES = 21 * 1024 * 1024;
export const MAXIMUM_ORIGINAL_BYTES = 20 * 1024 * 1024;

function fileInfo(path: string, bytes: Uint8Array) {
  return {
    path,
    byteSize: bytes.byteLength,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}

/** Only verified bytes cited by supported fields can enter the archive. */
export function renderReviewPack(input: {
  caseId: string;
  draft: DraftView;
  language: keyof typeof REVIEW_EXPORT_LABELS;
  fields: readonly WordField[];
  originals: ReadonlyMap<string, Uint8Array>;
  pdf: Uint8Array;
  word: Uint8Array;
}) {
  const { draft, language } = input;
  const labels = REVIEW_EXPORT_LABELS[language];
  const register = REGISTER_LABELS[language];
  const copy = WORD_REVIEW_LABELS[language];
  const files: Record<string, Uint8Array> = {
    'review.pdf': input.pdf,
    'review.docx': input.word,
  };
  const reviews = Object.entries(files).map(([path, bytes]) =>
    fileInfo(path, bytes),
  );
  const originals = new Map<
    string,
    {
      documentId: string;
      versionId: string;
      representationId: string;
      title: string;
      provenance: PieceProvenance;
      path: string;
      byteSize: number;
      sha256: string;
    }
  >();
  const supported = [];
  const outstanding = [];
  for (const field of input.fields) {
    const label = labels.field[field.key] ?? field.key;
    if (field.kind === 'pending') {
      outstanding.push({
        key: field.key,
        label,
        reason: copy.reasons[field.reason],
      });
      continue;
    }
    const citations = field.citations.map((citation) => {
      const { documentId, versionId, representationId, title, locator } =
        citation;
      let original = originals.get(representationId);
      if (!original) {
        const bytes = input.originals.get(representationId);
        if (!bytes) throw new NotFoundException();
        const path = `source-${String(originals.size + 1).padStart(2, '0')}.pdf`;
        files[path] = bytes;
        original = {
          documentId,
          versionId,
          representationId,
          title,
          provenance: citation.provenance,
          ...fileInfo(path, bytes),
        };
        originals.set(representationId, original);
      }
      if (
        original.documentId !== documentId ||
        original.versionId !== versionId ||
        original.provenance !== citation.provenance ||
        original.sha256 !== citation.sha256
      )
        throw new NotFoundException();
      return { path: original.path, locator };
    });
    supported.push({ key: field.key, label, citations });
  }
  const manifest = {
    formatVersion: 1,
    purpose: 'NON_OFFICIAL_DRAFT_REVIEW',
    language,
    caseId: input.caseId,
    caseRevision: draft.caseRevision,
    draftId: draft.draftId,
    draftRevision: draft.revision,
    family: draft.family,
    modelVersion: draft.modelVersion,
    reviews,
    originals: [...originals.values()],
    supported,
    outstanding,
  };
  files['manifest.json'] = strToU8(JSON.stringify(manifest, null, 2));
  files['index.txt'] = strToU8(
    [
      labels.notice,
      labels.family[draft.family],
      `${register.fields.caseId} · ${input.caseId}`,
      `${labels.draftId} · ${draft.draftId} · v${draft.revision}`,
      `${labels.boundRevision} · ${draft.caseRevision}`,
      `${labels.modelVersion} · ${draft.modelVersion}`,
      ...reviews.map(({ path, sha256 }) => `${path} · SHA-256 ${sha256}`),
      '',
      copy.supported,
      ...supported.map(
        ({ label, citations }) =>
          `${label} · ${citations.map(({ path, locator }) => `${path} (${locator})`).join(', ')}`,
      ),
      '',
      labels.evidence,
      ...(originals.size
        ? manifest.originals.flatMap((original) => [
            `${original.path} · ${JSON.stringify(original.title)} · ${labels.provenance[original.provenance]}`,
            `SHA-256 ${original.sha256}`,
            `${copy.document} ${original.documentId}`,
            `${copy.version} ${original.versionId}`,
            `${copy.representation} ${original.representationId}`,
          ])
        : [labels.noCitations]),
      '',
      copy.pending,
      ...outstanding.map(({ label, reason }) => `${label} · ${reason}`),
      '',
    ].join('\n'),
  );
  if (
    Object.values(files).reduce((sum, bytes) => sum + bytes.byteLength, 0) >
    MAXIMUM_ZIP_BYTES
  )
    throw new PayloadTooLargeException();
  const archive = zipSync(files, { level: 0 });
  if (archive.byteLength > MAXIMUM_ZIP_BYTES)
    throw new PayloadTooLargeException();
  return archive;
}
