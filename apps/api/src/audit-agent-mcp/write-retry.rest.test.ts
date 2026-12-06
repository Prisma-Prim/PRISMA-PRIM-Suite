import { randomUUID } from 'node:crypto';
import { createServer, request as httpRequest, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CERTIFICATION_OWNER,
  json,
  openCoverageWorld,
  rows,
  type CoverageWorld,
} from '../audit-assistance/audit-agent-coverage.test-support.js';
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

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_mcp_write_retry',
        workspaceId: WORKSPACE_ID,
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
  },
);
