import assert from 'node:assert/strict';
import test from 'node:test';
import { pool } from '../../../config/db.js';
import { plotsResolvers } from './plots.resolvers.js';

const farmId = 24;
const chunkId = 31;

const ownerContext = {
  user: { id: 8 },
  ownedFarmIds: new Set([farmId]),
  supervisorFarmIds: new Set(),
};

const supervisorContext = {
  user: { id: 9 },
  ownedFarmIds: new Set(),
  supervisorFarmIds: new Set([farmId]),
};

test('toggleChunkStatus allows owners and supervisors and returns the updated state', async () => {
  const originalQuery = pool.query;
  const calls = [];
  pool.query = async (sql, values) => {
    calls.push({ sql, values });
    if (sql.startsWith('SELECT farm_id')) {
      return { rows: [{ farm_id: farmId }] };
    }
    return {
      rows: [{
        id: chunkId,
        farm_id: farmId,
        chunk_code: 'C1',
        is_active: true,
        isDisabled: values[1],
      }],
    };
  };

  try {
    for (const context of [ownerContext, supervisorContext]) {
      const chunk = await plotsResolvers.Mutation.toggleChunkStatus(
        null,
        { chunkId: String(chunkId), isDisabled: true },
        context,
      );
      assert.equal(chunk.isDisabled, true);
    }
    assert.equal(calls.length, 4);
    assert.deepEqual(calls[1].values, [chunkId, true]);
    assert.match(calls[1].sql, /SET is_disabled = \$2/);
    assert.match(calls[1].sql, /AS "isDisabled"/);
  } finally {
    pool.query = originalQuery;
  }
});

test('toggleChunkStatus rejects members without owner or supervisor access', async () => {
  const originalQuery = pool.query;
  let updateCalled = false;
  pool.query = async (sql) => {
    if (sql.startsWith('SELECT farm_id')) {
      return { rows: [{ farm_id: farmId }] };
    }
    updateCalled = true;
    return { rows: [] };
  };

  try {
    await assert.rejects(
      plotsResolvers.Mutation.toggleChunkStatus(
        null,
        { chunkId: String(chunkId), isDisabled: true },
        {
          user: { id: 10 },
          ownedFarmIds: new Set(),
          supervisorFarmIds: new Set(),
        },
      ),
      (error) => error.extensions.code === 'FORBIDDEN',
    );
    assert.equal(updateCalled, false);
  } finally {
    pool.query = originalQuery;
  }
});
