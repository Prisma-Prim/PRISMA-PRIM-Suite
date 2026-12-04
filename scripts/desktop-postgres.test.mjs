import assert from 'node:assert/strict';
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  postgresEnvironment,
  prepareDesktopDatabase,
  startDesktopPostgres,
} from './desktop/postgres.mjs';

test('prepares private database credentials once per installation', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'prisma desktop '));
  t.after(() => rm(directory, { recursive: true, force: true }));

  const first = await prepareDesktopDatabase(join(directory, 'first'));
  const reopened = await prepareDesktopDatabase(join(directory, 'first'));
  const second = await prepareDesktopDatabase(join(directory, 'second'));

  assert.equal(first.dataDirectory, join(directory, 'first', 'postgres'));
  assert.equal(first.password, reopened.password);
  assert.notEqual(first.password, second.password);
  assert.match(first.password, /^[a-f0-9]{64}$/);
  if (process.platform !== 'win32') {
    assert.equal((await stat(first.passwordFile)).mode & 0o777, 0o600);
    assert.equal((await stat(join(directory, 'first'))).mode & 0o777, 0o700);
  }
});

test('refuses incomplete or unprotected profile state without resetting it', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'prisma desktop '));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(join(directory, 'postgres'), { mode: 0o700 });
  await assert.rejects(
    prepareDesktopDatabase(directory),
    /password is missing/i,
  );
  assert.ok((await stat(join(directory, 'postgres'))).isDirectory());

  const passwordFile = join(directory, 'postgres-password');
  await writeFile(passwordFile, 'invalid\n', { mode: 0o600 });
  await assert.rejects(
    prepareDesktopDatabase(directory),
    /invalid database password/i,
  );
  assert.equal(await readFile(passwordFile, 'utf8'), 'invalid\n');

  if (process.platform !== 'win32') {
    await chmod(directory, 0o755);
    await assert.rejects(
      prepareDesktopDatabase(directory),
      /private directory/i,
    );
  }
});

test('desktop processes cannot inherit PostgreSQL targets or AWS credentials', () => {
  assert.deepEqual(
    postgresEnvironment({
      Path: '/runtime',
      HOME: '/account',
      PGHOST: 'foreign.example',
      pgport: '5432',
      PGSERVICEFILE: '/another/workspace',
      DATABASE_URL: 'postgres://foreign.example',
      AWS_ACCESS_KEY_ID: 'EXAMPLE-ACCESS-KEY',
      AWS_SECRET_ACCESS_KEY: 'example-not-a-secret',
      AWS_PROFILE: 'example-profile',
      AWS_SHARED_CREDENTIALS_FILE: '/account/another-application/credentials',
      DOCUMENT_MALWARE_SCANNER_ENGINE: 'guardduty',
      DOCUMENT_MALWARE_SCANNER_GUARDDUTY_BUCKET: 'example-shared-bucket',
      NODE_OPTIONS: '--inspect',
    }),
    { Path: '/runtime', HOME: '/account' },
  );
});

const postgresBin = process.env.PRISMA_DESKTOP_TEST_POSTGRES_BIN;

test(
  'reopens the bundled database with its committed records and leaves no running listener after exit',
  { skip: !postgresBin },
  async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'prisma desktop '));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const require = createRequire(
      new URL('../apps/api/package.json', import.meta.url),
    );
    const { Client } = require('pg');

    async function withDatabase(useDatabase) {
      const database = await startDesktopPostgres(directory, postgresBin).catch(
        async (error) => {
          const log = await readFile(
            join(directory, 'postgres.log'),
            'utf8',
          ).catch(() => 'No PostgreSQL startup log.');
          t.diagnostic(log);
          throw error;
        },
      );
      const client = new Client({ connectionString: database.url });
      try {
        await client.connect();
        await useDatabase(client);
      } finally {
        await client.end();
        await database.stop();
      }
      const afterExit = new Client({ connectionString: database.url });
      await assert.rejects(afterExit.connect());
      await afterExit.end();
    }

    await withDatabase(async (client) => {
      await client.query('CREATE TABLE local_installation_test (name text)');
      await client.query('INSERT INTO local_installation_test VALUES ($1)', [
        'First dossier',
      ]);
    });
    await withDatabase(async (client) => {
      const result = await client.query(
        'SELECT name FROM local_installation_test',
      );
      assert.deepEqual(result.rows, [{ name: 'First dossier' }]);
    });
  },
);
