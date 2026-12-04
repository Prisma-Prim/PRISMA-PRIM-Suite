import { resolve } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';

async function migrateDesktopDatabase() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString)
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
    await migrate(drizzle({ client: pool }), {
      migrationsFolder: resolve('drizzle'),
    });
  } finally {
    await pool.end();
  }
}

void migrateDesktopDatabase();
