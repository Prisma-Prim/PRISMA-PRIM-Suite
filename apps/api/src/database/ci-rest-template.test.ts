import { expect, inject, it } from 'vitest';
import { prepareRestTemplate } from '../../test-support/ci-rest-template.js';
import { createIsolatedPostgresTestDatabase } from './isolated-postgres-test-database.js';

it('rejects template names outside the CI REST namespace before connecting', async () => {
  await expect(
    createIsolatedPostgresTestDatabase({
      baseDatabaseUrl: 'postgresql://127.0.0.1:1/api_test',
      namePrefix: 'fixture',
      restTemplate: 'template1',
    }),
  ).rejects.toThrow('Invalid CI REST template name');
});

const baseDatabaseUrl = process.env.TEST_DATABASE_URL;
it.skipIf(!baseDatabaseUrl)(
  'clones a sealed migrated database without sharing writes or changing empty starts',
  async ({ onTestFinished }) => {
    if (!baseDatabaseUrl) throw new Error('TEST_DATABASE_URL is required.');
    let templateName = inject('ciRestTemplate');
    if (process.env.API_TEST_PART?.includes('/')) {
      expect(templateName).toMatch(/^ci_rest_[a-f0-9]{32}_test$/u);
    }
    if (!templateName) {
      const template = await prepareRestTemplate(baseDatabaseUrl);
      onTestFinished(template.close);
      templateName = template.databaseName;
    }

    const open = async (restTemplate?: string) => {
      const fixture = await createIsolatedPostgresTestDatabase({
        baseDatabaseUrl,
        namePrefix: 'fixture',
        restTemplate,
      });
      onTestFinished(fixture.close);
      return fixture;
    };
    const first = await open(templateName);
    const status = await first.administrationPool.query(
      'SELECT datallowconn FROM pg_database WHERE datname = $1',
      [templateName],
    );
    expect(status.rows).toEqual([{ datallowconn: false }]);
    await first.targetPool.query('CREATE TABLE local_only (id integer)');
    const second = await open(templateName);
    expect(second.databaseName).not.toBe(first.databaseName);
    const state = await second.targetPool.query(
      `SELECT EXISTS (SELECT FROM drizzle.__drizzle_migrations) AS migrated,
              to_regclass('local_only') AS inherited`,
    );
    expect(state.rows).toEqual([{ migrated: true, inherited: null }]);
    const fresh = await open();
    const empty = await fresh.targetPool.query(
      "SELECT to_regclass('drizzle.__drizzle_migrations') AS migrations",
    );
    expect(empty.rows).toEqual([{ migrations: null }]);
  },
  30_000,
);
