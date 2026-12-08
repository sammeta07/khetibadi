import test from 'node:test';
import assert from 'node:assert/strict';
import { initializeDatabase } from './startup.js';

test('initializeDatabase performs compatibility and idempotent performance-index setup', async () => {
  const statements = [];
  await initializeDatabase({
    async query(sql) {
      statements.push(sql);
    },
  });

  assert.equal(statements.length, 1);
  for (const index of [
    'farm_members_user_active_idx',
    'farms_owner_id_id_idx',
    'farm_invitations_farm_created_at_idx',
    'chunk_plantations_farm_chunk_idx',
    'chunk_plantations_chunk_id_idx',
    'daily_fertilizer_entries_farm_date_idx',
    'daily_fertilizer_entries_chunk_id_idx',
    'daily_fertilizer_entries_farm_chunk_date_idx',
  ]) {
    assert.match(statements[0], new RegExp(`CREATE INDEX IF NOT EXISTS ${index}`));
  }
  assert.match(statements[0], /ALTER TABLE users ALTER COLUMN mobile DROP NOT NULL/);
  assert.match(statements[0], /ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL/);
  assert.match(statements[0], /ALTER TABLE fertilizers\s+ADD COLUMN IF NOT EXISTS total_quantity NUMERIC\(12, 2\) NOT NULL DEFAULT 0/);
});
