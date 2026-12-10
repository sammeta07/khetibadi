import { readFile, readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from '../config/db.js';

const migrationDirectory = dirname(fileURLToPath(import.meta.url));
const advisoryLockId = 72104619;

async function hasCurrentSchema(client) {
  const result = await client.query(`
    SELECT
      to_regclass('farm_workers') IS NOT NULL
      AND to_regclass('worker_attendance') IS NOT NULL
      AND to_regclass('daily_fertilizer_entries') IS NOT NULL
      AND to_regclass('chunk_plantations') IS NOT NULL
      AND to_regclass('godown_items') IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'farm_workers'
          AND column_name = 'id'
          AND udt_name = 'uuid'
      )
      AND EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'farm_workers'
          AND column_name = 'name'
      )
      AND NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'farm_workers'
          AND column_name = 'worker_id'
      ) AS is_current_schema
  `);
  return result.rows[0]?.is_current_schema === true;
}

export async function runMigrations() {
  const files = (await readdir(migrationDirectory))
    .filter((file) => /^\d+_[\w-]+\.sql$/.test(file))
    .sort();
  const client = await pool.connect();
  let lockAcquired = false;

  try {
    await client.query('SELECT pg_advisory_lock($1)', [advisoryLockId]);
    lockAcquired = true;
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    const currentSchema = await hasCurrentSchema(client);

    for (const file of files) {
      const applied = await client.query(
        'SELECT 1 FROM schema_migrations WHERE version = $1',
        [file],
      );
      if (applied.rowCount) {
        console.info(`Migration already applied: ${file}`);
        continue;
      }

      const version = Number(file.slice(0, file.indexOf('_')));
      if (currentSchema && version < 19) {
        console.info(`Skipping legacy migration for current schema: ${file}`);
        continue;
      }

      const sql = await readFile(join(migrationDirectory, file), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
        await client.query('COMMIT');
        console.info(`Applied migration: ${file}`);
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }
  } finally {
    if (lockAcquired) {
      await client.query('SELECT pg_advisory_unlock($1)', [advisoryLockId]);
    }
    client.release();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runMigrations()
    .catch((error) => {
      console.error('Database migrations failed.', error);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
