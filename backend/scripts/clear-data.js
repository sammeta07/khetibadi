import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const migrationLedger = 'schema_migrations';

const publicTablesSql = `
  SELECT n.nspname AS schema_name, c.relname AS table_name
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'p')
    AND NOT c.relispartition
    AND c.relname <> $1
  ORDER BY c.relname
`;

const cascadeTargetsSql = `
  WITH RECURSIVE cascade_targets(table_oid) AS (
    SELECT c.oid
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
      AND NOT c.relispartition
      AND c.relname <> $1
    UNION
    SELECT fk.conrelid
    FROM pg_catalog.pg_constraint fk
    JOIN cascade_targets target ON fk.confrelid = target.table_oid
    WHERE fk.contype = 'f'
  )
  SELECT n.nspname AS schema_name, c.relname AS table_name
  FROM cascade_targets target
  JOIN pg_catalog.pg_class c ON c.oid = target.table_oid
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname <> 'public'
     OR c.relname = $1
  ORDER BY n.nspname, c.relname
`;

function quoteIdentifier(identifier) {
  return `"${identifier.replaceAll('"', '""')}"`;
}

function qualifiedTableName({ schema_name: schemaName, table_name: tableName }) {
  return `${quoteIdentifier(schemaName)}.${quoteIdentifier(tableName)}`;
}

export async function clearPublicData(pool, output = console) {
  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query('BEGIN');
    transactionStarted = true;

    const tableResult = await client.query(publicTablesSql, [migrationLedger]);
    const tables = tableResult.rows;
    if (tables.length === 0) {
      throw new Error('No public tables were found to clear.');
    }

    const cascadeResult = await client.query(cascadeTargetsSql, [migrationLedger]);
    if (cascadeResult.rows.length > 0) {
      const protectedTables = cascadeResult.rows
        .map(qualifiedTableName)
        .join(', ');
      throw new Error(
        `Refusing to clear data because CASCADE would also truncate protected tables: ${protectedTables}`,
      );
    }

    const targets = tables.map(qualifiedTableName).join(', ');
    await client.query(`TRUNCATE TABLE ${targets} RESTART IDENTITY CASCADE`);
    await client.query('COMMIT');
    transactionStarted = false;

    output.log(`Cleared data from ${tables.length} public table(s):`);
    for (const table of tables) {
      output.log(`- ${qualifiedTableName(table)}`);
    }
    output.log(`Preserved public table: ${quoteIdentifier(migrationLedger)}`);
    return tables;
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        output.error('Could not roll back the database wipe transaction.', rollbackError);
      }
    }
    throw error;
  } finally {
    client.release();
  }
}

async function main(args = process.argv.slice(2)) {
  if (args.length !== 1 || args[0] !== '--confirm') {
    console.error('Refusing to clear database data without the exact --confirm flag.');
    console.error('Usage: npm run db:clear -- --confirm');
    process.exitCode = 1;
    return;
  }

  const { pool } = await import('../src/config/db.js');
  try {
    await clearPublicData(pool);
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error('Database data wipe failed.', error);
    process.exitCode = 1;
  });
}
