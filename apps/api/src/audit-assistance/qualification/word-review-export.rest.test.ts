import { createHash, randomUUID } from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import { strFromU8, unzipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { certificateReleaseCommands } from '../../certification/certification-release.test-support.js';
import {
  applicationFacts,
  CERTIFICATION_AUDITOR,
  CERTIFICATION_READER,
} from '../../certification/certification.test-support.js';
import { extractDocumentText } from '../../document-text-extraction/index.js';
import { MAXIMUM_DOCUMENT_PDF_BYTES } from '../../documents/document-pdf.types.js';
import {
  CERTIFICATION_OWNER,
  fictionalDocx,
  fictionalPdf,
  json,
  openCoverageWorld,
  record,
  rows,
  text,
  type CoverageWorld,
} from '../audit-agent-coverage.test-support.js';
import { AUDIT_FORM_FAMILIES, type AuditFormFamily } from '../form-models.js';
import { REVIEW_EXPORT_LABELS } from '../review-export.labels.js';
import { REVIEW_WORD_MIME } from '../review-word-export.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const family = 'certification-application';
const reviewer = 'fictional-word-reviewer';
const sourceGrant = '/company-received-audit-source-access-assignments';
const programmeGrant = '/company-certification-programme-manager-assignments';
const quote = 'Total headcount: 131 employees';
const nameQuote = 'Legal name: Lactis Demo SRL';

const MiB = 1024 * 1024;

/** Before the native 25 MiB migration the pilot's extractor accepts 5 MiB. */
async function preservedPdfAtLimit() {
  const size = MAXIMUM_DOCUMENT_PDF_BYTES >= 25 * MiB ? 25 * MiB : 5 * MiB;
  const pdf = await PDFDocument.load(await fictionalPdf([[quote]]));
  const stream = pdf.context.register(pdf.context.stream(new Uint8Array()));
  pdf.getPage(0).node.addContentStream(stream);
  let length = 0;
  let bytes = await pdf.save({ useObjectStreams: false });
  for (let attempt = 0; attempt < 3 && bytes.byteLength !== size; attempt++) {
    length += size - bytes.byteLength;
    pdf.context.assign(
      stream,
      pdf.context.stream(new Uint8Array(length).fill(32)),
    );
    bytes = await pdf.save({ useObjectStreams: false });
  }
  expect(bytes.byteLength).toBe(size);
  return new Uint8Array(bytes);
}

async function readWord(response: Response) {
  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toBe(REVIEW_WORD_MIME);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  const bytes = new Uint8Array(await response.arrayBuffer());
  const read = await extractDocumentText({ bytes, kind: 'docx' });
  expect(read.state).toBe('complete');
  return { bytes, paragraphs: read.passages.map((passage) => passage.text) };
}

describe.skipIf(!databaseUrl)(
  'Authorized Word review export for current certification drafts',
  { timeout: 120_000 },
  () => {
    let world: CoverageWorld;

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'rikardel_word_product',
        workspaceId: '00000000-0000-4000-8000-000000008691',
        additionalSubjects: [reviewer],
      });
      for (const grant of [
        '/company-context-assignments',
        '/company-director-client-assignments',
        '/company-project-assignments',
        '/company-certification-reader-assignments',
        programmeGrant,
        '/company-document-registrar-assignments',
        '/company-document-content-reader-assignments',
        sourceGrant,
      ])
        await world.fixture.grant(reviewer, grant);
    }, 240_000);
    afterAll(async () => {
      vi.unstubAllEnvs();
      await world?.close();
    });

    const exportOf = (draftId: string, subject?: string) =>
      world.human(`/drafts/${draftId}/export?format=docx`, { subject });

    const packOf = (draftId: string, revision: number, subject?: string) =>
      world.human(
        `/drafts/${draftId}/export?format=zip&expectedRevision=${revision}`,
        { subject },
      );

    async function selectedDraft() {
      const caseId = await world.fixture.caseWithApplication();
      const title = 'Fictitious current application original';
      const original = await fictionalPdf([[title, quote, nameQuote]]);
      await world.attachPdf({
        caseId,
        role: 'questionnaire',
        title,
        bytes: original,
      });
      const selectionId = await world.select(caseId);
      await world.readAll(selectionId);
      const pieceId = text(
        rows((await world.pieces(selectionId)).pieces).find(
          (piece) => piece.documentTitle === title,
        )?.pieceId,
      );
      const { draftId, fields } = await world.drafted(
        await world.submit({
          selectionId,
          family,
          fields: [
            {
              key: 'totalHeadcount',
              status: 'proposed',
              value: '131',
              citations: [{ pieceId, locator: 'page:1', quote }],
            },
            {
              key: 'declaredLegalName',
              status: 'proposed',
              value: 'Lactis Demo SRL',
              citations: [{ pieceId, locator: 'page:1', quote: nameQuote }],
            },
            { key: 'effectiveFte', status: 'to_complete' },
          ],
        }),
      );
      expect(fields.totalHeadcount?.outcome).toBe('accepted');
      expect(fields.declaredLegalName?.outcome).toBe('accepted');
      return { caseId, draftId, original, pieceId };
    }

    async function accept(
      draftId: string,
      fieldKey = 'totalHeadcount',
      subject?: string,
      expectedRevision = 1,
    ) {
      return json(
        await world.human(`/drafts/${draftId}/reviews`, {
          subject,
          method: 'POST',
          body: {
            expectedRevision,
            fieldKey,
            decision: 'accept',
            scope: 'case_exception',
          },
        }),
        201,
      );
    }

    it('identifies the agreement and its cited signature date without choosing the signed attachment', async () => {
      vi.stubEnv('AUDIT_REVIEW_WORD_ENABLED', 'true');
      const caseId = await world.fixture.agreedCase();
      const title = 'Fictional agreement';
      const signed = 'Signed on 2026-09-12 by the parties.';
      await world.attachPdf({
        caseId,
        role: 'agreement',
        title,
        bytes: await fictionalPdf([[signed]]),
      });
      const selectionId = await world.select(caseId);
      await world.readAll(selectionId);
      const pieceId = text(
        rows((await world.pieces(selectionId)).pieces).find(
          (piece) => piece.documentTitle === title,
        )?.pieceId,
      );
      const { draftId } = await world.drafted(
        await world.submit({
          selectionId,
          family: 'certification-agreement',
          fields: [
            {
              key: 'signedOn',
              status: 'proposed',
              value: '2026-09-12',
              citations: [{ pieceId, locator: 'page:1', quote: signed }],
            },
          ],
        }),
      );
      await accept(draftId, 'signedOn');
      expect(await world.draftView(caseId, draftId)).toHaveProperty(
        'wordReviewExportAvailable',
        true,
      );
      const { paragraphs } = await readWord(await exportOf(draftId));
      expect(paragraphs).toContain(
        'Agent proposal for review: Certification agreement',
      );
      expect(paragraphs).toContain(
        'Model version: prisma-iso22000-2018-agreement/v1',
      );
      expect(paragraphs).toContain(`Draft identifier: ${draftId} · v2`);
      expect(paragraphs).toContain('Signed on: 2026-09-12');
      expect(paragraphs).toContain(signed);
      expect(paragraphs).toContain(
        'Signed agreement: To be completed by a person',
      );
      expect(paragraphs.join('\n')).not.toContain('2026-09-15');

      await json(
        await world.human(`/drafts/${draftId}/apply`, {
          method: 'POST',
          body: { expectedRevision: 2 },
        }),
        201,
      );
      expect(await world.draftView(caseId, draftId)).not.toHaveProperty(
        'wordReviewExportAvailable',
      );
      expect((await exportOf(draftId)).status).toBe(404);
      expect(
        (await world.human(`/drafts/${draftId}/export`)).headers.get(
          'content-type',
        ),
      ).toBe('application/pdf');
    });

    it('exports all seven current families with their exact fields and evidence under each reviewer’s authority', async () => {
      vi.stubEnv('AUDIT_REVIEW_WORD_ENABLED', 'true');
      const auditor = CERTIFICATION_AUDITOR;
      for (const grant of [
        '/company-document-registrar-assignments',
        '/company-document-content-reader-assignments',
        sourceGrant,
      ])
        await world.fixture.grant(auditor, grant);
      const caseId = await certificateReleaseCommands(
        () => world.fixture,
      ).reported();
      const examples = {
        'certification-application': ['totalHeadcount', '131', quote],
        'certification-agreement': [
          'signedOn',
          '2026-09-12',
          'Agreement signed on 2026-09-12.',
        ],
        'stage-1-plan': [
          'endDate',
          '2026-10-02',
          'Stage 1 ends on 2026-10-02.',
        ],
        'stage-2-plan': [
          'endDate',
          '2026-10-21',
          'Stage 2 ends on 2026-10-21.',
        ],
        'stage-1-report': [
          'reportDate',
          '2026-10-03',
          'Stage 1 report issued on 2026-10-03.',
        ],
        'stage-2-report': [
          'reportDate',
          '2026-10-22',
          'Stage 2 report issued on 2026-10-22.',
        ],
        'certificate-data': [
          'agreedOn',
          '2026-10-23',
          'Certificate data agreed on 2026-10-23.',
        ],
      } as const satisfies Record<
        AuditFormFamily,
        readonly [string, string, string]
      >;
      const title = 'Fictional dossier chronology';
      const original = await fictionalPdf([
        Object.values(examples).map(([, , line]) => line),
      ]);
      await world.attachPdf({
        caseId,
        role: 'evidence',
        title,
        bytes: original,
      });
      const managerSelection = await world.select(caseId);
      await world.readAll(managerSelection);
      const auditorSelection = await world.select(caseId, { subject: auditor });
      const pieceId = text(
        rows((await world.pieces(managerSelection)).pieces).find(
          (piece) => piece.documentTitle === title,
        )?.pieceId,
      );
      const before = await world.caseRevision(caseId);
      const labels = REVIEW_EXPORT_LABELS.en;
      for (const form of AUDIT_FORM_FAMILIES) {
        const report = form === 'stage-1-report' || form === 'stage-2-report';
        const subject = report ? auditor : CERTIFICATION_OWNER;
        const selectionId = report ? auditorSelection : managerSelection;
        const [key, value, line] = examples[form];
        const model = await world.formModel(selectionId, form, { subject });
        const { draftId } = await world.drafted(
          await world.submit({
            subject,
            selectionId,
            family: form,
            fields: [
              {
                key,
                value,
                status: 'proposed',
                citations: [{ pieceId, locator: 'page:1', quote: line }],
              },
            ],
          }),
        );
        await accept(draftId, key, subject);
        const view = await world.draftView(caseId, draftId, { subject });
        expect(view).toHaveProperty('wordReviewExportAvailable', true);
        if (form !== 'certification-application') {
          expect(view).not.toHaveProperty('reviewPackAvailable');
          expect((await packOf(draftId, 2, subject)).status).toBe(404);
        }
        const { paragraphs } = await readWord(await exportOf(draftId, subject));
        expect(paragraphs).toContain(
          `Agent proposal for review: ${labels.family[form]}`,
        );
        expect(paragraphs).toContain(
          `Model version: ${text(model.modelVersion)}`,
        );
        expect(paragraphs).toContain(`Draft identifier: ${draftId} · v2`);
        const pending = paragraphs.indexOf('Open items — not findings');
        expect(pending).toBeGreaterThan(0);
        expect(paragraphs.slice(0, pending)).toContain(
          `${labels.field[key]}: ${value}`,
        );
        expect(paragraphs.slice(0, pending)).toContain(line);
        expect(paragraphs).toContain(
          `SHA-256 ${createHash('sha256').update(original).digest('hex')}`,
        );
        // The text reader returns the repeating header after the body.
        expect(paragraphs.at(-1)).toBe(labels.notice);
        expect(paragraphs.slice(pending + 1, -1)).toEqual(
          rows(model.fields)
            .filter((entry) => entry.key !== key)
            .map(
              (entry) =>
                `${labels.field[text(entry.key)]}: ${entry.evidence === 'human' ? 'To be completed by a person' : 'Not covered by this draft'}`,
            ),
        );
        expect(
          (await exportOf(draftId, report ? CERTIFICATION_OWNER : auditor))
            .status,
        ).toBe(404);
      }
      expect(await world.caseRevision(caseId)).toBe(before);
    });

    it('supports four distinct preserved PDFs and withholds an entire Stage plan value needing a fifth', async () => {
      vi.stubEnv('AUDIT_REVIEW_WORD_ENABLED', 'true');
      const caseId = await world.fixture.approvedTeamCase();
      const end = 'End date is 2026-10-02.';
      const remote = 'The plan includes 0.25 remote days.';
      const titles = ['A', 'B', 'C', 'D', 'E'].map(
        (suffix) => `Fictional plan ${suffix}`,
      );
      for (const title of titles) {
        await world.attachPdf({
          caseId,
          role: 'evidence',
          title,
          bytes: await fictionalPdf([[title, end, remote]]),
        });
      }
      const selectionId = await world.select(caseId);
      await world.readAll(selectionId);
      const pieces = rows((await world.pieces(selectionId)).pieces);
      const cite = (title: string, line: string) => ({
        pieceId: text(
          pieces.find((piece) => piece.documentTitle === title)?.pieceId,
        ),
        locator: 'page:1',
        quote: line,
      });
      const { draftId } = await world.drafted(
        await world.submit({
          selectionId,
          family: 'stage-1-plan',
          fields: [
            {
              key: 'endDate',
              status: 'proposed',
              value: '2026-10-02',
              citations: titles.slice(0, 4).map((title) => cite(title, end)),
            },
            {
              key: 'remoteDays',
              status: 'proposed',
              value: '0.25',
              citations: [
                cite('Fictional plan A', remote),
                cite('Fictional plan E', remote),
              ],
            },
            {
              key: 'objectives',
              status: 'proposed',
              value: 'Invented judgement',
            },
          ],
        }),
      );
      await accept(draftId, 'endDate');
      await accept(draftId, 'remoteDays', CERTIFICATION_OWNER, 2);
      const { paragraphs } = await readWord(await exportOf(draftId));
      expect(paragraphs).toContain('End date: 2026-10-02');
      expect(paragraphs.filter((line) => line === end)).toHaveLength(4);
      expect(paragraphs).toContain(
        'Remote auditor-days: Current evidence needs verification',
      );
      expect(paragraphs).toContain('Objectives: To be completed by a person');
      for (const absent of [
        remote,
        '0.25',
        'Fictional plan E',
        'Invented judgement',
      ])
        expect(paragraphs.join('\n')).not.toContain(absent);
      for (const [locale, caption] of [
        ['fr', 'Représentation'],
        ['ro', 'Reprezentare'],
        ['ru', 'Представление'],
      ] as const) {
        const translated = await readWord(
          await world.human(
            `/drafts/${draftId}/export?format=docx&language=${locale}`,
          ),
        );
        expect(translated.paragraphs.join('\n')).toContain(` · ${caption} `);
      }
    });

    it('does not advertise or download Word for superseded or unregistered models', async () => {
      vi.stubEnv('AUDIT_REVIEW_WORD_ENABLED', 'true');
      const { caseId, draftId } = await selectedDraft();
      const absent = await exportOf(randomUUID());
      const denial = await absent.text();
      // Only current models can be submitted. Seed past versions in this isolated database.
      for (const version of [
        'prisma-iso22000-2018-application/v1',
        'unregistered/v1',
      ]) {
        const id = randomUUID();
        await world.fixture.databasePool.query(
          `INSERT INTO audit_form_drafts
             (id,workspace_id,company_id,project_id,case_id,selection_id,family,
              model_version,case_revision,reading_snapshot_hash,rule_set_fingerprint,
              actor_membership_id,idempotency_key,fingerprint,status,created_at)
           SELECT $1,workspace_id,company_id,project_id,case_id,selection_id,family,
              $2,case_revision,reading_snapshot_hash,rule_set_fingerprint,
              actor_membership_id,$3,fingerprint,status,created_at
           FROM audit_form_drafts WHERE id=$4`,
          [id, version, randomUUID(), draftId],
        );
        expect(await world.draftView(caseId, id)).not.toHaveProperty(
          'wordReviewExportAvailable',
        );
        const refused = await exportOf(id);
        expect(refused.status, version).toBe(404);
        expect(await refused.text()).toBe(denial);
      }
    });

    it('is off by default, keeps PDF, and gives Word only human-reviewed exact current evidence', async () => {
      const { caseId, draftId, original } = await selectedDraft();
      const otherCase = await world.fixture.caseWithApplication();
      const foreignTitle = 'Fictional Case B must not appear in A';
      await world.attachPdf({
        caseId: otherCase,
        role: 'questionnaire',
        title: foreignTitle,
        bytes: await fictionalPdf([[foreignTitle]]),
      });
      vi.stubEnv('AUDIT_REVIEW_WORD_ENABLED', '');
      await expectHiddenPack(draftId, 1);
      expect(await world.draftView(caseId, draftId)).not.toHaveProperty(
        'reviewPackAvailable',
      );
      expect((await exportOf(draftId)).status).toBe(404);
      expect(await world.draftView(caseId, draftId)).not.toHaveProperty(
        'wordReviewExportAvailable',
      );
      const pdf = await world.human(`/drafts/${draftId}/export?language=en`);
      expect(pdf.status).toBe(200);
      expect(pdf.headers.get('content-type')).toBe('application/pdf');
      expect(
        Buffer.from(await pdf.arrayBuffer())
          .subarray(0, 5)
          .toString(),
      ).toBe('%PDF-');

      vi.stubEnv('AUDIT_REVIEW_WORD_ENABLED', 'true');
      expect(await world.draftView(caseId, draftId)).toHaveProperty(
        'wordReviewExportAvailable',
        true,
      );
      const withoutApproval = await readWord(await exportOf(draftId));
      expect(withoutApproval.paragraphs).toContain(
        'Total headcount: Awaiting human review',
      );
      expect(withoutApproval.paragraphs.join('\n')).not.toContain(quote);
      const caseRevision = await world.caseRevision(caseId);
      await accept(draftId);
      const draft = await world.draftView(caseId, draftId);
      const field = rows(draft.fields).find(
        (row) => row.key === 'totalHeadcount',
      );
      const originalMetadata = record(rows(field?.citations)[0]?.original);
      const response = await exportOf(draftId);
      expect(response.headers.get('content-disposition')).toBe(
        `attachment; filename="agent-proposal-${draftId.slice(0, 8)}.docx"`,
      );
      const { bytes, paragraphs } = await readWord(response);
      const parts = unzipSync(bytes);
      const header = parts['word/header1.xml'];
      expect(header && strFromU8(header)).toContain(
        REVIEW_EXPORT_LABELS.en.notice,
      );
      expect(paragraphs).toContain(REVIEW_EXPORT_LABELS.en.notice);
      const pendingStart = paragraphs.indexOf('Open items — not findings');
      expect(pendingStart).toBeGreaterThan(0);
      expect(paragraphs.slice(0, pendingStart)).toContain(
        'Total headcount: 131',
      );
      expect(paragraphs.slice(0, pendingStart)).toContain(quote);
      expect(paragraphs.join('\n')).toContain(
        `Version ${text(originalMetadata.versionId)}`,
      );
      expect(paragraphs.join('\n')).toContain(
        `Representation ${text(originalMetadata.representationId)}`,
      );
      expect(paragraphs).toContain(
        `SHA-256 ${createHash('sha256').update(original).digest('hex')}`,
      );
      expect(paragraphs.join('\n')).toContain(' · page:1');
      expect(paragraphs.slice(pendingStart)).toContain(
        'Legal name: Awaiting human review',
      );
      expect(paragraphs.slice(pendingStart)).toContain(
        `${REVIEW_EXPORT_LABELS.en.field.effectiveFte}: Information or evidence is missing`,
      );
      expect(
        paragraphs.some((value) => value.endsWith('Not covered by this draft')),
      ).toBe(true);
      for (const absent of [nameQuote, foreignTitle])
        expect(paragraphs.join('\n')).not.toContain(absent);
      expect((await exportOf(draftId, CERTIFICATION_READER)).status).toBe(404);
      expect((await exportOf(otherCase)).status).toBe(404);
      expect((await exportOf(randomUUID())).status).toBe(404);
      const otherCompany = text(
        (
          await world.fixture.created(
            await world.fixture.call(CERTIFICATION_OWNER, '/companies', {
              method: 'POST',
              company: null,
              body: { displayName: 'Fictitious Company B' },
            }),
          )
        ).id,
      );
      await world.fixture.created(
        await world.fixture.call(
          CERTIFICATION_OWNER,
          '/company-certification-reader-assignments',
          {
            method: 'POST',
            company: null,
            body: {
              companyId: otherCompany,
              workspaceMembershipId:
                world.fixture.membership(CERTIFICATION_OWNER),
            },
          },
        ),
      );
      const foreign = await world.human(
        `/drafts/${draftId}/export?format=docx`,
        { company: otherCompany },
      );
      const missing = await world.human(
        `/drafts/${randomUUID()}/export?format=docx`,
        { company: otherCompany },
      );
      const foreignPack = await world.human(
        `/drafts/${draftId}/export?format=zip&expectedRevision=2`,
        { company: otherCompany },
      );
      expect(foreignPack.status).toBe(404);
      expect(await foreignPack.text()).toBe(
        await (await packOf(randomUUID(), 2)).text(),
      );
      expect(foreign.status).toBe(404);
      expect(await foreign.text()).toBe(await missing.text());
      expect(
        (
          await world.human(
            `/drafts/${draftId}/export?format=docx&caseId=${otherCase}`,
          )
        ).status,
      ).toBe(400);
      expect(await world.caseRevision(caseId)).toBe(caseRevision);
      expect((await world.draftView(caseId, draftId)).status).toBe('in_review');
      expect(
        Buffer.from(await (await exportOf(draftId)).arrayBuffer()).equals(
          bytes,
        ),
      ).toBe(true);

      await json(
        await world.human(`/drafts/${draftId}/reviews`, {
          method: 'POST',
          body: {
            expectedRevision: 2,
            fieldKey: 'totalHeadcount',
            decision: 'correct',
            replacementValue: '132',
            reasonCode: 'omission',
            scope: 'case_exception',
          },
        }),
        201,
      );
      const amended = (await readWord(await exportOf(draftId))).paragraphs;
      expect(amended.join('\n')).not.toContain(quote);
      expect(amended.join('\n')).not.toContain('132');
      expect(
        amended.some((value) =>
          value.includes('do not reuse the proposal’s citations'),
        ),
      ).toBe(true);
    });

    it('labels a PDF declared a technical copy after acceptance in each Word language without its private note', async () => {
      vi.stubEnv('AUDIT_REVIEW_WORD_ENABLED', 'true');
      const { caseId, draftId, pieceId } = await selectedDraft();
      await accept(draftId);
      const note = 'Private conversion note for the fictional dossier';
      await json(
        await world.human(`/cases/${caseId}/pieces/${pieceId}/provenance`, {
          method: 'POST',
          body: { kind: 'declared_technical_copy', note },
        }),
        201,
      );
      for (const language of ['en', 'fr', 'ro', 'ru'] as const) {
        const { paragraphs } = await readWord(
          await world.human(
            `/drafts/${draftId}/export?format=docx&language=${language}`,
          ),
        );
        const labels = REVIEW_EXPORT_LABELS[language];
        expect(paragraphs).toContain(`${labels.field.totalHeadcount}: 131`);
        expect(paragraphs).toContain(quote);
        expect(paragraphs).toContain(labels.provenance.declared_technical_copy);
        expect(paragraphs.join('\n')).not.toContain(note);
      }
    });

    it('withholds old evidence after a new native Case revision even if the preserved bytes are intact', async () => {
      vi.stubEnv('AUDIT_REVIEW_WORD_ENABLED', 'true');
      const { caseId, draftId } = await selectedDraft();
      await accept(draftId);
      expect((await readWord(await exportOf(draftId))).paragraphs).toContain(
        quote,
      );
      const before = await world.caseRevision(caseId);
      await world.native(CERTIFICATION_OWNER, caseId, '/application', {
        reason: 'Record a newer fictional application.',
        facts: applicationFacts({ totalHeadcount: 135, effectiveFte: 135 }),
      });
      expect(await world.caseRevision(caseId)).toBe(before + 1);
      await expectHiddenPack(draftId, 2);
      expect(await world.draftView(caseId, draftId)).not.toHaveProperty(
        'reviewPackAvailable',
      );
      const result = (await readWord(await exportOf(draftId))).paragraphs;
      expect(result).toContain(
        'Total headcount: Current evidence needs verification',
      );
      expect(result.join('\n')).not.toContain(quote);
      expect(result).not.toContain('Total headcount: 131');
    });

    it('degrades a damaged preserved PDF to pending and refuses revoked human draft authority', async () => {
      vi.stubEnv('AUDIT_REVIEW_WORD_ENABLED', 'true');
      const { caseId, draftId } = await selectedDraft();
      await accept(draftId, 'totalHeadcount', reviewer);
      expect(
        (await readWord(await exportOf(draftId, reviewer))).paragraphs,
      ).toContain(quote);
      const draft = await world.draftView(caseId, draftId);
      const field = rows(draft.fields).find(
        (row) => row.key === 'totalHeadcount',
      );
      const representationId = text(
        record(rows(field?.citations)[0]?.original).representationId,
      );
      // A deliberately corrupted fixture only: retain identical recorded SHA and
      // reading so a projection that trusts metadata instead of bytes would fail.
      const pool = world.fixture.databasePool;
      async function flipFixtureByte() {
        await pool.query(
          'ALTER TABLE document_pdfs DISABLE TRIGGER document_pdfs_preservation_guard',
        );
        try {
          expect(
            (
              await pool.query(
                'UPDATE document_pdfs SET content = set_byte(content, 20, get_byte(content, 20) # 255) WHERE id = $1',
                [representationId],
              )
            ).rowCount,
          ).toBe(1);
        } finally {
          await pool.query(
            'ALTER TABLE document_pdfs ENABLE TRIGGER document_pdfs_preservation_guard',
          );
        }
      }
      await flipFixtureByte();
      await expectHiddenPack(draftId, 2, reviewer);
      const damaged = (await readWord(await exportOf(draftId, reviewer)))
        .paragraphs;
      expect(damaged).toContain(
        'Total headcount: Current evidence needs verification',
      );
      expect(damaged.join('\n')).not.toContain(quote);
      await flipFixtureByte();
      expect(
        (await readWord(await exportOf(draftId, reviewer))).paragraphs,
      ).toContain(quote);

      expect((await packOf(draftId, 2, reviewer)).status).toBe(200);
      const membership = world.fixture.membership(reviewer);
      for (const grant of [sourceGrant, programmeGrant]) {
        const revoked = await world.fixture.call(
          CERTIFICATION_OWNER,
          `${grant}/${membership}/${world.fixture.companyId}`,
          {
            method: 'DELETE',
            company: null,
          },
        );
        expect(revoked.status).toBe(200);
        await expectHiddenPack(draftId, 2, reviewer);
        const result = await exportOf(draftId, reviewer);
        if (grant === sourceGrant) {
          expect((await readWord(result)).paragraphs.join('\n')).not.toContain(
            quote,
          );
        } else {
          const missing = await exportOf(randomUUID(), reviewer);
          expect(result.status).toBe(404);
          expect(await result.text()).toBe(await missing.text());
        }
      }
    });

    it('keeps a human-accepted supplementary DOCX pending without an exportable exact original pointer', async () => {
      vi.stubEnv('AUDIT_REVIEW_WORD_ENABLED', 'true');
      await world.fixture.grant(
        CERTIFICATION_OWNER,
        '/company-document-project-organizer-assignments',
      );
      const { clientId, entityId, projectId } = await world.clientProject({
        name: 'Fictitious protocol',
      });
      const caseId = await world.openCase({ projectId, entityId, facts: null });
      const title = 'Fictitious supplementary DOCX';
      const source = await world.projectSource({
        projectId,
        clientId,
        title,
        bytes: null,
      });
      await json(
        await world.docxSource({
          projectId,
          ...source,
          bytes: fictionalDocx([quote]),
        }),
        201,
      );
      const selectionId = await world.select(caseId);
      await world.readAll(selectionId);
      const pieceId = text(
        rows((await world.pieces(selectionId)).pieces).find(
          (piece) => piece.documentTitle === title,
        )?.pieceId,
      );
      const { draftId, fields } = await world.drafted(
        await world.submit({
          selectionId,
          family,
          fields: [
            {
              key: 'totalHeadcount',
              status: 'proposed',
              value: '131',
              citations: [
                { pieceId, locator: 'word/document.xml#paragraph:1', quote },
              ],
            },
          ],
        }),
      );
      expect(fields.totalHeadcount?.outcome).toBe('accepted');
      await accept(draftId);
      const result = (await readWord(await exportOf(draftId))).paragraphs;
      expect(result).toContain(
        'Total headcount: Current evidence needs verification',
      );
      expect(result.join('\n')).not.toContain(quote);
      expect(result.join('\n')).not.toContain(title);
      const response = await packOf(draftId, 2);
      expect(response.status).toBe(200);
      const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
      expect(Object.keys(files).sort()).toEqual([
        'index.txt',
        'manifest.json',
        'review.docx',
        'review.pdf',
      ]);
      expect(new TextDecoder().decode(files['index.txt'])).toContain(
        'Total headcount · Current evidence needs verification',
      );
    });

    it('packs the exact PDF and Word reviews and one preserved PDF for two accepted fields', async () => {
      vi.stubEnv('AUDIT_REVIEW_WORD_ENABLED', 'true');
      const { caseId, draftId, original } = await selectedDraft();
      await accept(draftId);
      await json(
        await world.human(`/drafts/${draftId}/reviews`, {
          method: 'POST',
          body: {
            expectedRevision: 2,
            fieldKey: 'declaredLegalName',
            decision: 'accept',
            scope: 'case_exception',
          },
        }),
        201,
      );
      const before = await world.draftView(caseId, draftId);
      const response = await packOf(draftId, 3);
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('application/zip');
      expect(response.headers.get('cache-control')).toBe('private, no-store');
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      expect(response.headers.get('content-disposition')).toBe(
        `attachment; filename="agent-proposal-${draftId.slice(0, 8)}.zip"`,
      );
      const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
      expect(Object.keys(files).sort()).toEqual([
        'index.txt',
        'manifest.json',
        'review.docx',
        'review.pdf',
        'source-01.pdf',
      ]);
      const reviewPdf = await world.human(`/drafts/${draftId}/export`);
      expect(
        Buffer.from(files['review.pdf'] ?? []).equals(
          new Uint8Array(await reviewPdf.arrayBuffer()),
        ),
      ).toBe(true);
      expect(files['review.docx']).toEqual(
        (await readWord(await exportOf(draftId))).bytes,
      );
      expect(files['source-01.pdf']).toEqual(original);
      const sha256 = createHash('sha256').update(original).digest('hex');
      const field = rows(before.fields).find(
        (row) => row.key === 'totalHeadcount',
      );
      const { documentId, versionId, representationId } = record(
        rows(field?.citations)[0]?.original,
      );
      const manifest: unknown = JSON.parse(
        new TextDecoder().decode(files['manifest.json']),
      );
      expect(manifest).toMatchObject({
        draftId,
        draftRevision: 3,
        caseId,
        caseRevision: before.caseRevision,
        modelVersion: 'prisma-iso22000-2018-application/v2',
        originals: [
          {
            path: 'source-01.pdf',
            documentId,
            versionId,
            representationId,
            sha256,
            byteSize: original.byteLength,
          },
        ],
      });
      const index = new TextDecoder().decode(files['index.txt']);
      for (const expected of [
        draftId,
        REVIEW_EXPORT_LABELS.en.notice,
        'Total headcount',
        'Legal name',
        'source-01.pdf',
        'page:1',
        sha256,
        'Full-time equivalent',
        'Information or evidence is missing',
      ])
        expect(index).toContain(expected);
      expect(before.reviewPackAvailable).toBe(true);
      expect(await world.draftView(caseId, draftId)).toEqual(before);
    });

    async function expectHiddenPack(
      draftId: string,
      revision: number,
      subject?: string,
    ) {
      const result = await packOf(draftId, revision, subject);
      const missing = await packOf(randomUUID(), revision, subject);
      expect(result.status).toBe(404);
      expect(result.headers.get('content-disposition')).toBeNull();
      expect(await result.text()).toBe(await missing.text());
    }

    it('indexes open items without originals until review and refuses a superseded revision or injected selection', async () => {
      vi.stubEnv('AUDIT_REVIEW_WORD_ENABLED', 'true');
      const { draftId } = await selectedDraft();
      const path = `/drafts/${draftId}/export?format=zip`;
      const response = await world.human(
        `${path}&expectedRevision=1&language=fr`,
      );
      expect(response.status).toBe(200);
      const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
      expect(Object.keys(files).sort()).toEqual([
        'index.txt',
        'manifest.json',
        'review.docx',
        'review.pdf',
      ]);
      const index = new TextDecoder().decode(files['index.txt']);
      expect(index).toContain(REVIEW_EXPORT_LABELS.fr.notice);
      expect(index).toContain('En attente de revue humaine');
      expect(index).toContain('Information ou preuve manquante');
      expect(index).not.toContain('source-');
      await accept(draftId);
      await expectHiddenPack(draftId, 1);
      await expectHiddenPack(draftId, 2, CERTIFICATION_READER);
      for (const suffix of [
        '',
        '&expectedRevision=0',
        '&expectedRevision=2&expectedRevision=1',
        '&expectedRevision=2&language=de',
        `&expectedRevision=2&documentId=${randomUUID()}`,
      ])
        expect((await world.human(path + suffix)).status).toBe(400);
    });

    it('identifies a newly declared technical copy in the ZIP manifest and localized index without declaration details', async () => {
      vi.stubEnv('AUDIT_REVIEW_WORD_ENABLED', 'true');
      const { caseId, draftId, pieceId, original } = await selectedDraft();
      await accept(draftId);
      const note = 'Private technical conversion details';
      const originalSha256 = 'a'.repeat(64);
      await json(
        await world.human(`/cases/${caseId}/pieces/${pieceId}/provenance`, {
          method: 'POST',
          body: { kind: 'declared_technical_copy', note, originalSha256 },
        }),
        201,
      );
      for (const language of ['en', 'fr', 'ro', 'ru'] as const) {
        const response = await world.human(
          `/drafts/${draftId}/export?format=zip&expectedRevision=2&language=${language}`,
        );
        expect(response.status).toBe(200);
        const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
        expect(files['source-01.pdf']).toEqual(original);
        const manifest = new TextDecoder().decode(files['manifest.json']);
        const index = new TextDecoder().decode(files['index.txt']);
        const parsed: unknown = JSON.parse(manifest);
        expect(parsed).toMatchObject({
          originals: [
            {
              path: 'source-01.pdf',
              provenance: 'declared_technical_copy',
              sha256: createHash('sha256').update(original).digest('hex'),
            },
          ],
        });
        expect(index).toContain(
          REVIEW_EXPORT_LABELS[language].provenance.declared_technical_copy,
        );
        for (const content of [index, manifest]) {
          expect(content).not.toContain(note);
          expect(content).not.toContain(originalSha256);
        }
      }
    });

    it('refuses an unregistered draft model and evidence later declared generated', async () => {
      vi.stubEnv('AUDIT_REVIEW_WORD_ENABLED', 'true');
      const { caseId, draftId, pieceId } = await selectedDraft();
      await accept(draftId);
      await json(
        await world.human(`/cases/${caseId}/pieces/${pieceId}/provenance`, {
          method: 'POST',
          body: { kind: 'declared_generated' },
        }),
        201,
      );
      await expectHiddenPack(draftId, 2);
      // A past model cannot be submitted through the current public form.
      const id = randomUUID();
      await world.fixture.databasePool.query(
        `INSERT INTO audit_form_drafts
           (id,workspace_id,company_id,project_id,case_id,selection_id,family,
            model_version,case_revision,reading_snapshot_hash,rule_set_fingerprint,
            actor_membership_id,idempotency_key,fingerprint,status,created_at)
         SELECT $1,workspace_id,company_id,project_id,case_id,selection_id,family,
            'unregistered/v1',case_revision,reading_snapshot_hash,rule_set_fingerprint,
            actor_membership_id,$2,fingerprint,status,created_at
         FROM audit_form_drafts WHERE id=$3`,
        [id, randomUUID(), draftId],
      );
      expect(await world.draftView(caseId, id)).not.toHaveProperty(
        'reviewPackAvailable',
      );
      await expectHiddenPack(id, 1);
    });

    it.each([4, 5])(
      'checks the four-original limit with %i distinct PDFs of identical content',
      async (count) => {
        vi.stubEnv('AUDIT_REVIEW_WORD_ENABLED', 'true');
        const caseId = await world.fixture.caseWithApplication();
        const bytes =
          count === 4
            ? await preservedPdfAtLimit()
            : await fictionalPdf([[quote]]);
        for (let i = 0; i < count; i++)
          await world.attachPdf({
            caseId,
            title: `Fictional preserved PDF ${i}`,
            role: 'other',
            bytes,
          });
        const selectionId = await world.select(caseId);
        await world.readAll(selectionId);
        const citations = rows((await world.pieces(selectionId)).pieces)
          .filter((piece) =>
            text(piece.documentTitle).startsWith('Fictional preserved PDF'),
          )
          .map((piece) => ({
            pieceId: text(piece.pieceId),
            locator: 'page:1',
            quote,
          }));
        expect(citations).toHaveLength(count);
        const { draftId, fields } = await world.drafted(
          await world.submit({
            selectionId,
            family,
            fields: [
              {
                key: 'totalHeadcount',
                status: 'proposed',
                value: '131',
                citations,
              },
            ],
          }),
        );
        expect(fields.totalHeadcount).toMatchObject({ outcome: 'accepted' });
        await accept(draftId);
        if (count === 4)
          expect(
            (await readWord(await exportOf(draftId))).paragraphs,
          ).toContain(quote);
        const response = await packOf(draftId, 2);
        if (count === 5) {
          expect(response.status).toBe(413);
          expect(response.headers.get('content-disposition')).toBeNull();
          expect(await response.text()).not.toContain(
            'Fictional preserved PDF',
          );
          return;
        }
        expect(response.status).toBe(200);
        const archive = new Uint8Array(await response.arrayBuffer());
        expect(archive.byteLength).toBeGreaterThan(4 * bytes.byteLength);
        expect(archive.byteLength).toBeLessThanOrEqual(101 * MiB);
        expect(response.headers.get('content-length')).toBe(
          String(archive.byteLength),
        );
        const files = unzipSync(archive);
        const manifest = record(
          JSON.parse(new TextDecoder().decode(files['manifest.json'])),
        );
        const originals = rows(manifest.originals);
        expect(originals).toHaveLength(4);
        expect(
          new Set(originals.map((entry) => entry.representationId)).size,
        ).toBe(4);
        for (const original of originals) {
          expect(original.byteSize).toBe(bytes.byteLength);
          expect(
            Buffer.compare(
              files[text(original.path)] ?? new Uint8Array(),
              bytes,
            ),
          ).toBe(0);
        }
      },
    );
  },
);
