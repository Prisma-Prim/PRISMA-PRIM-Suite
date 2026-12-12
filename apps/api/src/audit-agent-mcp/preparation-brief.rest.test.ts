import { randomUUID } from 'node:crypto';
import { CERTIFICATION_READER } from '../certification/certification.test-support.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CERTIFICATION_OWNER,
  fictionalPdf,
  openCoverageWorld,
  json,
  record,
  rows,
  text,
  type CoverageWorld,
} from '../audit-assistance/audit-agent-coverage.test-support.js';
import { openLiveAgent, type LiveAgent } from './live-agent.test-support.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const workspaceId = '00000000-0000-4000-8000-000000001750';
const quote = 'Signed by both parties on 2026-09-12.';

describe.skipIf(!databaseUrl)(
  'Audit preparation brief through MCP',
  { timeout: 240_000 },
  () => {
    let world: CoverageWorld;
    let agent: LiveAgent;
    let caseId: string;
    let selectionId: string;
    let pieceId: string;
    let agreementDraftId: string;

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      let instant = Date.parse('2026-11-07T08:00:00Z');
      world = await openCoverageWorld({
        serverClock: { now: () => new Date(instant++) },
        databaseUrl,
        workspaceId,
        namePrefix: 'audit_preparation_brief',
      });
      agent = await openLiveAgent({
        origin: world.origin,
        workspaceId,
        companyId: world.fixture.companyId,
        subject: CERTIFICATION_OWNER,
      });
      caseId = await world.fixture.agreedCase();
      await world.attachPdf({
        caseId,
        role: 'agreement',
        title: 'Signed agreement',
        bytes: await fictionalPdf([
          [quote, 'Legal name: First Fictional Dairy SRL'],
        ]),
      });
      await world.attachPdf({
        caseId,
        role: 'other',
        title: 'Image questionnaire',
        bytes: await fictionalPdf(['image-only']),
      });
      await world.attachPdf({
        caseId,
        role: 'other',
        title: 'Conflicting questionnaire',
        bytes: await fictionalPdf([['Legal name: Second Fictional Dairy SRL']]),
      });
      selectionId = await world.select(caseId);
      await world.readAll(selectionId);
      pieceId = text(
        rows((await world.pieces(selectionId)).pieces).find(
          (item) => item.documentTitle === 'Signed agreement',
        )?.pieceId,
      );
      agreementDraftId = (
        await world.drafted(
          await world.submit({
            selectionId,
            family: 'certification-agreement',
            fields: [
              {
                key: 'signedOn',
                status: 'proposed',
                value: '2026-09-12',
                citations: [
                  { pieceId, locator: 'page:1', quote },
                  {
                    pieceId,
                    locator: 'page:1',
                    quote: 'both parties on 2026-09-12',
                  },
                ],
              },
            ],
          }),
        )
      ).draftId;
    }, 240_000);

    afterAll(async () => {
      await agent?.close();
      await world?.close();
    });

    it('keeps the cited agreement alongside the latest of more than fifty application drafts and explains the unreadable scan', async () => {
      const model = await agent.value('get_form_model', {
        selectionId,
        family: 'certification-application',
      });
      let newest = '';
      for (let index = 0; index < 51; index++) {
        const response = await agent.value('submit_form_draft', {
          selectionId,
          idempotencyKey: randomUUID(),
          family: 'certification-application',
          modelVersion: model.modelVersion,
          caseRevision: model.caseRevision,
          readingSnapshotHash: model.readingSnapshotHash,
          fields: [{ key: 'declaredLegalName', status: 'to_complete' }],
        });
        newest = text(response.draftId);
      }
      const history = rows(
        (await agent.value('get_draft_reviews', { selectionId })).drafts,
      );
      expect(history).toHaveLength(50);
      expect(
        history.every((draft) => draft.family === 'certification-application'),
      ).toBe(true);
      const before = await world.caseRevision(caseId);
      const brief = await agent.value('get_audit_preparation_brief', {
        selectionId,
      });
      const families = rows(brief.families);
      expect(
        families.find((item) => item.family === 'certification-agreement'),
      ).toMatchObject({
        humanOnlyFields: ['agreementAttachmentId'],
        humanReviewPending: true,
        nativeStep: { state: 'recorded', validationAct: 'no_validation_act' },
      });
      const agreement = record(
        families.find((item) => item.family === 'certification-agreement')
          ?.draft,
      );
      expect(agreement).toMatchObject({
        draftId: agreementDraftId,
        freshness: {
          modelChanged: false,
          caseChanged: false,
          readingChanged: false,
        },
        fields: [
          expect.objectContaining({
            key: 'signedOn',
            proposedValue: '2026-09-12',
            citations: [
              expect.objectContaining({
                pieceId,
                versionId: expect.any(String),
                versionNumber: 1,
                locator: 'page:1',
                quote,
              }),
              expect.objectContaining({
                pieceId,
                locator: 'page:1',
                quote: 'both parties on 2026-09-12',
              }),
            ],
          }),
        ],
      });
      expect(
        families.find((item) => item.family === 'certification-application'),
      ).toMatchObject({
        draft: { draftId: newest },
        findings: expect.arrayContaining([
          expect.objectContaining({ field: 'legalName', conflict: true }),
        ]),
      });
      expect(brief).toMatchObject({
        coverage: {
          remaining: 0,
          dossierState: 'incomplete',
          absenceEstablished: false,
          blockers: expect.arrayContaining([
            expect.objectContaining({
              documentTitle: 'Image questionnaire',
              reason: 'no_native_text',
              next: 'provide_readable_version',
            }),
          ]),
        },
      });
      expect(await world.caseRevision(caseId)).toBe(before);
      const decision = await world.human(
        '/drafts/' + agreementDraftId + '/reviews',
        {
          method: 'POST',
          body: {
            expectedRevision: 1,
            fieldKey: 'signedOn',
            decision: 'reject',
            reasonCode: 'wrong_source',
            scope: 'case_exception',
          },
        },
      );
      expect(decision.status).toBe(201);
      const reviewed = await agent.value('get_audit_preparation_brief', {
        selectionId,
      });
      expect(
        rows(reviewed.families).find(
          (item) => item.family === 'certification-agreement',
        ),
      ).toMatchObject({
        humanReviewPending: false,
        draft: {
          status: 'in_review',
          fields: [
            expect.objectContaining({ key: 'signedOn', review: 'reject' }),
          ],
        },
      });
    });
    it('distinguishes immutable bindings from a changed Case, visible reading and superseded model', async () => {
      const current = await world.formModel(
        selectionId,
        'certification-application',
      );
      const seed = (
        await world.drafted(
          await world.submit({
            selectionId,
            family: 'certification-application',
            fields: [{ key: 'declaredLegalName', status: 'to_complete' }],
          }),
        )
      ).draftId;
      // Import a synthetic legacy submission, which cannot be made through the current model.
      const historic = randomUUID();
      await world.fixture.databasePool.query(
        `INSERT INTO audit_form_drafts SELECT (jsonb_populate_record(NULL::audit_form_drafts, to_jsonb(d)
          || jsonb_build_object('id', $2::uuid, 'idempotency_key', $2::text,
             'created_at', d.created_at + interval '1 millisecond', 'model_version', 'prisma-iso22000-2018-application/v1'))).*
          FROM audit_form_drafts d WHERE id = $1`,
        [seed, historic],
      );
      await world.attachPdf({
        caseId,
        role: 'other',
        title: 'Revised questionnaire',
        bytes: await fictionalPdf([['Legal name: Revised fictional dairy']]),
      });
      const brief = await agent.value('get_audit_preparation_brief', {
        selectionId,
      });
      expect(
        rows(brief.families).find(
          (item) => item.family === 'certification-application',
        ),
      ).toMatchObject({
        modelVersion: current.modelVersion,
        draft: {
          draftId: historic,
          caseRevision: current.caseRevision,
          readingSnapshotHash: current.readingSnapshotHash,
          modelVersion: 'prisma-iso22000-2018-application/v1',
          freshness: {
            modelChanged: true,
            caseChanged: true,
            readingChanged: true,
          },
        },
      });
      expect(brief.caseRevision).not.toBe(current.caseRevision);
      expect(brief.readingSnapshotHash).not.toBe(current.readingSnapshotHash);
    });

    it('rechecks source and family access on each call and discloses no protected values or counts', async () => {
      const subject = CERTIFICATION_READER;
      const sources = '/company-received-audit-source-access-assignments';
      const programme = '/company-certification-programme-manager-assignments';
      for (const grant of [
        sources,
        programme,
        '/company-document-registrar-assignments',
        '/company-document-content-reader-assignments',
      ])
        await world.fixture.grant(subject, grant);
      const selection = await world.select(caseId, { subject });
      const reader = await openLiveAgent({
        origin: world.origin,
        workspaceId,
        companyId: world.fixture.companyId,
        subject,
      });
      const read = () =>
        reader.value('get_audit_preparation_brief', { selectionId: selection });
      const revoke = (path: string) =>
        world.fixture.call(
          CERTIFICATION_OWNER,
          path +
            '/' +
            world.fixture.membership(subject) +
            '/' +
            world.fixture.companyId,
          { method: 'DELETE', company: null },
        );
      try {
        expect(JSON.stringify(await read())).toContain(quote);
        expect((await revoke(sources)).status).toBe(200);
        const limited = await read();
        expect(limited.coverage).toMatchObject({
          absenceEstablished: false,
          blockers: [],
          counts: { pending: 0, unreadable: 0, readable: 0 },
        });
        expect(
          rows(limited.families).find(
            (item) => item.family === 'certification-agreement',
          ),
        ).toMatchObject({ draft: { draftId: agreementDraftId, fields: [] } });
        for (const hidden of [
          quote,
          pieceId,
          'Signed agreement',
          'Image questionnaire',
          '2026-09-12',
        ])
          expect(JSON.stringify(limited)).not.toContain(hidden);
        expect((await revoke(programme)).status).toBe(200);
        expect((await read()).families).toEqual([]);
      } finally {
        await reader.close();
      }
    });
    it('points to a readable representation of the same Document Version after a manual replacement upload', async () => {
      await world.fixture.grant(
        CERTIFICATION_OWNER,
        '/company-document-project-organizer-assignments',
      );
      const client = await world.clientProject({
        name: 'Fictional scan replacement',
      });
      const selectedCase = await world.openCase({ ...client, facts: null });
      const scan = await world.projectSource({
        ...client,
        title: 'Audit questionnaire scan',
        bytes: await fictionalPdf(['image-only']),
      });
      const selection = await world.select(selectedCase);
      await world.readAll(selection);
      const read = () =>
        agent.value('get_audit_preparation_brief', { selectionId: selection });
      const [old] = rows(record((await read()).coverage).blockers);
      expect(old).toMatchObject({
        versionId: scan.versionId,
        state: 'unreadable',
        next: 'provide_readable_version',
      });
      const versions = await json(
        await world.fixture.call(
          CERTIFICATION_OWNER,
          '/documents/' + scan.documentId + '/versions',
        ),
        200,
      );
      const revision = versions.workingRevision;
      if (typeof revision !== 'number')
        throw new Error('Expected the Document working revision');
      await world.upload({
        ...scan,
        expectedRevision: revision,
        bytes: await fictionalPdf([['Total headcount: 42']]),
      });
      await world.readAll(selection);
      const readable = rows((await world.pieces(selection)).pieces).find(
        (item) => item.state === 'readable',
      );
      expect(readable).toBeDefined();
      const coverage = record((await read()).coverage);
      expect(coverage).toMatchObject({
        dossierState: 'incomplete',
        absenceEstablished: false,
        remaining: 0,
        blockers: [
          expect.objectContaining({
            pieceId: old?.pieceId,
            versionId: scan.versionId,
            state: 'unreadable',
            next: 'compare_readable_representation',
            readablePieceId: readable?.pieceId,
          }),
        ],
      });
    });
  },
);
