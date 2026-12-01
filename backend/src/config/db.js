import pg from 'pg';
import { existsSync, readFileSync } from 'node:fs';
import { env } from './env.js';

const { Pool } = pg;
const connectionUrl = new URL(env.databaseUrl);
for (const parameter of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey']) {
  connectionUrl.searchParams.delete(parameter);
}

const ca = env.databaseCaCert ??
  (env.databaseCaCertPath && existsSync(env.databaseCaCertPath)
    ? readFileSync(env.databaseCaCertPath, 'utf8')
    : null);

export const pool = new Pool({
  connectionString: connectionUrl.toString(),
  ssl: ca ? { ca, rejectUnauthorized: true } : { rejectUnauthorized: false },
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});
