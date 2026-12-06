import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  createIsolatedPostgresTestDatabase,
  type IsolatedPostgresTestDatabase,
} from './isolated-postgres-test-database.js';
import {
  createPostgresRestTestHarness,
  type PostgresRestTestHarness,
} from './postgres-rest-test-harness.js';

/**
 * A database failure behind a real route answers the generic 500 and is
 * logged without the values the request sent: a query's parameters and the
 * database's row detail carry Client data. What helps a diagnosis stays:
 * the route, the SQL text with its placeholders, the SQLSTATE, the
 * constraint and the table.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const WORKSPACE_ID = '00000000-0000-4000-8000-000000003501';
const SUBJECT = 'database-error-log-owner';
const MARKER = 'FICTIONAL-LOG-MARKER-5521';
const PROBE = 'fictional_log_probe';

describe.skipIf(!databaseUrl)(
  'Database failures in the logs',
  { timeout: 120_000 },
  () => {
    let database: IsolatedPostgresTestDatabase | undefined;
    let harness: PostgresRestTestHarness | undefined;

    beforeAll(async () => {
      if (!databaseUrl) throw new Error('TEST_DATABASE_URL is required.');
      database = await createIsolatedPostgresTestDatabase({
        baseDatabaseUrl: databaseUrl,
        namePrefix: 'database_error_log',
      });
      harness = await createPostgresRestTestHarness({
        databaseUrl: database.targetUrl,
        environment: {
          NODE_ENV: 'test',
          ACCESS_IDENTITY_MODE: 'test',
          ACCESS_BOOTSTRAP_EXTERNAL_PROVIDER: 'deterministic-test',
          ACCESS_BOOTSTRAP_EXTERNAL_SUBJECT: SUBJECT,
          ACCESS_BOOTSTRAP_WORKSPACE_ID: WORKSPACE_ID,
          ACCESS_BOOTSTRAP_WORKSPACE_NAME: 'Database error log',
        },
      });
      // A test-only check in this isolated database: a Company whose name
      // holds the marker violates it, so the insert fails in PostgreSQL.
      await harness.pool.query(
        `ALTER TABLE companies ADD CONSTRAINT ${PROBE} CHECK (display_name NOT LIKE '%${MARKER}%')`,
      );
    }, 240_000);

    afterAll(async () => {
      await harness?.close();
      await database?.close();
    });

    /** Creates a Company named `displayName`, capturing what is logged meanwhile. */
    async function createCompany(displayName: string) {
      if (!harness) throw new Error('Missing harness.');
      const logged: string[] = [];
      const capture = (chunk: unknown) => {
        logged.push(
          typeof chunk === 'string'
            ? chunk
            : chunk instanceof Uint8Array
              ? Buffer.from(chunk).toString('utf8')
              : String(chunk),
        );
        return true;
      };
      const stdout = vi
        .spyOn(process.stdout, 'write')
        .mockImplementation(capture);
      const stderr = vi
        .spyOn(process.stderr, 'write')
        .mockImplementation(capture);
      let response: Response;
      try {
        response = await fetch(`${harness.origin}/api/companies`, {
          method: 'POST',
          headers: {
            'x-test-external-provider': 'deterministic-test',
            'x-test-external-subject': SUBJECT,
            'x-test-display-name': 'Database Error Owner',
            'x-test-email': 'database-error-owner@example.test',
            'content-type': 'application/json',
            'idempotency-key': randomUUID(),
          },
          body: JSON.stringify({ displayName }),
        });
        await new Promise((resolve) => setImmediate(resolve));
      } finally {
        stdout.mockRestore();
        stderr.mockRestore();
      }
      return { response, output: logged.join('') };
    }

    it('logs a failed insert without the values the request sent', async () => {
      const { response, output } = await createCompany(`Company ${MARKER}`);

      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({
        statusCode: 500,
        message: 'Internal server error',
      });
      // The failure was logged, and nothing the request sent is in it.
      expect(output).toContain(PROBE);
      expect(output).not.toContain(MARKER);
      expect(output).toContain('23514');
      expect(output).toContain('insert into "companies"');
      expect(output).toContain('POST /api/companies');
    });

    it('logs no value that a line break dresses up as a call frame', async () => {
      // Drizzle's message, which opens its stack, quotes the bound values: a
      // value line shaped like a frame must not pass for one.
      const { response, output } = await createCompany(
        `Company\n    at ${MARKER}`,
      );

      expect(response.status).toBe(500);
      expect(output).toContain(PROBE);
      expect(output).not.toContain(MARKER);
    });
  },
);
