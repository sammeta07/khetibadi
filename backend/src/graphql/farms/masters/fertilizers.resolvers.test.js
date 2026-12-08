import assert from 'node:assert/strict';
import test from 'node:test';
import { pool } from '../../../config/db.js';
import { fertilizerResolvers } from './fertilizers.resolvers.js';

const farmId = 24;
const context = {
  user: { id: 8 },
  supervisorFarmIds: new Set([farmId]),
  ownedFarmIds: new Set(),
};

test('addFertilizerStock increments available stock and returns the live ledger', async () => {
  const originalQuery = pool.query;
  const calls = [];
  pool.query = async (sql, values) => {
    calls.push({ sql, values });
    if (/SELECT farm_id FROM fertilizers/.test(sql)) {
      return { rows: [{ farm_id: farmId }], rowCount: 1 };
    }
    if (/LEFT JOIN daily_fertilizer_entries/.test(sql)) {
      return {
        rows: [{
          id: 21,
          farm_id: farmId,
          name: 'Urea',
          default_unit: 'kg',
          is_active: true,
          totalQuantity: 35,
          usedQuantity: 10,
          remainingQuantity: 25,
        }],
        rowCount: 1,
      };
    }
    if (/UPDATE fertilizers/.test(sql)) {
      return { rows: [{ id: 21 }], rowCount: 1 };
    }
    return { rows: [], rowCount: 1 };
  };

  try {
    const fertilizer = await fertilizerResolvers.Mutation.addFertilizerStock(
      null,
      { id: '21', addedQuantity: 5 },
      context,
    );

    assert.deepEqual(fertilizer, {
      id: 21,
      farm_id: farmId,
      name: 'Urea',
      default_unit: 'kg',
      is_active: true,
      totalQuantity: 35,
      usedQuantity: 10,
      remainingQuantity: 25,
    });
    assert.deepEqual(calls.find(({ sql }) => /UPDATE fertilizers/.test(sql)).values, [farmId, 21, 5]);
  } finally {
    pool.query = originalQuery;
  }
});

test('createFertilizer rejects a negative initial stock before writing', async () => {
  const originalQuery = pool.query;
  let queryCalled = false;
  pool.query = async () => {
    queryCalled = true;
    return { rows: [], rowCount: 0 };
  };

  try {
    await assert.rejects(
      fertilizerResolvers.Mutation.createFertilizer(
        null,
        { farmId: String(farmId), name: 'Urea', totalQuantity: -1 },
        context,
      ),
      /Initial fertilizer stock must be a non-negative number/,
    );
    assert.equal(queryCalled, false);
  } finally {
    pool.query = originalQuery;
  }
});

test('createFertilizer persists the initial stock quantity', async () => {
  const originalQuery = pool.query;
  const calls = [];
  pool.query = async (sql, values) => {
    calls.push({ sql, values });
    if (/INSERT INTO fertilizers/.test(sql)) {
      return { rows: [{ id: 21 }], rowCount: 1 };
    }
    return {
      rows: [{
        id: 21,
        farm_id: farmId,
        name: 'urea',
        default_unit: 'kg',
        is_active: true,
        totalQuantity: 50,
        usedQuantity: 0,
        remainingQuantity: 50,
      }],
      rowCount: 1,
    };
  };

  try {
    const fertilizer = await fertilizerResolvers.Mutation.createFertilizer(
      null,
      { farmId: String(farmId), name: 'Urea', totalQuantity: 50 },
      context,
    );

    assert.deepEqual(calls[0].values, [farmId, 'urea', 'kg', 50]);
    assert.match(calls[0].sql, /total_quantity/);
    assert.equal(fertilizer.totalQuantity, 50);
  } finally {
    pool.query = originalQuery;
  }
});
