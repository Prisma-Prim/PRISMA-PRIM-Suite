import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';
import type { TestProject } from 'vitest/node';
import { createIsolatedPostgresTestDatabase } from '../src/database/isolated-postgres-test-database.js';

export async function prepareRestTemplate(baseDatabaseUrl: string) {
  const template = await createIsolatedPostgresTestDatabase({
    baseDatabaseUrl,
    namePrefix: 'ci_rest',
  });
  try {
    // PostgreSQL can clone a database only after its last client disconnects.
    const client = new Client({ connectionString: template.targetUrl });
    try {
      await client.connect();
      await migrate(drizzle(client), { migrationsFolder: './drizzle' });
    } finally {
      await client.end();
    }
    await template.administrationPool.query(
      `ALTER DATABASE "${template.databaseName}" ALLOW_CONNECTIONS false`,
    );
    return template;
  } catch (error) {
    await template.close();
    throw error;
  }
}

export async function setup(project: TestProject) {
  const baseDatabaseUrl = process.env.TEST_DATABASE_URL;
  if (!baseDatabaseUrl) return;
  const template = await prepareRestTemplate(baseDatabaseUrl);
  project.provide('ciRestTemplate', template.databaseName);
  return template.close;
}
