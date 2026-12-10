import assert from 'node:assert/strict';
import test from 'node:test';
import { pool } from '../../config/db.js';
import { chunkActionResolvers } from './chunk-action.resolvers.js';

const farmId = 24;
const context = {
  user: { id: 8 },
  supervisorFarmIds: new Set([farmId]),
  ownedFarmIds: new Set(),
};

test('saveChunkActionEntry accepts general fertilizer stock and records its movement', async () => {
  const originalConnect = pool.connect;
  const originalQuery = pool.query;
  const calls = [];
  pool.connect = async () => ({
    query: async (sql, values) => {
      calls.push({ sql, values });
      if (sql.includes('FROM plots plot')) return { rows: [{ id: 12 }], rowCount: 1 };
      if (sql.includes('FROM godown_items')) {
        return {
          rows: [{
            id: 21,
            name: 'Urea',
            category: 'OTHER',
            unit: 'bag',
            isReturnable: false,
          }],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM godown_stock_movements')) {
        return {
          rows: [{ available_quantity: 10, average_unit_cost: 3 }],
          rowCount: 1,
        };
      }
      if (sql.includes('INSERT INTO chunk_action_entries')) {
        return { rows: [{ id: 91 }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    },
    release: () => {},
  });
  pool.query = async () => ({
    rows: [{
      id: '91',
      farmId: String(farmId),
      chunkId: '12',
      actionCode: 'FERTILIZER',
      materialCost: 6,
    }],
    rowCount: 1,
  });

  try {
    const saved = await chunkActionResolvers.Mutation.saveChunkActionEntry(
      null,
      {
        input: {
          farmId: String(farmId),
          chunkId: '12',
          actionCode: 'FERTILIZER',
          entryDate: '2026-12-07',
          itemId: '21',
          quantity: 2,
        },
      },
      context,
    );

    assert.equal(saved.id, '91');
    assert.equal(saved.materialCost, 6);
    const movement = calls.find(({ sql }) => sql.includes('INSERT INTO godown_stock_movements'));
    assert.deepEqual(movement.values.slice(0, 7), [
      farmId, 21, 2, 3, 91, 12, '2026-12-07',
    ]);
    assert.match(movement.sql, /'CHUNK_ACTION'/);
  } finally {
    pool.connect = originalConnect;
    pool.query = originalQuery;
  }
});

test('saveChunkActionEntry creates a harvest batch for Harvesting entries', async () => {
  const originalConnect = pool.connect;
  const originalQuery = pool.query;
  const calls = [];
  pool.connect = async () => ({
    query: async (sql, values) => {
      calls.push({ sql, values });
      if (sql.includes('FROM plots plot')) return { rows: [{ id: 12 }], rowCount: 1 };
      if (sql.includes('INSERT INTO harvest_batches')) {
        return { rows: [{ id: 52 }], rowCount: 1 };
      }
      if (sql.includes('INSERT INTO chunk_action_entries')) {
        return { rows: [{ id: 91 }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    },
    release: () => {},
  });
  pool.query = async () => ({
    rows: [{
      id: '91',
      actionCode: 'HARVESTING',
      harvestBatchId: '52',
    }],
    rowCount: 1,
  });

  try {
    const saved = await chunkActionResolvers.Mutation.saveChunkActionEntry(
      null,
      {
        input: {
          farmId: String(farmId),
          chunkId: '12',
          actionCode: 'HARVESTING',
          entryDate: '2026-12-07',
          cropName: 'Mango',
          gradeName: 'A',
          totalBoxes: 4,
          weightKg: 80,
        },
      },
      context,
    );

    assert.equal(saved.harvestBatchId, '52');
    const batch = calls.find(({ sql }) => sql.includes('INSERT INTO harvest_batches'));
    assert.deepEqual(batch.values, [
      farmId, 12, null, 'Mango', 'A', '2026-12-07', 4, 80, null, 8,
    ]);
    const entry = calls.find(({ sql }) => sql.includes('INSERT INTO chunk_action_entries'));
    assert.match(entry.sql, /harvest_batch_id/);
    assert.equal(entry.values[15], 52);
  } finally {
    pool.connect = originalConnect;
    pool.query = originalQuery;
  }
});
