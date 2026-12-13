import { resolve } from 'node:path';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';

async function assertSupportedProfile(
  pool: Pool,
  migrationsFolder: string,
  installation: string,
) {
  const { rows } = await pool.query<Record<string, unknown>>(`
    SELECT to_regclass('public.workspaces') IS NOT NULL AS workspace,
           to_regclass('drizzle.__drizzle_migrations') IS NOT NULL AS journal
  `);
  const schema = rows[0];
  if (!schema || (schema.workspace === true && schema.journal !== true)) {
    throw new Error('PRISMA desktop refused an unrecognized database.');
  }
  if (schema.journal === true) {
    const expected = readMigrationFiles({ migrationsFolder });
    const history = await pool.query<Record<string, unknown>>(
      'SELECT hash, created_at::text AS instant FROM drizzle.__drizzle_migrations ORDER BY created_at, id',
    );
    if (
      history.rows.length > expected.length ||
      history.rows.some((row, index) => {
        const migration = expected[index];
        return (
          !migration ||
          row.hash !== migration.hash ||
          row.instant !== String(migration.folderMillis)
        );
      })
    ) {
      throw new Error(
        'This PRISMA package cannot open the installed database version.',
      );
    }
  }
  if (schema.workspace === true) {
    const workspaces = await pool.query<Record<string, unknown>>(
      'SELECT id::text AS id FROM public.workspaces LIMIT 2',
    );
    if (workspaces.rows.length === 0) return;
    const users = await pool.query<Record<string, unknown>>(
      "SELECT external_subject AS subject FROM public.internal_users WHERE external_provider = 'desktop' AND external_subject = $1",
      [installation],
    );
    if (
      workspaces.rows.length !== 1 ||
      workspaces.rows[0]?.id !== installation ||
      users.rows[0]?.subject !== installation
    ) {
      throw new Error(
        'The saved PRISMA database belongs to a different installation identity.',
      );
    }
  }
}

async function migrateDesktopDatabase() {
  const connectionString = process.env.DATABASE_URL;
  const installation = process.env.ACCESS_BOOTSTRAP_EXTERNAL_SUBJECT;
  if (
    !connectionString ||
    !installation ||
    process.env.ACCESS_BOOTSTRAP_WORKSPACE_ID !== installation
  )
    throw new Error('PRISMA desktop requires its private database.');
  const target = new URL(connectionString);
  if (
    target.protocol !== 'postgresql:' ||
    target.hostname !== '127.0.0.1' ||
    !target.port ||
    target.username !== 'prisma' ||
    target.pathname !== '/postgres'
  ) {
    throw new Error(
      'PRISMA desktop refused a database target outside its private runtime.',
    );
  }
  const pool = new Pool({ connectionString });
  try {
    const migrationsFolder = resolve('drizzle');
    await assertSupportedProfile(pool, migrationsFolder, installation);
    await migrate(drizzle({ client: pool }), {
      migrationsFolder,
    });
  } finally {
    await pool.end();
  }
}

void migrateDesktopDatabase();
