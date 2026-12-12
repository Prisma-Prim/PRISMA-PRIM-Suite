// @vitest-environment node
import { expect, it } from 'vitest';
import { inventory } from './analysis-response';
import {
  IntakeTotalTooLarge,
  intakeBatch,
  selectIntakeFiles,
  type AdmissionFile,
} from './intake-response';

const MiB = 1024 * 1024;
const batch = {
  format: 'DOCUMENT_INTAKE_VIEW/1',
  id: crypto.randomUUID(),
  companyId: crypto.randomUUID(),
  projectId: crypto.randomUUID(),
  clientId: crypto.randomUUID(),
  phase: 'paused',
  revision: 1,
  createdAt: '2026-12-12T00:00:00Z',
};

function stored(kind: 'pdf' | 'docx', sizeBytes: number) {
  return {
    id: crypto.randomUUID(),
    kind,
    sizeBytes,
    fileName: 'fiction.' + kind,
    sourceSha256: 'a'.repeat(64),
    documentId: crypto.randomUUID(),
    documentVersionId: crypto.randomUUID(),
    documentTitle: 'Fictional source',
    documentType: 'questionnaire',
    versionNumber: 1,
    versionStatus: 'official',
    language: 'en',
    extraction: null,
    representationId: kind === 'pdf' ? crypto.randomUUID() : null,
    mediaType:
      kind === 'pdf'
        ? 'application/pdf'
        : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  };
}

function queued(file: AdmissionFile) {
  return {
    kind: 'file',
    file,
    id: crypto.randomUUID(),
    progress: { stage: 'queued' },
    attempts: 0,
    failureCount: 0,
    lastAttempt: { outcome: 'none' },
  };
}

function read(sources: ReturnType<typeof stored>[]) {
  return inventory({
    format: 'DOSSIER_ANALYSIS/1',
    sources,
    runs: [],
    runsNextCursor: null,
  });
}

it('reads 100 MiB of selected PDFs but rejects one extra byte and oversized PDF or DOCX sources', () => {
  const sources = Array.from({ length: 4 }, () => stored('pdf', 25 * MiB));
  expect(read(sources).sources).toHaveLength(4);
  expect(() => read([...sources, stored('docx', 1)])).toThrow();
  expect(() => read([stored('pdf', 25 * MiB + 1)])).toThrow();
  expect(read([stored('docx', 5 * MiB)]).sources).toHaveLength(1);
  expect(() => read([stored('docx', 5 * MiB + 1)])).toThrow();
});

it('admits a 25 MiB PDF and 5 MiB DOCX, reopens both and keeps per-file failures distinct', async () => {
  const pdf = new File([new Uint8Array(25 * MiB)], 'original.pdf');
  const docx = new File([new Uint8Array(5 * MiB)], 'supplement.docx');
  const selected = await selectIntakeFiles(
    [
      pdf,
      docx,
      new File([pdf, 'x'], 'large.pdf'),
      new File([docx, 'x'], 'large.docx'),
    ],
    'en',
    'Fictional dossier',
  );
  expect(selected.map(({ file }) => file.kind)).toEqual([
    'pdf',
    'docx',
    'invalid',
    'invalid',
  ]);
  expect(selected.slice(2)).toMatchObject([
    { file: { reason: 'too_large' }, original: null },
    { file: { reason: 'too_large' }, original: null },
  ]);
  const items = selected.slice(0, 2).map(({ file }) => queued(file));
  expect(intakeBatch({ ...batch, items }).items).toHaveLength(2);
  for (const item of items) {
    const tooBig = {
      ...item,
      file: { ...item.file, size: item.file.size + 1 },
    };
    expect(() => intakeBatch({ ...batch, items: [tooBig] })).toThrow();
  }
});

it('admits exactly 100 MiB of originals and refuses the next byte', async () => {
  const bytes = new Uint8Array(25 * MiB);
  const files = Array.from({ length: 4 }, (_, i) => {
    bytes[0] = i;
    return new File([bytes], 'file-' + i + '.pdf');
  });
  const selected = await selectIntakeFiles(files, 'en', 'Demo');
  expect(selected.every(({ file }) => file.kind === 'pdf')).toBe(true);
  const items = selected.map(({ file }) => queued(file));
  const invalid = {
    kind: 'invalid',
    id: crypto.randomUUID(),
    file: {
      kind: 'invalid',
      fileName: 'rejected.pdf',
      size: 25 * MiB + 1,
      reason: 'too_large',
    },
  };
  expect(
    intakeBatch({ ...batch, items: [...items, invalid] }).items,
  ).toHaveLength(5);
  const extra = new File(['x'], 'extra.docx');
  const [supplement] = await selectIntakeFiles([extra], 'en', 'Demo');
  expect(() =>
    intakeBatch({ ...batch, items: [...items, queued(supplement.file)] }),
  ).toThrow();
  await expect(
    selectIntakeFiles([...files, extra], 'en', 'Demo'),
  ).rejects.toThrow(IntakeTotalTooLarge);
});
