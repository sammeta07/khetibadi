import { readFile } from 'node:fs/promises';
import { pool } from './db.js';

const schemaSql = await readFile(
  new URL('../../schema.sql', import.meta.url),
  'utf8',
);

const startupSql = `
  ALTER TABLE IF EXISTS users ALTER COLUMN mobile DROP NOT NULL;
  ALTER TABLE IF EXISTS users ALTER COLUMN password_hash DROP NOT NULL;
  ALTER TABLE IF EXISTS fertilizers
    ADD COLUMN IF NOT EXISTS total_quantity NUMERIC(12, 2) NOT NULL DEFAULT 0;
  ALTER TABLE IF EXISTS fertilizers ALTER COLUMN total_quantity SET DEFAULT 0;
  UPDATE fertilizers SET total_quantity = 0 WHERE total_quantity IS NULL;
  ALTER TABLE IF EXISTS fertilizers ALTER COLUMN total_quantity SET NOT NULL;

  CREATE INDEX IF NOT EXISTS farm_members_user_active_idx
    ON farm_members (user_id, is_active, role);
  CREATE INDEX IF NOT EXISTS farms_owner_id_id_idx
    ON farms (owner_id, id);
  CREATE INDEX IF NOT EXISTS farm_invitations_farm_created_at_idx
    ON farm_invitations (farm_id, created_at DESC, id DESC);
  CREATE INDEX IF NOT EXISTS chunk_plantations_farm_chunk_idx
    ON chunk_plantations (farm_id, chunk_id);
  CREATE INDEX IF NOT EXISTS chunk_plantations_chunk_id_idx
    ON chunk_plantations (chunk_id);
  CREATE INDEX IF NOT EXISTS daily_fertilizer_entries_farm_date_idx
    ON daily_fertilizer_entries (farm_id, entry_date DESC);
  CREATE INDEX IF NOT EXISTS daily_fertilizer_entries_chunk_id_idx
    ON daily_fertilizer_entries (chunk_id);
  CREATE INDEX IF NOT EXISTS daily_fertilizer_entries_farm_chunk_date_idx
    ON daily_fertilizer_entries (farm_id, chunk_id, entry_date DESC);
`;

export async function initializeDatabase(db = pool) {
  await db.query(schemaSql);
  await db.query(startupSql);
}
