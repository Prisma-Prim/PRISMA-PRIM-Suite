import { createHash } from 'node:crypto';
import { PayloadTooLargeException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { renderRegisterPdf } from '../certification/certification-register-pdf.js';
import type { RegisterDocument } from '../certification/certification-register.js';
import type { RegisterLanguage } from '../certification/certification-register.labels.js';
import { inspectCommercialPdf } from '../commercial-pdf/pdf-inspection.test-support.mjs';
import type { CitationView, DraftView } from './review-contract.js';
import { AGENT_REVIEW_EXPORT_PDF, reviewExport } from './review-export.js';
import { renderReviewPack } from './review-pack.js';

// Fictional draft and pieces; no real Client data.
function citation(
  category: string,
  quote = 'Legal name: Lactis Demo SRL',
): CitationView {
  return {
    pieceId: '00000000-0000-4000-8000-00000000e901',
    documentTitle: 'Fictional questionnaire reference',
    category,
    locator: 'page:1',
    quote,
    passage: null,
    original: null,
    sha256: 'a'.repeat(64),
    provenance: 'as_uploaded',
    origin: 'received',
    approval: 'official',
  };
}

function draft(category: string, quote?: string): DraftView {
  return {
    draftId: '00000000-0000-4000-8000-00000000d901',
    family: 'certification-application',
    modelVersion: 'prisma-iso22000-2018-application/v2',
    status: 'in_review',
    revision: 1,
    createdAt: '2026-11-05T10:00:00.000Z',
    declaredClient: null,
    declaredModel: null,
    ruleSetFingerprint: 'f'.repeat(64),
    caseRevision: 4,
    currentCaseRevision: 4,
    applied: null,
    nativeStep: {
      state: 'recorded',
      validationAct: 'application_review_accepted',
    },
    fields: [
      {
        key: 'declaredLegalName',
        labelKey: 'declaredLegalName',
        evidence: 'cited',
        status: 'proposed',
        proposedValue: 'Lactis Demo SRL',
        currentValue: null,
        outcome: 'accepted',
        codes: [],
        rules: [],
        rationale: null,
        citations: [citation(category, quote)],
        reviews: [],
      },
    ],
  };
}

/** Every text the export lays out, in order. */
function laidOut(document: RegisterDocument): string {
  return document.blocks
    .flatMap((block) => {
      switch (block.kind) {
        case 'section':
        case 'paragraph':
          return [block.text];
        case 'entry':
          return [
            block.title ?? '',
            ...block.fields.flatMap((field) => [field.label, field.value]),
          ];
        case 'table':
          return [...block.columns, ...block.rows.flat()];
      }
      return [];
    })
    .join('\n');
}

function exported(category: string, language: RegisterLanguage) {
  return laidOut(
    reviewExport(draft(category), {
      orderReference: 'FICT-0001',
      language,
    }),
  );
}

describe('non-official review export', () => {
  it('allows 100 MiB of originals but refuses a complete ZIP over 101 MiB', () => {
    const miB = 1024 * 1024;
    // Four representations with identical content can share one fixture buffer.
    const source = new Uint8Array(25 * miB);
    const sha256 = createHash('sha256').update(source).digest('hex');
    const citations = ['A', 'B', 'C', 'D'].map((id) => ({
      documentId: id,
      versionId: id,
      representationId: id,
      title: 'Fictional questionnaire',
      provenance: 'as_uploaded' as const,
      sha256,
      locator: 'page:1',
      quote: 'Legal name: Lactis Demo SRL',
    }));
    const pack = (word: Uint8Array) =>
      renderReviewPack({
        caseId: 'fictional',
        draft: draft('case:questionnaire'),
        language: 'en',
        fields: [
          {
            kind: 'supported',
            key: 'declaredLegalName',
            value: 'Lactis Demo SRL',
            citations,
          },
        ],
        originals: new Map(
          citations.map(({ representationId }) => [representationId, source]),
        ),
        pdf: new Uint8Array(1),
        word,
      });
    const archive = pack(new Uint8Array(1));
    expect(archive.length).toBeGreaterThan(100 * miB);
    expect(archive.length).toBeLessThanOrEqual(101 * miB);
    archive.stream.destroy();
    expect(() => pack(new Uint8Array(miB))).toThrow(PayloadTooLargeException);
  });

  it.each([
    ['en', 'Project document: Questionnaire reference · Page 1'],
    ['fr', 'Document du projet : Référence de questionnaire · Page 1'],
    ['ro', 'Document al proiectului: Referință de chestionar · Pagina 1'],
    ['ru', 'Документ проекта: Ссылка на анкету · Страница 1'],
  ] as const)(
    'names a Project document with its family in %s, as the review screen does',
    (language, expected) => {
      expect(exported('document:questionnaire', language)).toContain(expected);
    },
  );

  it.each([
    ['document:project-source', 'Project document: Project working source'],
    [
      'document:received-audit-source',
      'Project document: Received Audit source PDF',
    ],
    [
      'document:mission-deliverable',
      'Project document: Mission deliverable PDF',
    ],
    ['document:external-invoice', 'Project document: External invoice PDF'],
    ['document:received-addendum', 'Project document: Received Addendum PDF'],
    ['document:received-contract', 'Project document: Received Contract PDF'],
  ] as const)('names the family of %s', (category, expected) => {
    expect(exported(category, 'en')).toContain(`${expected} · Page 1`);
  });

  it('names a Project document of a family the review screen does not know without its code', () => {
    const text = exported('document:payment-evidence', 'en');
    expect(text).toContain('Project document · Page 1');
    expect(text).not.toContain('payment-evidence');
  });

  it.each([
    [
      'en',
      'More validation results apply than can be listed here: 7 not listed.',
    ],
    [
      'fr',
      'D’autres résultats de validation s’appliquent sans pouvoir tous être listés ici : 7 non listés.',
    ],
    [
      'ro',
      'Se aplică mai multe rezultate de validare decât pot fi afișate aici: 7 neafișate.',
    ],
    [
      'ru',
      'Применяется больше результатов проверки, чем можно показать здесь: не показано — 7.',
    ],
  ] as const)(
    'states in %s how many validation results the stored codes left out',
    (language, expected) => {
      const base = draft('case:questionnaire');
      const [field] = base.fields;
      if (!field) throw new Error('The fictional draft has a field.');
      const text = laidOut(
        reviewExport(
          {
            ...base,
            fields: [
              {
                ...field,
                outcome: 'rejected',
                codes: ['quote_mismatch', 'more_codes:7'],
              },
            ],
          },
          { orderReference: 'FICT-0001', language },
        ),
      );
      expect(text).toContain(expected);
    },
  );

  it('lays out the same draft identically every time', () => {
    expect(exported('document:questionnaire', 'en')).toBe(
      exported('document:questionnaire', 'en'),
    );
  });

  it('renders text the font cannot draw instead of refusing the whole export', async () => {
    // Fictional: a soft hyphen, a zero-width space and a Greek letter.
    const quote = 'Legal na\u00ADme:\u200B Lactis \u03A9 Demo SRL';
    const document = reviewExport(draft('case:questionnaire', quote), {
      orderReference: 'FICT-0001',
      language: 'en',
    });
    const text = laidOut(document);
    expect(text).toContain('Legal name: Lactis \u25A1 Demo SRL');
    expect(text).not.toMatch(/[\u00AD\u200B\u03A9]/u);
    await expect(
      renderRegisterPdf(document, AGENT_REVIEW_EXPORT_PDF),
    ).resolves.toBeInstanceOf(Uint8Array);
  });

  it('renders a placeholder for a missing glyph in Common-script text', async () => {
    const document = reviewExport(draft('case:questionnaire', 'Studio 🧪'), {
      orderReference: 'FICT-0001',
      language: 'en',
    });
    const text = renderRegisterPdf(document, AGENT_REVIEW_EXPORT_PDF)
      .then(inspectCommercialPdf)
      .then((pages) => pages.map((page) => page.text).join('\n'));
    await expect(text).resolves.toContain('Studio \u25A1');
  });
});
