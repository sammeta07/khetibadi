import test from 'node:test';
import assert from 'node:assert/strict';
import { initializeDatabase } from './startup.js';

test('initializeDatabase creates the base schema before compatibility and index setup', async () => {
  const statements = [];
  await initializeDatabase({
    async query(sql) {
      statements.push(sql);
    },
  });

  assert.equal(statements.length, 4);
  assert.match(statements[0], /CREATE TABLE IF NOT EXISTS users/);
  assert.match(statements[0], /CREATE TABLE IF NOT EXISTS farms/);
  assert.match(statements[0], /CREATE TABLE IF NOT EXISTS farm_members/);
  assert.ok(statements[0].indexOf('CREATE TABLE IF NOT EXISTS users') <
    statements[0].indexOf('CREATE TABLE IF NOT EXISTS farms'));
  assert.match(statements[1], /ALTER TABLE IF EXISTS users ALTER COLUMN mobile DROP NOT NULL/);
  assert.match(statements[1], /ALTER TABLE IF EXISTS users ALTER COLUMN password_hash DROP NOT NULL/);
  assert.match(statements[1], /ADD COLUMN IF NOT EXISTS is_disabled BOOLEAN NOT NULL DEFAULT FALSE/);
  assert.match(statements[1], /ADD COLUMN IF NOT EXISTS applied_daily_rate NUMERIC\(10, 2\)/);
  assert.match(statements[1], /ALTER TABLE IF EXISTS fertilizers\s+ADD COLUMN IF NOT EXISTS total_quantity NUMERIC\(12, 2\) NOT NULL DEFAULT 0/);
  assert.match(statements[2], /ADD COLUMN IF NOT EXISTS material_item_id INT/);
  assert.match(statements[2], /ADD COLUMN IF NOT EXISTS material_quantity NUMERIC\(12, 2\)/);
  assert.match(statements[2], /ADD COLUMN IF NOT EXISTS material_cost NUMERIC\(12, 2\)/);
  assert.match(statements[3], /ADD COLUMN IF NOT EXISTS invitee_mobile VARCHAR\(20\)/);
  assert.match(statements[3], /ADD COLUMN IF NOT EXISTS chunk_access_enabled BOOLEAN NOT NULL DEFAULT FALSE/);
  assert.match(statements[3], /CREATE TABLE IF NOT EXISTS farm_invitation_chunks/);
  assert.match(statements[3], /CREATE TABLE IF NOT EXISTS farm_member_chunks/);
  for (const table of [
    'harvest_batches',
    'dispatch_buyers',
    'export_dispatches',
    'export_dispatch_items',
    'godown_items',
    'godown_purchases',
    'godown_suppliers',
    'godown_purchase_items',
    'godown_stock_movements',
  ]) {
    assert.match(statements[1], new RegExp(`CREATE TABLE IF NOT EXISTS ${table}`));
  }
  assert.match(statements[1], /CREATE TABLE IF NOT EXISTS chunk_actions_master/);
  assert.match(statements[1], /CREATE TABLE IF NOT EXISTS chunk_actions/);
  assert.match(statements[1], /UPDATE chunk_actions_master\s+SET label = 'Others'\s+WHERE code = 'USAGE'/);
  assert.match(statements[1], /category TEXT NOT NULL CHECK \(\s*category IN \([\s\S]*?'USAGE'/);
  assert.match(statements[1], /CREATE TABLE IF NOT EXISTS chunk_action_entries/);
  assert.match(statements[1], /chunk_action_entries_harvest_details_check/);
  assert.match(statements[1], /harvest_batches_quantity_positive_check/);
  assert.match(statements[1], /ADD COLUMN IF NOT EXISTS output_name TEXT/);
  assert.match(statements[1], /chunk_plantations_output_lock_idx/);
  assert.match(statements[1], /'CHUNK_ACTION'/);
  assert.match(statements[1], /'SETUP'.*'PLANTATION'.*'IRRIGATION'.*'FERTILIZER'.*'SPRAY'/s);
  assert.match(statements[1], /ALTER TABLE chunk_plantations\s+ALTER COLUMN plant_category DROP NOT NULL/);
  assert.match(statements[1], /ADD COLUMN IF NOT EXISTS is_returnable BOOLEAN NOT NULL DEFAULT FALSE/);
  assert.match(statements[1], /ADD COLUMN IF NOT EXISTS issued_quantity NUMERIC\(12, 2\) NOT NULL DEFAULT 0/);
  assert.match(statements[1], /CREATE TABLE IF NOT EXISTS godown_item_returns/);
  assert.match(statements[1], /DROP COLUMN IF EXISTS variety/);
  assert.match(statements[1], /'truck'.*'trolley'.*'crate'.*'gram'.*'pair'/s);
  assert.ok(statements[1].indexOf('CREATE TABLE IF NOT EXISTS harvest_batches') <
    statements[1].indexOf('CREATE TABLE IF NOT EXISTS export_dispatches'));
  assert.ok(statements[1].indexOf('CREATE TABLE IF NOT EXISTS export_dispatches') <
    statements[1].indexOf('CREATE TABLE IF NOT EXISTS export_dispatch_items'));
  for (const index of [
    'farm_members_user_active_idx',
    'farms_owner_id_id_idx',
    'farm_invitations_farm_created_at_idx',
    'chunk_plantations_farm_chunk_idx',
    'chunk_plantations_chunk_id_idx',
    'daily_fertilizer_entries_farm_date_idx',
    'daily_fertilizer_entries_chunk_id_idx',
    'daily_fertilizer_entries_farm_chunk_date_idx',
    'harvest_batches_farm_date_idx',
    'export_dispatches_farm_date_idx',
    'export_dispatches_buyer_idx',
    'export_dispatch_items_dispatch_idx',
    'export_dispatch_items_batch_idx',
    'godown_items_farm_category_idx',
    'godown_purchases_farm_date_idx',
    'godown_suppliers_farm_updated_idx',
    'godown_purchase_items_purchase_idx',
    'godown_stock_movements_farm_item_date_idx',
  ]) {
    assert.match(statements[1], new RegExp(`CREATE INDEX IF NOT EXISTS ${index}`));
  }
});
