import { randomUUID } from 'node:crypto';
import { createServer, request as httpRequest, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CERTIFICATION_OWNER,
  fictionalPdf,
  viewField,
  text,
  json,
  openCoverageWorld,
  rows,
  type CoverageWorld,
} from '../audit-assistance/audit-agent-coverage.test-support.js';
import { CERTIFICATION_READER } from '../certification/certification.test-support.js';
import { openLiveAgent, type LiveAgent } from './live-agent.test-support.js';

/**
 * A draft submission whose reply is lost after PRISMA stored it. The scripted
 * agent follows the error contract only: it reuses its idempotencyKey when the
 * error says to, and otherwise starts a fresh submission with a new key.
 * Following that contract must never leave two drafts for one submission.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000004301';

/**
 * A proxy to the API that forwards every request and, once, drops the
 * connection after the API answered a draft submission: the draft is stored,
 * the agent never hears it.
 */
async function lossyProxy(origin: string) {
  let dropped = false;
  const target = new URL(origin);
  const server: Server = createServer((incoming, outgoing) => {
    const upstream = httpRequest(
      {
        host: target.hostname,
        port: target.port,
        method: incoming.method,
        path: incoming.url,
        headers: incoming.headers,
      },
      (answer) => {
        const chunks: Buffer[] = [];
        answer.on('data', (chunk: Buffer) => chunks.push(chunk));
        answer.on('end', () => {
          const submission =
            incoming.method === 'POST' &&
            (incoming.url ?? '').endsWith('/drafts');
          if (submission && !dropped) {
            dropped = true;
            incoming.socket.destroy();
            return;
          }
          outgoing.writeHead(answer.statusCode ?? 502, answer.headers);
          outgoing.end(Buffer.concat(chunks));
        });
      },
    );
    incoming.pipe(upstream);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No proxy.');
  return {
    origin: `http://127.0.0.1:${address.port}`,
    dropNextSubmission() {
      dropped = false;
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: a retried draft submission',
  { timeout: 240_000 },
  () => {
    let world: CoverageWorld;
    let proxy: Awaited<ReturnType<typeof lossyProxy>>;
    let agent: LiveAgent;
    let caseId = '';
    let now = Date.parse('2026-11-07T08:00:00Z');

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_mcp_write_retry',
        workspaceId: WORKSPACE_ID,
        serverClock: { now: () => new Date(now) },
      });
      caseId = await world.fixture.caseWithApplication();
      proxy = await lossyProxy(world.origin);
      agent = await openLiveAgent({
        origin: proxy.origin,
        workspaceId: WORKSPACE_ID,
        companyId: world.fixture.companyId,
        subject: CERTIFICATION_OWNER,
      });
    }, 240_000);

    afterAll(async () => {
      await agent?.close();
      await proxy?.close();
      await world?.close();
    });

    it('stores one draft when the agent follows the error after a lost reply', async () => {
      const listed = rows((await agent.value('list_audit_dossiers', {})).items);
      const orderReference = listed.find(
        (entry) => entry.caseId === caseId,
      )?.orderReference;
      const selection = await agent.value('select_audit_dossier', {
        caseId,
        orderReference,
        idempotencyKey: randomUUID(),
      });
      const model = await agent.value('get_form_model', {
        selectionId: selection.selectionId,
        family: 'certification-application',
      });
      const submission = {
        selectionId: selection.selectionId,
        family: 'certification-application',
        modelVersion: model.modelVersion,
        caseRevision: model.caseRevision,
        readingSnapshotHash: model.readingSnapshotHash,
        fields: [{ key: 'declaredLegalName', status: 'to_complete' }],
      };

      let key = randomUUID();
      let outcome = await agent.call('submit_form_draft', {
        ...submission,
        idempotencyKey: key,
      });
      expect(outcome.ok).toBe(false);
      for (let attempt = 0; attempt < 3 && !outcome.ok; attempt += 1) {
        const next = outcome.ok ? '' : String(outcome.error.next ?? '');
        // The agent reuses its key only when the error tells it to.
        if (!next.includes('same idempotencyKey')) key = randomUUID();
        outcome = await agent.call('submit_form_draft', {
          ...submission,
          idempotencyKey: key,
        });
      }
      expect(outcome.ok).toBe(true);

      const drafts = rows(
        (await json(await world.human(`/cases/${caseId}/drafts`), 200)).drafts,
      );
      expect(drafts).toHaveLength(1);
    });
    it('recovers the committed draft after a lost reply and an expired selection', async () => {
      await world.fixture.grant(
        CERTIFICATION_OWNER,
        '/company-document-project-organizer-assignments',
      );
      const currentCase = await world.fixture.caseWithApplication();
      const source = await world.projectSource({
        projectId: world.fixture.projectId,
        clientId: world.clientId,
        title: 'Fictional scan to replace',
        bytes: await fictionalPdf(['image-only']),
      });
      const quote = 'Legal name: Lactis Demo SRL';
      await world.projectSource({
        projectId: world.fixture.projectId,
        clientId: world.clientId,
        title: 'Fictional registry extract',
        bytes: await fictionalPdf([[quote]]),
      });
      const selectionId = await world.select(currentCase);
      await world.readAll(selectionId);
      expect(rows((await world.pieces(selectionId)).pieces)).toContainEqual(
        expect.objectContaining({
          documentTitle: 'Fictional scan to replace',
          state: 'unreadable',
        }),
      );
      const citedPiece = rows((await world.pieces(selectionId)).pieces).find(
        (piece) => piece.documentTitle === 'Fictional registry extract',
      );
      const citation = {
        pieceId: text(citedPiece?.pieceId),
        locator: 'page:1',
        quote,
      };
      const submissionKey = randomUUID();
      const model = await agent.value('get_form_model', {
        selectionId,
        family: 'certification-application',
      });
      const submission = {
        selectionId,
        family: 'certification-application',
        modelVersion: model.modelVersion,
        caseRevision: model.caseRevision,
        readingSnapshotHash: model.readingSnapshotHash,
        fields: [
          {
            key: 'declaredLegalName',
            status: 'proposed',
            value: 'Lactis Demo SRL',
            citations: [citation],
          },
        ],
        idempotencyKey: submissionKey,
      };
      proxy.dropNextSubmission();
      expect((await agent.call('submit_form_draft', submission)).ok).toBe(
        false,
      );
      const readDrafts = async () =>
        rows(
          (await json(await world.human(`/cases/${currentCase}/drafts`), 200))
            .drafts,
        );
      const saved = await readDrafts();
      expect(saved).toHaveLength(1);
      const savedId = text(saved[0]?.draftId);
      const eventCount = async () =>
        (
          await world.fixture.databasePool.query<{ total: number }>(
            'SELECT count(*)::int AS total FROM activity_log_events WHERE workspace_id = $1',
            [WORKSPACE_ID],
          )
        ).rows[0]?.total;
      const eventsBefore = await eventCount();
      now += 25 * 60 * 60 * 1000;
      const expired = await agent.call('submit_form_draft', submission);
      expect(expired).toMatchObject({
        ok: false,
        error: {
          error: 'selection_expired',
          next: expect.stringContaining('get_draft_reviews'),
        },
      });
      const freshSelection = await world.select(currentCase);
      const recover = () =>
        agent.value('get_draft_reviews', {
          selectionId: freshSelection,
          submissionKey,
        });
      expect((await recover()).drafts).toMatchObject([
        {
          draftId: saved[0]?.draftId,
          modelVersion: model.modelVersion,
          recovery: {
            caseRevision: model.caseRevision,
            readingSnapshotHash: model.readingSnapshotHash,
            freshness: {
              modelChanged: false,
              caseChanged: false,
              readingChanged: false,
            },
          },
        },
      ]);
      expect(await readDrafts()).toEqual(saved);
      expect(await eventCount()).toBe(eventsBefore);
      expect(
        await agent.call('submit_form_draft', {
          ...submission,
          selectionId: freshSelection,
        }),
      ).toMatchObject({
        ok: false,
        error: { error: 'idempotency_conflict' },
      });

      // The auditor replaces the scan through the ordinary working PDF upload.
      await world.upload({
        ...source,
        expectedRevision: 2,
        bytes: await fictionalPdf([['Legal name: Fictional Dairy SRL']]),
      });
      await world.readAll(freshSelection);
      expect(rows((await world.pieces(freshSelection)).pieces)).toContainEqual(
        expect.objectContaining({
          documentTitle: 'Fictional scan to replace',
          state: 'readable',
        }),
      );
      expect((await recover()).drafts).toMatchObject([
        {
          draftId: saved[0]?.draftId,
          recovery: {
            readingSnapshotHash: model.readingSnapshotHash,
            freshness: {
              modelChanged: false,
              caseChanged: false,
              readingChanged: true,
            },
          },
        },
      ]);
      // Linking received evidence to the Case also advances its native revision.
      await world.attachPdf({
        caseId: currentCase,
        role: 'other',
        title: 'Fictional supplementary evidence',
        bytes: await fictionalPdf([
          ['Supplementary evidence from the fictional client.'],
        ]),
      });
      expect((await recover()).drafts).toMatchObject([
        {
          draftId: savedId,
          recovery: {
            freshness: {
              modelChanged: false,
              caseChanged: true,
              readingChanged: true,
            },
          },
        },
      ]);
      expect(
        rows(
          viewField(
            await world.draftView(currentCase, savedId),
            'declaredLegalName',
          ).citations,
        ),
      ).toMatchObject([
        { pieceId: citation.pieceId, locator: citation.locator, quote },
      ]);
    });

    it('confines recovery to the author, Case and currently authorized family', async () => {
      const currentCase = await world.fixture.caseWithApplication();
      const selectionId = await world.select(currentCase);
      const submissionKey = randomUUID();
      const model = await world.formModel(
        selectionId,
        'certification-application',
      );
      const saved = await agent.value('submit_form_draft', {
        selectionId,
        family: 'certification-application',
        modelVersion: model.modelVersion,
        caseRevision: model.caseRevision,
        readingSnapshotHash: model.readingSnapshotHash,
        fields: [{ key: 'declaredLegalName', status: 'to_complete' }],
        idempotencyKey: submissionKey,
      });
      const recover = () =>
        agent.value('get_draft_reviews', { selectionId, submissionKey });
      expect((await recover()).drafts).toMatchObject([
        { draftId: saved.draftId },
      ]);
      for (const invalid of ['%00', 'first&submissionKey=second']) {
        const response = await world.agent(
          `/selections/${selectionId}/drafts?submissionKey=${invalid}`,
        );
        expect(response.status).toBe(400);
      }
      const otherCase = await world.select(caseId);
      expect(
        (
          await agent.value('get_draft_reviews', {
            selectionId: otherCase,
            submissionKey,
          })
        ).drafts,
      ).toEqual([]);

      // A member who can see this family's ordinary drafts still cannot use another member's recovery key.
      const manager = '/company-certification-programme-manager-assignments';
      for (const grant of [
        manager,
        '/company-document-registrar-assignments',
        '/company-document-content-reader-assignments',
        '/company-received-audit-source-access-assignments',
      ])
        await world.fixture.grant(CERTIFICATION_READER, grant);
      const otherMember = await world.select(currentCase, {
        subject: CERTIFICATION_READER,
      });
      const asOther = async (suffix: string) =>
        rows(
          (
            await json(
              await world.agent(`/selections/${otherMember}/drafts${suffix}`, {
                subject: CERTIFICATION_READER,
              }),
              200,
            )
          ).drafts,
        );
      expect(await asOther('')).toContainEqual(
        expect.objectContaining({ draftId: saved.draftId }),
      );
      expect(await asOther(`?submissionKey=${submissionKey}`)).toEqual([]);

      expect(
        (
          await world.fixture.call(
            CERTIFICATION_OWNER,
            `${manager}/${world.fixture.membership(CERTIFICATION_OWNER)}/${world.fixture.companyId}`,
            { method: 'DELETE', company: null },
          )
        ).status,
      ).toBe(200);
      expect((await recover()).drafts).toEqual([]);
      await world.fixture.grant(CERTIFICATION_OWNER, manager);
      expect((await recover()).drafts).toHaveLength(1);
      expect(text(rows((await recover()).drafts)[0]?.draftId)).toBe(
        saved.draftId,
      );
    });
  },
);
