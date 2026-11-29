import pg from 'pg';
import { readFileSync } from 'node:fs';
import { env } from './env.js';

const { Pool } = pg;
const connectionUrl = new URL(env.databaseUrl);
for (const parameter of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey']) {
  connectionUrl.searchParams.delete(parameter);
}

const ca = readFileSync(env.databaseCaCertPath, 'utf8');

export const pool = new Pool({
  connectionString: connectionUrl.toString(),
  ssl: { ca, rejectUnauthorized: true },
});
