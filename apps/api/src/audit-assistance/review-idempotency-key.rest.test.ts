import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CERTIFICATION_OWNER,
  openCoverageWorld,
  record,
  type CoverageWorld,
} from './audit-agent-coverage.test-support.js';

/**
 * Every write of the human channel (agent audit assistance contract, "Human
 * channel shapes") refuses a missing, blank or overlong Idempotency-Key with
 * the documented coded 400, `{code, message}`, before anything is read or
 * written. Fictional data only.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000003801';

describe.skipIf(!databaseUrl)(
  'Agent audit assistance: human channel Idempotency-Key',
  { timeout: 120_000 },
  () => {
    let world: CoverageWorld;
    const id = randomUUID();

    /** One human-channel write with the key header as given, or without it. */
    async function write(path: string, key: string | null) {
      const response = await fetch(
        `${world.origin}/api/audit-assistance${path}`,
        {
          method: 'POST',
          headers: {
            'x-test-external-provider': 'deterministic-test',
            'x-test-external-subject': CERTIFICATION_OWNER,
            'x-test-display-name': `Synthetic ${CERTIFICATION_OWNER}`,
            'x-test-email': `${CERTIFICATION_OWNER}@example.test`,
            'x-company-context-id': world.fixture.companyId,
            'content-type': 'application/json',
            ...(key === null ? {} : { 'idempotency-key': key }),
          },
          body: JSON.stringify({ expectedRevision: 1 }),
        },
      );
      const body = record(await response.json());
      return { status: response.status, code: body.code };
    }

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL required');
      world = await openCoverageWorld({
        databaseUrl,
        namePrefix: 'audit_human_key',
        workspaceId: WORKSPACE_ID,
      });
    }, 240_000);

    afterAll(async () => {
      await world?.close();
    });

    const writes = [
      `/drafts/${id}/reviews`,
      `/drafts/${id}/apply`,
      '/improvement/rules',
      '/improvement/rules/decisions',
      `/cases/${id}/pieces/${id}/provenance`,
    ];

    it.each(writes)(
      'refuses %s without a key, with a blank key or with an overlong key, with a code',
      async (path) => {
        for (const key of [null, '   ', 'k'.repeat(201)])
          expect(await write(path, key), `key ${String(key)}`).toEqual({
            status: 400,
            code: 'invalid_idempotency_key',
          });
      },
    );
  },
);
