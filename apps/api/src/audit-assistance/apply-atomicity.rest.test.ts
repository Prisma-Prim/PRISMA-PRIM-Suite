import { randomUUID } from 'node:crypto';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CERTIFICATION_OWNER,
  openCertificationFixture,
  record,
  text,
} from '../certification/certification.test-support.js';
import {
  createPostgresRestTestHarness,
  type PostgresRestTestHarness,
} from '../database/postgres-rest-test-harness.js';

/**
 * Applying a reviewed agent draft (agent audit assistance PRD §9) is one
 * transaction on one connection: the native certification write, its
 * Activity event and receipt, the draft's applied state and the apply receipt
 * commit or roll back together, and an apply never asks the pool for a
 * second connection while it holds one.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000002501';
const APPLICATION_V2 = 'prisma-iso22000-2018-application/v2';
/** The fixture's server clock, so drafts and selections stay current. */
const FIXTURE_NOW = new Date('2026-11-07T08:00:00.000Z');
const HEADCOUNT_QUOTE = 'Total headcount: 130 employees';

function rows(value: unknown) {
  if (!Array.isArray(value)) throw new Error('Expected a public array.');
  return value.map(record);
}

/** A fictional native-text PDF of one page. */
async function fictionalPdf(lines: readonly string[]) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  pdf.setCreationDate(new Date('2026-01-15T00:00:00Z'));
  pdf.setModificationDate(new Date('2026-01-15T00:00:00Z'));
  const page = pdf.addPage([595, 842]);
  lines.forEach((line, index) =>
    page.drawText(line, { x: 40, y: 780 - index * 30, size: 12, font }),
  );
  return new Uint8Array(await pdf.save({ useObjectStreams: false }));
}

describe.skipIf(!databaseUrl)(
  'Agent draft apply atomicity and connection use',
  { timeout: 180_000 },
  () => {
    let fixture: Awaited<ReturnType<typeof openCertificationFixture>>;
    let origin = '';
    let caseId = '';
    let selectionId = '';
    let readingSnapshotHash = '';
    let questionnaire = '';
    let bounded: PostgresRestTestHarness | undefined;

    const identity = {
      'x-test-external-provider': 'deterministic-test',
      'x-test-external-subject': CERTIFICATION_OWNER,
      'x-test-display-name': `Synthetic ${CERTIFICATION_OWNER}`,
      'x-test-email': `${CERTIFICATION_OWNER}@example.test`,
    };

    function request(
      base: string,
      path: string,
      options: { method?: 'GET' | 'POST'; body?: unknown; key?: string } = {},
    ) {
      return fetch(`${base}/api${path}`, {
        method: options.method ?? 'GET',
        headers: {
          ...identity,
          'x-company-context-id': fixture.companyId,
          'x-agent-client': 'fictional-client/1.0',
          'x-agent-model': 'fictional-model',
          'content-type': 'application/json',
          'idempotency-key': options.key ?? randomUUID(),
        },
        ...(options.body === undefined
          ? {}
          : { body: JSON.stringify(options.body) }),
      });
    }

    async function json(response: Response, status: number) {
      const body: unknown = await response.json();
      expect(response.status, JSON.stringify(body)).toBe(status);
      return record(body);
    }

    async function count(query: string): Promise<number> {
      const result = await fixture.databasePool.query<{ total: number }>(
        query,
        [caseId],
      );
      return result.rows[0]?.total ?? 0;
    }

    /** Everything an apply writes, counted for the Case. */
    async function written() {
      return {
        applicationVersions: await count(
          `SELECT count(*)::int AS total FROM certification_step_versions
            WHERE case_id = $1 AND step = 'application'`,
        ),
        caseRevision: await count(
          'SELECT revision AS total FROM certification_cases WHERE id = $1',
        ),
        certificationEvents: await count(
          'SELECT count(*)::int AS total FROM certification_events WHERE case_id = $1',
        ),
        certificationReceipts: await count(
          'SELECT count(*)::int AS total FROM certification_receipts WHERE case_id = $1',
        ),
        appliedDrafts: await count(
          `SELECT count(*)::int AS total FROM audit_form_drafts
            WHERE case_id = $1 AND status = 'applied'`,
        ),
        applyReceipts: await count(
          `SELECT count(*)::int AS total FROM audit_assistance_events e
            JOIN audit_form_drafts d ON d.id = e.target_id
            WHERE d.case_id = $1 AND e.action = 'draft.applied'`,
        ),
      };
    }

    /** A draft at the current Case revision whose headcount is reviewed once. */
    async function reviewedDraft(
      review:
        | { decision: 'accept' }
        | { decision: 'correct'; replacementValue: string },
    ): Promise<string> {
      const caseRevision = await count(
        'SELECT revision AS total FROM certification_cases WHERE id = $1',
      );
      const draftId = text(
        (
          await json(
            await request(
              origin,
              `/audit-agent/selections/${selectionId}/drafts`,
              {
                method: 'POST',
                body: {
                  family: 'certification-application',
                  modelVersion: APPLICATION_V2,
                  caseRevision,
                  readingSnapshotHash,
                  fields: [
                    {
                      key: 'totalHeadcount',
                      status: 'proposed',
                      value: '130',
                      citations: [
                        {
                          pieceId: questionnaire,
                          locator: 'page:1',
                          quote: HEADCOUNT_QUOTE,
                        },
                      ],
                    },
                  ],
                },
              },
            ),
            201,
          )
        ).draftId,
      );
      await json(
        await request(origin, `/audit-assistance/drafts/${draftId}/reviews`, {
          method: 'POST',
          body: {
            expectedRevision: 1,
            fieldKey: 'totalHeadcount',
            scope: 'case_exception',
            ...(review.decision === 'accept'
              ? review
              : { ...review, reasonCode: 'other' }),
          },
        }),
        201,
      );
      return draftId;
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      process.env.AUDIT_AGENT_ENABLED = 'true';
      fixture = await openCertificationFixture({
        databaseUrl,
        namePrefix: 'audit_apply_atomic',
        workspaceId: WORKSPACE_ID,
      });
      origin = new URL(
        (
          await fixture.call(CERTIFICATION_OWNER, '/access/current-actor', {
            company: null,
          })
        ).url,
      ).origin;
      const project = await fixture.databasePool.query<{ client: string }>(
        'SELECT client_account_id AS client FROM projects WHERE id = $1',
        [fixture.projectId],
      );
      const clientId = text(project.rows[0]?.client);
      caseId = await fixture.caseWithApplication();
      const document = await fixture.created(
        await fixture.call(CERTIFICATION_OWNER, '/documents', {
          method: 'POST',
          body: {
            type: 'received-audit-source',
            clientId,
            title: 'Fictional application form',
            purpose: 'Fictional source for the apply atomicity test',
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
            ...identity,
            'x-company-context-id': fixture.companyId,
            'content-type': 'application/pdf',
            'idempotency-key': randomUUID(),
          },
          body: await fictionalPdf([
            'FICTIONAL APPLICATION - no official value',
            HEADCOUNT_QUOTE,
          ]),
        },
      );
      const representationId = text(
        (await fixture.created(uploaded)).representationId,
      );
      expect(
        (
          await fixture.call(
            CERTIFICATION_OWNER,
            `/documents/${documentId}/versions/${versionId}/official-designation`,
            { method: 'POST', body: { expectedRevision: 2 } },
          )
        ).status,
      ).toBe(200);
      await fixture.created(
        await fixture.call(
          CERTIFICATION_OWNER,
          `/certification-cases/${caseId}/documents`,
          {
            method: 'POST',
            body: {
              expectedRevision: 2,
              role: 'questionnaire',
              documentId,
              versionId,
              representationId,
            },
          },
        ),
      );
      const listed = rows(
        (await json(await request(origin, '/audit-agent/dossiers'), 200)).items,
      );
      selectionId = text(
        (
          await json(
            await request(origin, '/audit-agent/selections', {
              method: 'POST',
              body: {
                caseId,
                orderReference: text(
                  listed.find((entry) => entry.caseId === caseId)
                    ?.orderReference,
                ),
              },
            }),
            201,
          )
        ).selectionId,
      );
      await json(
        await request(
          origin,
          `/audit-agent/selections/${selectionId}/reading-steps`,
          { method: 'POST', body: { maxPieces: 5 } },
        ),
        200,
      );
      questionnaire = text(
        rows(
          (
            await json(
              await request(
                origin,
                `/audit-agent/selections/${selectionId}/pieces`,
              ),
              200,
            )
          ).pieces,
        ).find((piece) => piece.category === 'case:questionnaire')?.pieceId,
      );
      readingSnapshotHash = text(
        (
          await json(
            await request(
              origin,
              `/audit-agent/selections/${selectionId}/findings`,
            ),
            200,
          )
        ).readingSnapshotHash,
      );
    }, 240_000);

    afterAll(async () => {
      await bounded?.close();
      await fixture?.close();
    });

    it('commits nothing when the apply fails after the native write, and a retry then applies', async () => {
      const draftId = await reviewedDraft({
        decision: 'correct',
        replacementValue: '131',
      });
      const before = await written();
      // A test-only fault in this isolated database: the draft's update to
      // `applied`, which follows the native write, fails.
      await fixture.databasePool.query(
        "CREATE FUNCTION audit_apply_test_fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Synthetic apply fault'; END $$",
      );
      await fixture.databasePool.query(
        "CREATE TRIGGER audit_apply_test_fault BEFORE UPDATE ON audit_form_drafts FOR EACH ROW WHEN (NEW.status = 'applied') EXECUTE FUNCTION audit_apply_test_fault()",
      );
      try {
        const failed = await request(
          origin,
          `/audit-assistance/drafts/${draftId}/apply`,
          { method: 'POST', body: { expectedRevision: 2 } },
        );
        expect(failed.status).toBe(500);
        expect(await written()).toEqual(before);
      } finally {
        await fixture.databasePool.query(
          'DROP FUNCTION audit_apply_test_fault() CASCADE',
        );
      }
      // A new attempt, under a new key, is not stuck behind a Case revision
      // that a half-committed apply moved.
      expect(
        await json(
          await request(origin, `/audit-assistance/drafts/${draftId}/apply`, {
            method: 'POST',
            body: { expectedRevision: 2 },
          }),
          201,
        ),
      ).toEqual({ draftId, appliedCaseRevision: before.caseRevision + 1 });
      expect(await written()).toEqual({
        applicationVersions: before.applicationVersions + 1,
        caseRevision: before.caseRevision + 1,
        certificationEvents: before.certificationEvents + 1,
        certificationReceipts: before.certificationReceipts + 1,
        appliedDrafts: before.appliedDrafts + 1,
        applyReceipts: before.applyReceipts + 1,
      });
    });

    it('serves concurrent applies through a single pooled connection', async () => {
      const drafts = [
        await reviewedDraft({ decision: 'accept' }),
        await reviewedDraft({ decision: 'accept' }),
        await reviewedDraft({ decision: 'accept' }),
      ];
      const before = await written();
      const connectionString = fixture.databasePool.options.connectionString;
      if (typeof connectionString !== 'string')
        throw new Error('Missing isolated connection configuration.');
      // A second real App over the same isolated data, with one connection
      // and a finite acquisition deadline: an apply that asked for a second
      // connection while holding the first would wait out the deadline.
      bounded = await createPostgresRestTestHarness({
        databaseUrl: connectionString,
        environment: { NODE_ENV: 'test', ACCESS_IDENTITY_MODE: 'test' },
        serverClock: { now: () => FIXTURE_NOW },
        applicationPoolConfiguration: { max: 1, connectionTimeoutMillis: 5000 },
      });
      const boundedOrigin = bounded.origin;
      const answers = await Promise.all(
        drafts.map(async (draftId) => {
          const response = await request(
            boundedOrigin,
            `/audit-assistance/drafts/${draftId}/apply`,
            { method: 'POST', body: { expectedRevision: 2 } },
          );
          const body = record(await response.json());
          return { draftId, status: response.status, body };
        }),
      );
      // The drafts share one bound Case revision: the first apply writes,
      // the others find the Case changed and write nothing.
      expect(answers.map((answer) => answer.status).sort()).toEqual([
        201, 409, 409,
      ]);
      const applied = answers.find((answer) => answer.status === 201);
      expect(applied?.body).toEqual({
        draftId: applied?.draftId,
        appliedCaseRevision: before.caseRevision + 1,
      });
      expect(
        answers
          .filter((answer) => answer.status === 409)
          .map((answer) => answer.body.code),
      ).toEqual(['stale_case', 'stale_case']);
      expect(await written()).toEqual({
        ...before,
        applicationVersions: before.applicationVersions + 1,
        caseRevision: before.caseRevision + 1,
        certificationEvents: before.certificationEvents + 1,
        certificationReceipts: before.certificationReceipts + 1,
        appliedDrafts: before.appliedDrafts + 1,
        applyReceipts: before.applyReceipts + 1,
      });
    });
  },
);
