import { createHash, randomUUID } from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import { strFromU8, unzipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  applicationFacts,
  CERTIFICATION_READER,
} from '../../certification/certification.test-support.js';
import { extractDocumentText } from '../../document-text-extraction/index.js';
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
import { REVIEW_EXPORT_LABELS } from '../review-export.labels.js';
import { REVIEW_WORD_MIME } from '../review-word-export.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const family = 'certification-application';
const reviewer = 'fictional-word-reviewer';
const sourceGrant = '/company-received-audit-source-access-assignments';
const programmeGrant = '/company-certification-programme-manager-assignments';
const quote = 'Total headcount: 131 employees';
const nameQuote = 'Legal name: Lactis Demo SRL';

/** Four PDFs at the extractor's 5 MiB limit reach the 20 MiB pack limit. */
async function fiveMiBPdf() {
  const size = 5 * 1024 * 1024;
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
  'Authorized Word review export for one frozen application model',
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
    ) {
      return json(
        await world.human(`/drafts/${draftId}/reviews`, {
          subject,
          method: 'POST',
          body: {
            expectedRevision: 1,
            fieldKey,
            decision: 'accept',
            scope: 'case_exception',
          },
        }),
        201,
      );
    }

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
          count === 4 ? await fiveMiBPdf() : await fictionalPdf([[quote]]);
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
        expect(archive.byteLength).toBeLessThanOrEqual(21 * 1024 * 1024);
        const files = unzipSync(archive);
        const manifest = record(
          JSON.parse(new TextDecoder().decode(files['manifest.json'])),
        );
        const originals = rows(manifest.originals);
        expect(originals).toHaveLength(4);
        expect(
          new Set(originals.map((entry) => entry.representationId)).size,
        ).toBe(4);
        for (const original of originals)
          expect(
            Buffer.from(files[text(original.path)] ?? []).equals(bytes),
          ).toBe(true);
      },
    );
  },
);
