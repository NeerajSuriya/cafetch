import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { closeDatabasePool, getDatabasePool } from './database';

type AppliedMigration = {
  name: string;
  checksum: string;
};

type Migration = {
  name: string;
  sql: string;
  checksum: string;
};

const migrationsDirectory = join(__dirname, '..', 'migrations');

async function loadMigrations(): Promise<Migration[]> {
  const names = (await readdir(migrationsDirectory))
    .filter((name) => /^\d{3}_.+\.sql$/.test(name))
    .sort();

  return Promise.all(
    names.map(async (name) => {
      const sql = await readFile(join(migrationsDirectory, name), 'utf8');

      return {
        name,
        sql,
        checksum: createHash('sha256').update(sql).digest('hex'),
      };
    })
  );
}

async function migrate() {
  const client = await getDatabasePool().connect();

  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '10s'");
    await client.query("SET LOCAL statement_timeout = '60s'");
    const lockResult = await client.query<{ acquired: boolean }>(
      "SELECT pg_try_advisory_xact_lock(hashtext('cafetch-schema-migrations')) AS acquired"
    );
    if (!lockResult.rows[0]?.acquired) {
      throw new Error('Schema migration lock is already held by another session.');
    }
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name TEXT PRIMARY KEY,
        checksum TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);

    const appliedResult = await client.query<AppliedMigration>(
      'SELECT name, checksum FROM schema_migrations'
    );
    const applied = new Map(appliedResult.rows.map((migration) => [migration.name, migration.checksum]));

    for (const migration of await loadMigrations()) {
      const previousChecksum = applied.get(migration.name);

      if (previousChecksum !== undefined) {
        if (previousChecksum !== migration.checksum) {
          throw new Error(`Migration ${migration.name} has changed after being applied.`);
        }

        continue;
      }

      await client.query(migration.sql);
      await client.query('INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)', [
        migration.name,
        migration.checksum,
      ]);
      console.log(`Applied ${migration.name}`);
    }

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Migration failed: ${message}`, { cause: error });
  } finally {
    client.release();
  }
}

void migrate()
  .catch(() => {
    console.error('Migration failed.');
    process.exitCode = 1;
  })
  .finally(closeDatabasePool);
