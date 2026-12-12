import { randomUUID } from 'node:crypto';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  compactPdfText,
  inspectCommercialPdf,
} from '../commercial-pdf/pdf-inspection.test-support.mjs';
import {
  CERTIFICATION_AUDITOR,
  CERTIFICATION_OWNER,
  CERTIFICATION_READER,
  openCertificationFixture,
  record,
  text,
} from '../certification/certification.test-support.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000001701';
/** A second member with the native authority of the application family. */
const RULE_AUTHOR = 'audit-rule-author';
const AGENT_AUDIENCE = 'prisma-audit-agent-fictional';
const APPLICATION_V2 = 'prisma-iso22000-2018-application/v2';

function rows(value: unknown) {
  if (!Array.isArray(value)) throw new Error('Expected a public array.');
  return value.map(record);
}

/** A fictional native-text PDF; one line list per page. */
async function fictionalPdf(pages: readonly (readonly string[])[]) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const instant = new Date('2026-01-15T00:00:00Z');
  pdf.setCreationDate(instant);
  pdf.setModificationDate(instant);
  for (const lines of pages) {
    const page = pdf.addPage([595, 842]);
    lines.forEach((line, index) =>
      page.drawText(line, { x: 40, y: 780 - index * 30, size: 12, font }),
    );
  }
  return new Uint8Array(await pdf.save({ useObjectStreams: false }));
}

describe.skipIf(!databaseUrl)(
  'Agent audit assistance human channel',
  { timeout: 120_000 },
  () => {
    let fixture: Awaited<ReturnType<typeof openCertificationFixture>>;
    let origin = '';
    let clientId = '';
    let caseId = '';
    let selectionId = '';
    let readingSnapshotHash = '';
    let questionnaire = '';
    let register = '';
    let draftId = '';
    let otherCompany = '';
    let correctionReview = '';

    function identity(subject: string) {
      return {
        'x-test-external-provider': 'deterministic-test',
        'x-test-external-subject': subject,
        'x-test-display-name': `Synthetic ${subject}`,
        'x-test-email': `${subject}@example.test`,
      };
    }

    function agent(
      path: string,
      options: { method?: 'GET' | 'POST'; body?: unknown } = {},
    ) {
      return fetch(`${origin}/api/audit-agent${path}`, {
        method: options.method ?? 'GET',
        headers: {
          ...identity(CERTIFICATION_OWNER),
          'x-company-context-id': fixture.companyId,
          'x-agent-client': 'fictional-client/1.0',
          'x-agent-model': 'fictional-model',
          'content-type': 'application/json',
          'idempotency-key': randomUUID(),
        },
        ...(options.body === undefined
          ? {}
          : { body: JSON.stringify(options.body) }),
      });
    }

    /** The human channel, as the ordinary web actor. */
    function human(
      path: string,
      options: {
        subject?: string;
        method?: 'GET' | 'POST';
        body?: unknown;
        key?: string;
        company?: string;
      } = {},
    ) {
      return fixture.call(
        options.subject ?? CERTIFICATION_OWNER,
        `/audit-assistance${path}`,
        {
          method: options.method ?? 'GET',
          body: options.body,
          key: options.key,
          company: options.company,
        },
      );
    }

    async function json(response: Response, status: number) {
      const body: unknown = await response.json();
      expect(response.status, JSON.stringify(body)).toBe(status);
      return record(body);
    }

    async function code(response: Response, status: number) {
      return text((await json(response, status)).code);
    }

    async function attachPdf(input: {
      role: string;
      expectedRevision: number;
      title: string;
      bytes: Uint8Array<ArrayBuffer>;
    }) {
      const document = await fixture.created(
        await fixture.call(CERTIFICATION_OWNER, '/documents', {
          method: 'POST',
          body: {
            type: 'received-audit-source',
            clientId,
            title: input.title,
            purpose: 'Fictional source for the human review channel test',
          },
        }),
      );
      const documentId = text(document.id);
      const versionId = text(record(document.version).id);
      const uploaded = await fetch(
        `${origin}/api/documents/${documentId}/versions/${versionId}/content?expectedRevision=1&fileName=fictional.pdf`,
        {
          method: 'POST',
          headers: {
            ...identity(CERTIFICATION_OWNER),
            'x-company-context-id': fixture.companyId,
            'content-type': 'application/pdf',
            'idempotency-key': randomUUID(),
          },
          body: input.bytes,
        },
      );
      const representationId = text(
        (await fixture.created(uploaded)).representationId,
      );
      const designated = await fixture.call(
        CERTIFICATION_OWNER,
        `/documents/${documentId}/versions/${versionId}/official-designation`,
        { method: 'POST', body: { expectedRevision: 2 } },
      );
      expect(designated.status).toBe(200);
      await fixture.created(
        await fixture.call(
          CERTIFICATION_OWNER,
          `/certification-cases/${caseId}/documents`,
          {
            method: 'POST',
            body: {
              expectedRevision: input.expectedRevision,
              role: input.role,
              documentId,
              versionId,
              representationId,
            },
          },
        ),
      );
    }

    async function submitDraft(
      caseRevision: number,
      fields: unknown[],
    ): Promise<Record<string, unknown>> {
      return json(
        await agent(`/selections/${selectionId}/drafts`, {
          method: 'POST',
          body: {
            family: 'certification-application',
            modelVersion: APPLICATION_V2,
            caseRevision,
            readingSnapshotHash,
            fields,
          },
        }),
        201,
      );
    }

    const cite = (pieceId: string, quote: string) => ({
      pieceId,
      locator: 'page:1',
      quote,
    });

    async function drafts() {
      return rows(
        (await json(await human(`/cases/${caseId}/drafts`), 200)).drafts,
      );
    }

    async function applicationVersions() {
      const result = await fixture.databasePool.query<{ total: number }>(
        `SELECT count(*)::int AS total FROM certification_step_versions
          WHERE case_id = $1 AND step = 'application'`,
        [caseId],
      );
      return result.rows[0]?.total ?? 0;
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      process.env.AUDIT_AGENT_ENABLED = 'true';
      process.env.AUDIT_AGENT_TOKEN_AUDIENCE = AGENT_AUDIENCE;
      fixture = await openCertificationFixture({
        databaseUrl,
        namePrefix: 'audit_review',
        workspaceId: WORKSPACE_ID,
        additionalSubjects: [RULE_AUTHOR],
      });
      const probe = await fixture.call(
        CERTIFICATION_OWNER,
        '/access/current-actor',
        { company: null },
      );
      origin = new URL(probe.url).origin;
      for (const path of [
        '/company-context-assignments',
        '/company-director-client-assignments',
        '/company-project-assignments',
        '/company-certification-reader-assignments',
        '/company-certification-programme-manager-assignments',
      ])
        await fixture.grant(RULE_AUTHOR, path);
      const project = await fixture.databasePool.query<{ client: string }>(
        'SELECT client_account_id AS client FROM projects WHERE id = $1',
        [fixture.projectId],
      );
      clientId = text(project.rows[0]?.client);
      caseId = await fixture.caseWithApplication();
      await attachPdf({
        role: 'questionnaire',
        expectedRevision: 2,
        title: 'Fictional application form',
        bytes: await fictionalPdf([
          [
            'FICTIONAL APPLICATION - no official value',
            'Legal name: Lactis Demo SRL',
            'Total headcount: 130 employees',
          ],
        ]),
      });
      await attachPdf({
        role: 'evidence',
        expectedRevision: 3,
        title: 'Fictional register extract',
        bytes: await fictionalPdf([
          ['FICTIONAL REGISTER EXTRACT', 'Legal name: Lactis Demo SRL'],
        ]),
      });
      const listed = rows((await json(await agent('/dossiers'), 200)).items);
      const orderReference = text(
        listed.find((entry) => entry.caseId === caseId)?.orderReference,
      );
      selectionId = text(
        (
          await json(
            await agent('/selections', {
              method: 'POST',
              body: { caseId, orderReference },
            }),
            201,
          )
        ).selectionId,
      );
      await json(
        await agent(`/selections/${selectionId}/reading-steps`, {
          method: 'POST',
          body: { maxPieces: 5 },
        }),
        200,
      );
      const pieces = rows(
        (await json(await agent(`/selections/${selectionId}/pieces`), 200))
          .pieces,
      );
      questionnaire = text(
        pieces.find((piece) => piece.category === 'case:questionnaire')
          ?.pieceId,
      );
      register = text(
        pieces.find((piece) => piece.category === 'case:evidence')?.pieceId,
      );
      readingSnapshotHash = text(
        (await json(await agent(`/selections/${selectionId}/findings`), 200))
          .readingSnapshotHash,
      );
      draftId = text(
        (
          await submitDraft(4, [
            {
              key: 'declaredLegalName',
              status: 'proposed',
              value: 'Lactis Demo SRL',
              citations: [cite(questionnaire, 'Legal name: Lactis Demo SRL')],
            },
            {
              key: 'totalHeadcount',
              status: 'proposed',
              value: '130',
              citations: [
                cite(questionnaire, 'Total headcount: 130 employees'),
              ],
            },
            {
              key: 'requestedScope',
              status: 'proposed',
              value: 'Production of yoghurt',
              citations: [cite(questionnaire, 'Scope: Production of yoghurt')],
            },
          ])
        ).draftId,
      );
    }, 240_000);

    afterAll(async () => {
      delete process.env.AUDIT_AGENT_TOKEN_AUDIENCE;
      await fixture?.close();
    });

    it('refuses a request presenting the agent audience before any read', async () => {
      const payload = Buffer.from(
        JSON.stringify({ aud: [AGENT_AUDIENCE], sub: 'fictional' }),
      ).toString('base64url');
      for (const path of [
        `cases/${caseId}/drafts`,
        `drafts/${draftId}/export?format=zip&expectedRevision=1`,
      ]) {
        const refused = await fetch(`${origin}/api/audit-assistance/${path}`, {
          headers: {
            ...identity(CERTIFICATION_OWNER),
            'x-company-context-id': fixture.companyId,
            authorization: `Bearer e30.${payload}.fictional`,
          },
        });
        expect(refused.status).toBe(403);
        expect(refused.headers.get('content-disposition')).toBeNull();
      }
      expect((await human(`/cases/${caseId}/drafts`)).status).toBe(200);
    });

    it('lists the draft with piece standing and a recorded, not validated, native step', async () => {
      const [draft] = await drafts();
      expect(draft).toMatchObject({
        draftId,
        family: 'certification-application',
        status: 'in_review',
        revision: 1,
        caseRevision: 4,
        currentCaseRevision: 4,
        applied: null,
        declaredClient: 'fictional-client/1.0',
        nativeStep: {
          state: 'recorded',
          validationAct: 'application_review_accepted',
        },
      });
      const legalName = rows(draft?.fields).find(
        (field) => field.key === 'declaredLegalName',
      );
      expect(legalName).toMatchObject({
        evidence: 'cited',
        currentValue: 'Lactis Demo SRL',
        reviews: [],
      });
      expect(rows(legalName?.citations)[0]).toMatchObject({
        pieceId: questionnaire,
        provenance: 'as_uploaded',
        origin: 'received',
        approval: 'official',
        sha256: expect.stringMatching(/^[a-f0-9]{64}$/u),
        passage: { text: expect.stringContaining('Lactis Demo SRL') },
      });
    });

    it('states how each piece was read, so a reviewer never takes an unread piece for an absent fact', async () => {
      const view = await json(await human(`/cases/${caseId}/pieces`), 200);
      expect(
        rows(view.pieces).find((piece) => piece.pieceId === questionnaire),
      ).toMatchObject({ state: 'readable', unitsTotal: 1, unitsReadable: 1 });
    });

    it('records a technical copy with its reason, idempotently, and keeps the attributed history', async () => {
      const path = `/cases/${caseId}/pieces/${register}/provenance`;
      expect(
        await code(
          await human(path, {
            method: 'POST',
            body: { kind: 'declared_technical_copy' },
          }),
          400,
        ),
      ).toBe('invalid_provenance');
      const key = randomUUID();
      const body = {
        kind: 'declared_technical_copy',
        originalSha256: 'C'.repeat(64),
        note: 'Fictional scan of the paper register extract.',
      };
      const recorded = await json(
        await human(path, { method: 'POST', key, body }),
        201,
      );
      expect(recorded).toEqual({
        pieceId: register,
        provenance: 'declared_technical_copy',
      });
      expect(
        await json(await human(path, { method: 'POST', key, body }), 201),
      ).toEqual(recorded);
      expect(
        await code(
          await human(path, {
            method: 'POST',
            key,
            body: { kind: 'declared_original' },
          }),
          409,
        ),
      ).toBe('idempotency_conflict');

      const view = await json(await human(`/cases/${caseId}/pieces`), 200);
      expect(view).toMatchObject({
        caseId,
        originalsEstablished: false,
        canDeclare: true,
      });
      const copy = rows(view.pieces).find(
        (piece) => piece.pieceId === register,
      );
      expect(copy).toMatchObject({
        provenance: 'declared_technical_copy',
        origin: 'received',
        approval: 'official',
        kind: 'pdf',
      });
      expect(rows(copy?.declarations)).toEqual([
        expect.objectContaining({
          kind: 'declared_technical_copy',
          originalSha256: 'c'.repeat(64),
          note: 'Fictional scan of the paper register extract.',
          actor: {
            membershipId: fixture.membership(CERTIFICATION_OWNER),
            displayName: `Synthetic ${CERTIFICATION_OWNER}`,
          },
        }),
      ]);
      const stored = await fixture.databasePool.query<{ total: number }>(
        'SELECT count(*)::int AS total FROM audit_piece_provenance_declarations WHERE case_id = $1',
        [caseId],
      );
      expect(stored.rows[0]?.total).toBe(1);
    });

    it('rejects a citation of a piece declared generated and shows it as generated', async () => {
      await json(
        await human(`/cases/${caseId}/pieces/${register}/provenance`, {
          method: 'POST',
          body: { kind: 'declared_generated' },
        }),
        201,
      );
      const generated = await submitDraft(4, [
        {
          key: 'declaredLegalName',
          status: 'proposed',
          value: 'Lactis Demo SRL',
          citations: [cite(register, 'Legal name: Lactis Demo SRL')],
        },
      ]);
      const field = rows(generated.fields)[0];
      expect(field?.outcome).toBe('rejected');
      expect(field?.codes).toContain('generated_source');
      const listed = (await drafts()).find(
        (entry) => entry.draftId === generated.draftId,
      );
      expect(rows(rows(listed?.fields)[0]?.citations)[0]).toMatchObject({
        pieceId: register,
        provenance: 'declared_generated',
        origin: 'generated',
      });
      const pieces = await json(await human(`/cases/${caseId}/pieces`), 200);
      const history = rows(
        rows(pieces.pieces).find((piece) => piece.pieceId === register)
          ?.declarations,
      ).map((entry) => entry.kind);
      expect(history).toEqual([
        'declared_generated',
        'declared_technical_copy',
      ]);
      // A generated field is never acceptable.
      expect(
        await code(
          await human(`/drafts/${text(generated.draftId)}/reviews`, {
            method: 'POST',
            body: {
              expectedRevision: 1,
              fieldKey: 'declaredLegalName',
              decision: 'accept',
              scope: 'case_exception',
            },
          }),
          400,
        ),
      ).toBe('not_acceptable');
    });

    it('records reviews at the shown revision, replays them and refuses stale ones', async () => {
      const key = randomUUID();
      const accept = {
        expectedRevision: 1,
        fieldKey: 'declaredLegalName',
        decision: 'accept',
        scope: 'case_exception',
      };
      const receipt = await json(
        await human(`/drafts/${draftId}/reviews`, {
          method: 'POST',
          key,
          body: accept,
        }),
        201,
      );
      expect(receipt).toMatchObject({ draftId, revision: 2 });
      expect(
        await json(
          await human(`/drafts/${draftId}/reviews`, {
            method: 'POST',
            key,
            body: accept,
          }),
          201,
        ),
      ).toEqual(receipt);
      expect(
        await code(
          await human(`/drafts/${draftId}/reviews`, {
            method: 'POST',
            body: accept,
          }),
          409,
        ),
      ).toBe('stale_draft');
      expect(
        await code(
          await human(`/drafts/${draftId}/reviews`, {
            method: 'POST',
            body: { ...accept, expectedRevision: 2, fieldKey: 'sites' },
          }),
          400,
        ),
      ).toBe('field_not_reviewable');
      expect(
        await code(
          await human(`/drafts/${draftId}/reviews`, {
            method: 'POST',
            body: {
              expectedRevision: 2,
              fieldKey: 'totalHeadcount',
              decision: 'reject',
              scope: 'case_exception',
            },
          }),
          400,
        ),
      ).toBe('reason_required');
      const corrected = await json(
        await human(`/drafts/${draftId}/reviews`, {
          method: 'POST',
          body: {
            expectedRevision: 2,
            fieldKey: 'totalHeadcount',
            decision: 'correct',
            replacementValue: '131',
            reasonCode: 'wrong_format',
            scope: 'recurring',
            note: 'Fictional: the form counts seasonal staff.',
          },
        }),
        201,
      );
      correctionReview = text(corrected.reviewId);
      const draft = (await drafts()).find((entry) => entry.draftId === draftId);
      const headcount = rows(draft?.fields).find(
        (field) => field.key === 'totalHeadcount',
      );
      expect(rows(headcount?.reviews).at(-1)).toMatchObject({
        reviewId: correctionReview,
        draftRevision: 2,
        decision: 'correct',
        replacementValue: '131',
        reasonCode: 'wrong_format',
        scope: 'recurring',
      });
    });

    it('holds the document content reader assignment until the review commits', async () => {
      const contentReaders = '/company-document-content-reader-assignments';
      await fixture.grant(
        RULE_AUTHOR,
        '/company-document-registrar-assignments',
      );
      await fixture.grant(RULE_AUTHOR, contentReaders);
      const reviewedDraftId = text(
        (
          await submitDraft(4, [
            {
              key: 'declaredLegalName',
              status: 'proposed',
              value: 'Lactis Demo SRL',
              citations: [cite(questionnaire, 'Legal name: Lactis Demo SRL')],
            },
          ])
        ).draftId,
      );

      // The first review write comes after all its authority checks.
      const hold = await fixture.holdTable(
        'audit_draft_field_reviews',
        'SHARE',
      );
      const reviewing = human(`/drafts/${reviewedDraftId}/reviews`, {
        subject: RULE_AUTHOR,
        method: 'POST',
        body: {
          expectedRevision: 1,
          fieldKey: 'declaredLegalName',
          decision: 'accept',
          scope: 'case_exception',
        },
      });
      let revoking: Promise<Response> | undefined;
      let lockObservation: string;
      try {
        await expect.poll(() => hold.waiting(), { timeout: 10_000 }).toBe(true);
        let revocationStatus: number | undefined;
        const membershipId = fixture.membership(RULE_AUTHOR);
        revoking = fixture
          .call(
            CERTIFICATION_OWNER,
            `${contentReaders}/${membershipId}/${fixture.companyId}`,
            { method: 'DELETE', company: null },
          )
          .then((response) => {
            revocationStatus = response.status;
            return response;
          });
        lockObservation = await vi.waitUntil(
          async () => {
            if (revocationStatus !== undefined)
              return `revocation completed with HTTP ${revocationStatus} while the review was held`;
            const locks = await fixture.databasePool.query<{
              waiting: boolean;
            }>(
              `SELECT EXISTS (
               SELECT 1 FROM pg_stat_activity revocation
               JOIN pg_locks review ON review.pid = ANY(pg_blocking_pids(revocation.pid))
               WHERE revocation.datname = current_database()
                 AND revocation.wait_event_type = 'Lock'
                 AND review.relation = 'audit_draft_field_reviews'::regclass
                 AND review.mode = 'RowExclusiveLock' AND NOT review.granted
             ) AS waiting`,
            );
            return (
              locks.rows[0]?.waiting &&
              'revocation waiting for the review transaction'
            );
          },
          { timeout: 10_000 },
        );
      } finally {
        await hold.release();
        await Promise.allSettled([reviewing, revoking]);
      }
      expect(await json(await reviewing, 201)).toMatchObject({
        draftId: reviewedDraftId,
        revision: 2,
      });
      expect((await revoking).status).toBe(200);
      expect(lockObservation).toBe(
        'revocation waiting for the review transaction',
      );
      expect(
        (await human(`/cases/${caseId}/drafts`, { subject: RULE_AUTHOR }))
          .status,
      ).toBe(404);
    });

    it('answers another Company exactly as a missing draft', async () => {
      otherCompany = text(
        (
          await fixture.created(
            await fixture.call(CERTIFICATION_OWNER, '/companies', {
              method: 'POST',
              company: null,
              body: { displayName: 'Synthetic Other Body' },
            }),
          )
        ).id,
      );
      for (const path of [
        '/company-project-assignments',
        '/company-director-client-assignments',
        '/company-certification-reader-assignments',
        '/company-certification-programme-manager-assignments',
      ])
        await fixture.created(
          await fixture.call(CERTIFICATION_OWNER, path, {
            method: 'POST',
            company: null,
            body: {
              companyId: otherCompany,
              workspaceMembershipId: fixture.membership(CERTIFICATION_OWNER),
            },
          }),
        );
      const body = { expectedRevision: 3 };
      const foreign = await human(`/drafts/${draftId}/apply`, {
        method: 'POST',
        company: otherCompany,
        body,
      });
      const missing = await human(`/drafts/${randomUUID()}/apply`, {
        method: 'POST',
        company: otherCompany,
        body,
      });
      expect(foreign.status).toBe(404);
      expect(missing.status).toBe(404);
      expect(await foreign.json()).toEqual(await missing.json());
      expect(
        (await human(`/cases/${caseId}/drafts`, { company: otherCompany }))
          .status,
      ).toBe(404);
      expect(await applicationVersions()).toBe(1);
    });

    it('exports a draft as a non-official review PDF within its Company only', async () => {
      const exported = await human(`/drafts/${draftId}/export?language=en`);
      expect(exported.status).toBe(200);
      expect(exported.headers.get('content-type')).toMatch(
        /^application\/pdf/u,
      );
      expect(exported.headers.get('content-disposition')).toBe(
        `attachment; filename="agent-proposal-${draftId.slice(0, 8)}.pdf"`,
      );
      const bytes = new Uint8Array(await exported.arrayBuffer());
      // The PDF names the agent review export as its maker, not the register.
      const metadata = await PDFDocument.load(bytes, { updateMetadata: false });
      expect(metadata.getCreator()).toBe(
        'PRISMA-PRIM Suite agent review export',
      );
      expect(metadata.getProducer()).toMatch(/^AGENT_REVIEW_EXPORT_PDF\/1; /u);
      expect(metadata.getProducer()).not.toContain('REGISTER');
      // The same draft always yields the same bytes.
      const again = await human(`/drafts/${draftId}/export?language=en`);
      expect(Buffer.from(await again.arrayBuffer()).equals(bytes)).toBe(true);
      const pages = await inspectCommercialPdf(bytes);
      const mark = compactPdfText(
        'Non-official draft for review — not a certification body document',
      );
      // The mark is on every page, before anything else.
      for (const page of pages)
        expect(compactPdfText(page.text)).toContain(mark);
      const content = compactPdfText(pages.map((page) => page.text).join('\n'));
      for (const value of [
        'Agent proposal for review: Certification application',
        APPLICATION_V2,
        draftId,
        'Legal name',
        '“Legal name: Lactis Demo SRL”',
        'Case attachment: Application questionnaire · Page 1',
        'Recorded, not validated',
      ])
        expect(content, value).toContain(compactPdfText(value));
      for (const absent of ['case:questionnaire', 'page:1', 'Signature'])
        expect(content, absent).not.toContain(compactPdfText(absent));

      const french = await human(`/drafts/${draftId}/export?language=fr`);
      expect(french.status).toBe(200);
      expect(
        compactPdfText(
          (
            await inspectCommercialPdf(
              new Uint8Array(await french.arrayBuffer()),
            )
          )
            .map((page) => page.text)
            .join('\n'),
        ),
      ).toContain(
        compactPdfText(
          'Brouillon non officiel pour revue — pas un document de l’organisme de certification',
        ),
      );
      expect(
        await code(await human(`/drafts/${draftId}/export?language=de`), 400),
      ).toBe('invalid_export');

      const foreign = await human(`/drafts/${draftId}/export`, {
        company: otherCompany,
      });
      const missing = await human(`/drafts/${randomUUID()}/export`, {
        company: otherCompany,
      });
      expect(foreign.status).toBe(404);
      expect(missing.status).toBe(404);
      expect(await foreign.text()).toBe(await missing.text());
      expect((await human(`/drafts/${randomUUID()}/export`)).status).toBe(404);

      const payload = Buffer.from(
        JSON.stringify({ aud: [AGENT_AUDIENCE], sub: 'fictional' }),
      ).toString('base64url');
      const agentToken = await fetch(
        `${origin}/api/audit-assistance/drafts/${draftId}/export`,
        {
          headers: {
            ...identity(CERTIFICATION_OWNER),
            'x-company-context-id': fixture.companyId,
            authorization: `Bearer e30.${payload}.fictional`,
          },
        },
      );
      expect(agentToken.status).toBe(403);
    });

    it('applies the reviewed values once, as recorded and not validated', async () => {
      const key = randomUUID();
      const receipt = await json(
        await human(`/drafts/${draftId}/apply`, {
          method: 'POST',
          key,
          body: { expectedRevision: 3 },
        }),
        201,
      );
      expect(receipt).toEqual({ draftId, appliedCaseRevision: 5 });
      expect(
        await json(
          await human(`/drafts/${draftId}/apply`, {
            method: 'POST',
            key,
            body: { expectedRevision: 3 },
          }),
          201,
        ),
      ).toEqual(receipt);
      expect(await applicationVersions()).toBe(2);
      const draft = (await drafts()).find((entry) => entry.draftId === draftId);
      expect(draft).toMatchObject({
        status: 'applied',
        applied: { caseRevision: 5 },
        nativeStep: { state: 'recorded' },
      });
      expect(
        rows(draft?.fields).find((field) => field.key === 'totalHeadcount')
          ?.currentValue,
      ).toBe('131');
      expect(
        await code(
          await human(`/drafts/${draftId}/apply`, {
            method: 'POST',
            body: { expectedRevision: 3 },
          }),
          409,
        ),
      ).toBe('draft_closed');
    });

    it('writes nothing when the Case changed since the draft', async () => {
      const stale = text(
        (
          await submitDraft(5, [
            {
              key: 'totalHeadcount',
              status: 'proposed',
              value: '130',
              citations: [
                cite(questionnaire, 'Total headcount: 130 employees'),
              ],
            },
          ])
        ).draftId,
      );
      await json(
        await human(`/drafts/${stale}/reviews`, {
          method: 'POST',
          body: {
            expectedRevision: 1,
            fieldKey: 'totalHeadcount',
            decision: 'accept',
            scope: 'case_exception',
          },
        }),
        201,
      );
      await attachPdf({
        role: 'other',
        expectedRevision: 5,
        title: 'Fictional annex',
        bytes: await fictionalPdf([['FICTIONAL ANNEX']]),
      });
      expect(
        await code(
          await human(`/drafts/${stale}/apply`, {
            method: 'POST',
            body: { expectedRevision: 2 },
          }),
          409,
        ),
      ).toBe('stale_case');
      expect(await applicationVersions()).toBe(2);
      expect(
        (await drafts()).find((entry) => entry.draftId === stale)?.status,
      ).toBe('in_review');
    });

    it('states that there is nothing to apply when the reviewed values already match the native record', async () => {
      // The Case is at revision 6 and its application already holds 131; the
      // agent first reads the annex attached since its last reading.
      await json(
        await agent(`/selections/${selectionId}/reading-steps`, {
          method: 'POST',
          body: { maxPieces: 5 },
        }),
        200,
      );
      readingSnapshotHash = text(
        (await json(await agent(`/selections/${selectionId}/findings`), 200))
          .readingSnapshotHash,
      );
      const same = text(
        (
          await submitDraft(6, [
            {
              key: 'totalHeadcount',
              status: 'proposed',
              value: '130',
              citations: [
                cite(questionnaire, 'Total headcount: 130 employees'),
              ],
            },
          ])
        ).draftId,
      );
      await json(
        await human(`/drafts/${same}/reviews`, {
          method: 'POST',
          body: {
            expectedRevision: 1,
            fieldKey: 'totalHeadcount',
            decision: 'correct',
            replacementValue: '131',
            // Not wrong_format: the observation group below stays as it is.
            reasonCode: 'other',
            scope: 'case_exception',
          },
        }),
        201,
      );
      const key = randomUUID();
      const refusal = await json(
        await human(`/drafts/${same}/apply`, {
          method: 'POST',
          key,
          body: { expectedRevision: 2 },
        }),
        409,
      );
      expect(refusal).toMatchObject({
        code: 'nothing_to_apply',
        message:
          'The reviewed values already match the native record; nothing was written.',
      });
      expect(refusal).not.toHaveProperty('failures');
      expect(
        await json(
          await human(`/drafts/${same}/apply`, {
            method: 'POST',
            key,
            body: { expectedRevision: 2 },
          }),
          409,
        ),
      ).toEqual(refusal);
      expect(await applicationVersions()).toBe(2);
      expect(
        (await drafts()).find((entry) => entry.draftId === same),
      ).toMatchObject({ status: 'in_review', applied: null });
      const receipts = await fixture.databasePool.query<{ total: number }>(
        `SELECT count(*)::int AS total FROM audit_assistance_events
          WHERE target_id = $1 AND action = 'draft.applied'`,
        [same],
      );
      expect(receipts.rows[0]?.total).toBe(0);
    });

    it('groups the correction as a recurring observation', async () => {
      const groups = rows(
        (await json(await human('/improvement/observations'), 200)).groups,
      );
      expect(
        groups.find((group) => group.fieldKey === 'totalHeadcount'),
      ).toMatchObject({
        family: 'certification-application',
        reasonCode: 'wrong_format',
        caseCount: 1,
        reviewCount: 1,
        recurring: true,
        markedRecurring: true,
        // 131 appears in no piece, so only the regression case is suggested.
        sourceRule: 'not_derived',
      });
    });

    it('lets the proposer confirm under the family authority, and disables the rule', async () => {
      const proposal = {
        kind: 'automatic_check',
        family: 'certification-application',
        fieldKey: 'totalHeadcount',
        parameters: { check: 'leave_empty_on_conflict' },
        severity: 'flag',
        sourceReviewIds: [correctionReview],
      };
      const own = await json(
        await human('/improvement/rules', { method: 'POST', body: proposal }),
        201,
      );
      expect(own).toMatchObject({ version: 1, status: 'suggested' });
      const authored = await json(
        await human('/improvement/rules', {
          subject: RULE_AUTHOR,
          method: 'POST',
          body: { ...proposal, severity: 'block' },
        }),
        201,
      );
      const ruleId = text(authored.ruleId);
      const decide = (decision: string, subject?: string) =>
        human('/improvement/rules/decisions', {
          subject,
          method: 'POST',
          body: { decision, ruleIds: [ruleId] },
        });
      // A reader holds no family authority; an auditor holds the reports'
      // only, so an application rule answers as missing.
      expect((await decide('confirm', CERTIFICATION_READER)).status).toBe(403);
      expect((await decide('confirm', CERTIFICATION_AUDITOR)).status).toBe(404);
      expect(await json(await decide('confirm', RULE_AUTHOR), 201)).toEqual({
        decision: 'confirm',
        channel: 'human_channel',
        rules: [{ ruleId, status: 'active' }],
      });
      expect(await json(await decide('disable'), 201)).toEqual({
        decision: 'disable',
        channel: 'human_channel',
        rules: [{ ruleId, status: 'disabled' }],
      });
      expect(await code(await decide('disable'), 409)).toBe(
        'rule_state_changed',
      );
      const rules = rows(
        (await json(await human('/improvement/rules'), 200)).rules,
      );
      expect(rules.find((rule) => rule.ruleId === ruleId)).toMatchObject({
        status: 'disabled',
        proposed: { by: { membershipId: fixture.membership(RULE_AUTHOR) } },
        history: [
          {
            decision: 'confirm',
            channel: 'human_channel',
            by: { membershipId: fixture.membership(RULE_AUTHOR) },
          },
          {
            decision: 'disable',
            channel: 'human_channel',
            by: { membershipId: fixture.membership(CERTIFICATION_OWNER) },
          },
        ],
      });
    });

    it('serializes provenance declarations of one piece, so the last committed one is the latest', async () => {
      // Hold the piece's declaration lock from outside: a declaration must
      // wait for it rather than commit out of order.
      const holder = await fixture.databasePool.connect();
      const pieceLock = JSON.stringify([
        'audit-piece-provenance-target',
        WORKSPACE_ID,
        fixture.companyId,
        caseId,
        register,
      ]);
      let settled = false;
      let open = false;
      try {
        await holder.query('BEGIN');
        open = true;
        await holder.query(
          'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
          [pieceLock],
        );
        const declaring = human(
          `/cases/${caseId}/pieces/${register}/provenance`,
          {
            method: 'POST',
            body: {
              kind: 'declared_technical_copy',
              originalSha256: 'D'.repeat(64),
              note: 'Fictional second scan of the register extract.',
            },
          },
        ).then((response) => {
          settled = true;
          return response;
        });
        let waiting = 0;
        for (
          let attempt = 0;
          attempt < 100 && waiting === 0 && !settled;
          attempt++
        ) {
          await new Promise((resolve) => setTimeout(resolve, 100));
          const locks = await fixture.databasePool.query<{ total: number }>(
            `SELECT count(*)::int AS total
               FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid
              WHERE l.locktype = 'advisory' AND NOT l.granted
                AND a.datname = current_database()`,
          );
          waiting = locks.rows[0]?.total ?? 0;
        }
        expect(settled).toBe(false);
        expect(waiting).toBe(1);
        await holder.query('COMMIT');
        open = false;
        expect((await declaring).status).toBe(201);
      } finally {
        if (open) await holder.query('ROLLBACK');
        holder.release();
      }
    });

    it('keeps observations and rules within their Company', async () => {
      expect(
        await json(
          await human('/improvement/rules', { company: otherCompany }),
          200,
        ),
      ).toEqual({ questions: [], rules: [], total: 0, truncated: false });
      expect(
        await json(
          await human('/improvement/observations', { company: otherCompany }),
          200,
        ),
      ).toEqual({ groups: [] });
      const [rule] = rows(
        (await json(await human('/improvement/rules'), 200)).rules,
      );
      expect(
        (
          await human('/improvement/rules/decisions', {
            method: 'POST',
            company: otherCompany,
            body: { decision: 'disable', ruleIds: [text(rule?.ruleId)] },
          })
        ).status,
      ).toBe(404);
    });
  },
);
