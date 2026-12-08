import assert from 'node:assert/strict';
import test from 'node:test';
import { pool } from '../../config/db.js';
import { dailyEntryResolvers } from './daily-entry.resolvers.js';

const farmId = 24;
const context = {
  user: { id: 8 },
  supervisorFarmIds: new Set([farmId]),
  ownedFarmIds: new Set(),
};

test('saveDailyFertilizerEntries persists validated per-chunk quantities', async () => {
  const originalConnect = pool.connect;
  const calls = [];
  pool.connect = async () => ({
    query: async (sql, values) => {
      calls.push({ sql, values });
      if (sql.includes('FROM plots')) {
        return { rows: [{ id: 12 }], rowCount: 1 };
      }
      if (sql.includes('FROM fertilizers')) {
        return { rows: [{ id: 21 }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    },
    release: () => {},
  });

  try {
    const saved = await dailyEntryResolvers.Mutation.saveDailyFertilizerEntries(
      null,
      {
        farmId: String(farmId),
        entryDate: '2026-12-07',
        chunkIds: ['12'],
        items: [{ fertilizerId: '21', unit: 'kg', quantity: 12.5 }],
      },
      context,
    );

    assert.equal(saved, true);
    const insert = calls.find(({ sql }) => sql.includes('INSERT INTO daily_fertilizer_entries'));
    assert.deepEqual(insert.values, [farmId, 8, '2026-12-07', [12], [21], ['kg'], [12.5]]);
    assert.match(insert.sql, /quantity, unit/);
    assert.match(insert.sql, /unnest\(\$5::int\[\], \$6::text\[\], \$7::numeric\[\]\)/);
  } finally {
    pool.connect = originalConnect;
  }
});

test('saveDailyFertilizerEntries rejects invalid quantities before opening a transaction', async () => {
  const originalConnect = pool.connect;
  let connectCalled = false;
  pool.connect = async () => {
    connectCalled = true;
    throw new Error('Unexpected database connection.');
  };

  try {
    await assert.rejects(
      dailyEntryResolvers.Mutation.saveDailyFertilizerEntries(
        null,
        {
          farmId: String(farmId),
          entryDate: '2026-12-07',
          chunkIds: ['12'],
          items: [{ fertilizerId: '21', unit: 'kg', quantity: 0 }],
        },
        context,
      ),
      /Fertilizer quantity must be greater than zero/,
    );
    assert.equal(connectCalled, false);
  } finally {
    pool.connect = originalConnect;
  }
});
