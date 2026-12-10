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
        return { rows: values[1].map((id) => ({ id })), rowCount: values[1].length };
      }
      if (sql.includes('FROM fertilizers')) {
        return {
          rows: [{ id: 21, name: 'Urea', default_unit: 'kg', total_quantity: 100 }],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM daily_fertilizer_entries')) {
        return { rows: [], rowCount: 0 };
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
    assert.ok(calls.some(({ sql }) => /FOR UPDATE/.test(sql)));
    assert.ok(calls.some(({ sql }) => /SUM\(quantity\)/.test(sql)));
  } finally {
    pool.connect = originalConnect;
  }
});

test('saveDailyFertilizerEntries rejects entries that exceed recorded stock', async () => {
  const originalConnect = pool.connect;
  const statements = [];
  pool.connect = async () => ({
    query: async (sql, values) => {
      statements.push(sql);
      if (sql.includes('FROM plots')) {
        return { rows: values[1].map((id) => ({ id })), rowCount: values[1].length };
      }
      if (sql.includes('FROM fertilizers')) {
        return {
          rows: [{ id: 21, name: 'Urea', default_unit: 'kg', total_quantity: 10 }],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM daily_fertilizer_entries')) {
        return { rows: [], rowCount: 0 };
      }
      return { rows: [], rowCount: 1 };
    },
    release: () => {},
  });

  try {
    await assert.rejects(
      dailyEntryResolvers.Mutation.saveDailyFertilizerEntries(
        null,
        {
          farmId: String(farmId),
          entryDate: '2026-12-07',
          chunkIds: ['12', '13', '14'],
          items: [{ fertilizerId: '21', unit: 'kg', quantity: 5 }],
        },
        context,
      ),
      /Urea has 10 kg remaining, but this entry needs 15 kg/,
    );
    assert.ok(statements.includes('ROLLBACK'));
    assert.ok(statements.some((sql) => /FOR UPDATE/.test(sql)));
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

test('saveDailyFertilizerEntries rejects chunks outside the supervisor assignment', async () => {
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
          chunkIds: ['13'],
          items: [],
        },
        {
          ...context,
          farmChunkAccess: new Map([[farmId, { enabled: true, chunkIds: new Set([12]) }]]),
        },
      ),
      (error) => error.extensions.code === 'FORBIDDEN',
    );
    assert.equal(connectCalled, false);
  } finally {
    pool.connect = originalConnect;
  }
});

test('saveDailyFertilizerEntries atomically records Godown consumption at the average unit cost', async () => {
  const originalConnect = pool.connect;
  const calls = [];
  pool.connect = async () => ({
    query: async (sql, values) => {
      calls.push({ sql, values });
      if (sql.includes('FROM plots')) {
        return { rows: [{ id: 12 }], rowCount: 1 };
      }
      if (sql.includes('FROM godown_items')) {
        return {
          rows: [{ id: 31, name: 'Fruit Covers', unit: 'pcs', category: 'FIELD_SUPPLY' }],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM godown_stock_movements')) {
        return { rows: [{ item_id: 31, available_quantity: 20, average_unit_cost: 1.5 }] };
      }
      if (sql.includes('INSERT INTO daily_fertilizer_entries')) {
        return { rows: [{ id: 901 }], rowCount: 1 };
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
        items: [{ godownItemId: '31', unit: 'pcs', quantity: 5 }],
      },
      context,
    );

    assert.equal(saved, true);
    const movement = calls.find(({ sql }) => sql.includes('INSERT INTO godown_stock_movements'));
    assert.deepEqual(movement.values, [
      farmId, 31, 5, 1.5, 901, 12, '2026-12-07', 'Daily field entry',
    ]);
    assert.ok(calls.some(({ sql }) => sql === 'COMMIT'));
  } finally {
    pool.connect = originalConnect;
  }
});

test('saveDailyFertilizerEntries tracks issued quantity for returnable Godown items', async () => {
  const originalConnect = pool.connect;
  const calls = [];
  pool.connect = async () => ({
    query: async (sql, values) => {
      calls.push({ sql, values });
      if (sql.includes('FROM plots')) {
        return { rows: [{ id: 12 }], rowCount: 1 };
      }
      if (sql.includes('FROM godown_items')) {
        return {
          rows: [{
            id: 31,
            name: 'Reusable Crate',
            unit: 'pcs',
            category: 'PACKING',
            isReturnable: true,
          }],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM godown_stock_movements')) {
        return { rows: [{ item_id: 31, available_quantity: 20, average_unit_cost: 1.5 }] };
      }
      if (sql.includes('INSERT INTO daily_fertilizer_entries')) {
        return { rows: [{ id: 901 }], rowCount: 1 };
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
        items: [{ godownItemId: '31', unit: 'pcs', quantity: 5 }],
      },
      context,
    );

    assert.equal(saved, true);
    const issuedUpdate = calls.find(({ sql }) => sql.includes('SET issued_quantity = issued_quantity +'));
    assert.deepEqual(issuedUpdate.values, [farmId, 31, 5]);
  } finally {
    pool.connect = originalConnect;
  }
});

test('updateDailyFertilizerEntry keeps Godown movement chunk and date in sync', async () => {
  const originalConnect = pool.connect;
  const movementUpdates = [];
  pool.connect = async () => ({
    query: async (sql, values) => {
      if (sql.includes('FROM daily_fertilizer_entries')) {
        return { rows: [{ fertilizer_id: null, quantity: 3, chunk_id: 12 }], rowCount: 1 };
      }
      if (sql.includes('FROM plots')) return { rows: [{ id: 13 }], rowCount: 1 };
      if (sql.includes('FROM godown_stock_movements')) {
        return { rows: [{ id: 91, unit: 'pcs' }], rowCount: 1 };
      }
      if (sql.includes('UPDATE godown_stock_movements')) {
        movementUpdates.push({ sql, values });
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    },
    release: () => {},
  });

  try {
    const updated = await dailyEntryResolvers.Mutation.updateDailyFertilizerEntry(
      null,
      {
        farmId: String(farmId),
        entryId: '44',
        chunkId: '13',
        fertilizerId: null,
        entryDate: '2026-12-08',
        unit: null,
      },
      context,
    );

    assert.equal(updated, true);
    assert.equal(movementUpdates.length, 1);
    assert.deepEqual(movementUpdates[0].values, [farmId, 13, '2026-12-08', 91]);
  } finally {
    pool.connect = originalConnect;
  }
});

test('deleteDailyFertilizerEntry reverses Godown consumption within the transaction', async () => {
  const originalConnect = pool.connect;
  const statements = [];
  pool.connect = async () => ({
    query: async (sql, values) => {
      statements.push({ sql, values });
      if (sql.includes('FROM daily_fertilizer_entries')) {
        return { rows: [{ chunk_id: 12 }], rowCount: 1 };
      }
      if (sql.includes('FROM godown_stock_movements')) {
        return {
          rows: [{
            id: 91,
            item_id: 31,
            quantity: 3,
            unit_cost: 2.5,
            chunk_id: 12,
          }],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    },
    release: () => {},
  });

  try {
    const deleted = await dailyEntryResolvers.Mutation.deleteDailyFertilizerEntry(
      null,
      { farmId: String(farmId), entryId: '44' },
      context,
    );

    assert.equal(deleted, true);
    const reversal = statements.find(({ sql }) => sql.includes("VALUES ($1, $2, 'ADJUSTMENT'"));
    assert.deepEqual(reversal.values, [
      farmId, 31, 3, 2.5, 44, 12, 'Reversal: daily entry deleted',
    ]);
    assert.ok(statements.some(({ sql }) => sql === 'COMMIT'));
  } finally {
    pool.connect = originalConnect;
  }
});
