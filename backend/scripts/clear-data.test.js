import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { clearPublicData } from './clear-data.js';

test('requires --confirm before loading the database configuration', () => {
  const scriptPath = fileURLToPath(new URL('./clear-data.js', import.meta.url));
  const env = { ...process.env };
  delete env.DATABASE_URL;
  const result = spawnSync(process.execPath, [scriptPath], { env, encoding: 'utf8' });

  assert.equal(result.status, 1);
  assert.match(result.stderr, /Usage: npm run db:clear -- --confirm/);
  assert.doesNotMatch(result.stderr, /DATABASE_URL must be set/);
});

function createFakePool({ tables, cascadeTables = [] }) {
  const queries = [];
  const client = {
    async query(sql, values) {
      queries.push({ sql, values });
      if (sql.includes('WITH RECURSIVE cascade_targets')) {
        return { rows: cascadeTables };
      }
      if (sql.includes('pg_catalog.pg_class')) {
        return { rows: tables };
      }
      return { rows: [] };
    },
    release() {
      queries.push({ sql: 'RELEASE' });
    },
  };
  return {
    queries,
    pool: {
      async connect() {
        return client;
      },
    },
  };
}

test('clears public tables transactionally and preserves the migration ledger', async () => {
  const { pool, queries } = createFakePool({
    tables: [
      { schema_name: 'public', table_name: 'users' },
      { schema_name: 'public', table_name: 'farms' },
    ],
  });
  const output = { log: () => undefined, error: () => undefined };

  const clearedTables = await clearPublicData(pool, output);

  assert.deepEqual(clearedTables.map((table) => table.table_name), ['users', 'farms']);
  assert.equal(queries[0].sql, 'BEGIN');
  assert.match(queries[3].sql, /^TRUNCATE TABLE "public"\."users", "public"\."farms" RESTART IDENTITY CASCADE$/);
  assert.equal(queries[4].sql, 'COMMIT');
  assert.equal(queries.at(-1).sql, 'RELEASE');
  assert.equal(queries[1].values[0], 'schema_migrations');
});

test('rolls back rather than truncating tables outside the public schema', async () => {
  const { pool, queries } = createFakePool({
    tables: [{ schema_name: 'public', table_name: 'users' }],
    cascadeTables: [{ schema_name: 'private', table_name: 'audit_log' }],
  });
  const output = { log: () => undefined, error: () => undefined };

  await assert.rejects(
    clearPublicData(pool, output),
    /CASCADE would also truncate protected tables: "private"\."audit_log"/,
  );
  assert.equal(queries.some(({ sql }) => sql.startsWith('TRUNCATE TABLE')), false);
  assert.equal(queries.at(-1).sql, 'RELEASE');
  assert.equal(queries.at(-2).sql, 'ROLLBACK');
});
