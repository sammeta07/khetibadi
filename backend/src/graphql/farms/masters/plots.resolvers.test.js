import assert from 'node:assert/strict';
import test from 'node:test';
import { pool } from '../../../config/db.js';
import { plotsResolvers } from './plots.resolvers.js';

const farmId = 24;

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

test('setupFarmMasters inserts new chunks enabled by default', async () => {
  const originalConnect = pool.connect;
  const calls = [];
  pool.connect = async () => ({
    query: async (sql, values) => {
      calls.push({ sql, values });
      if (sql.startsWith('SELECT code')) {
        return { rows: [{ code: 'PLANTATION' }] };
      }
      if (sql.startsWith('INSERT INTO plots')) {
        return { rows: [{ id: 44, chunk_code: 'c9' }] };
      }
      return { rows: [] };
    },
    release() {},
  });

  try {
    await plotsResolvers.Mutation.setupFarmMasters(
      null,
      {
        farmId: String(farmId),
        chunkCodes: ['C9'],
        fertilizers: [],
        actionCodes: ['PLANTATION'],
      },
      supervisorContext,
    );
    const insert = calls.find(({ sql }) => sql.startsWith('INSERT INTO plots'));
    assert.match(insert.sql, /created_by\)/);
    assert.doesNotMatch(insert.sql, /is_disabled|is_active/);
    assert.match(insert.sql, /SELECT \$1, input\.chunk_code, \$3/);
    assert.deepEqual(insert.values, [farmId, ['c9'], supervisorContext.user.id]);
    const assignedActions = calls.find(({ sql }) => sql.startsWith('INSERT INTO chunk_actions'));
    assert.deepEqual(assignedActions.values, [[44], ['PLANTATION']]);
  } finally {
    pool.connect = originalConnect;
  }
});

test('setupFarmMasters rejects a chunk code that already exists', async () => {
  const originalConnect = pool.connect;
  let insertCalled = false;
  pool.connect = async () => ({
    query: async (sql) => {
      if (sql.startsWith('SELECT code')) {
        return { rows: [{ code: 'PLANTATION' }] };
      }
      if (sql.startsWith('SELECT chunk_code')) {
        return { rows: [{ chunk_code: 'c9' }] };
      }
      if (sql.startsWith('INSERT INTO plots')) {
        insertCalled = true;
      }
      return { rows: [] };
    },
    release() {},
  });

  try {
    await assert.rejects(
      plotsResolvers.Mutation.setupFarmMasters(
        null,
        { farmId: String(farmId), chunkCodes: ['C9'], fertilizers: [] },
        supervisorContext,
      ),
      /Chunk C9 already added\./,
    );
    assert.equal(insertCalled, false);
  } finally {
    pool.connect = originalConnect;
  }
});

test('syncFarmChunkActions removes only unselected actions without history', async () => {
  const originalConnect = pool.connect;
  const calls = [];
  pool.connect = async () => ({
    query: async (sql, values) => {
      calls.push({ sql, values });
      if (sql.startsWith('SELECT code')) {
        return { rows: [{ code: 'PLANTATION' }, { code: 'IRRIGATION' }] };
      }
      if (sql.startsWith('SELECT id, code')) {
        return { rows: [{ id: 1, code: 'PLANTATION' }, { id: 2, code: 'IRRIGATION' }] };
      }
      if (sql.startsWith('SELECT id FROM plots')) {
        return {
          rows: [
            { id: 31 },
            { id: 32 },
          ],
        };
      }
      if (sql.startsWith('SELECT DISTINCT action.id')) {
        return {
          rows: [{
            id: 1,
            code: 'PLANTATION',
            label: 'Plantation',
            sortOrder: 1,
            isActive: true,
          }],
        };
      }
      return { rows: [], rowCount: 1 };
    },
    release() {},
  });

  try {
    const actions = await plotsResolvers.Mutation.syncFarmChunkActions(
      null,
      { farmId: String(farmId), actionCodes: ['PLANTATION'] },
      ownerContext,
    );
    assert.deepEqual(actions.map((action) => action.code), ['PLANTATION']);
    const deletion = calls.find(({ sql }) => sql.startsWith('DELETE FROM chunk_actions assigned'));
    assert.deepEqual(deletion.values, [farmId, ['IRRIGATION']]);
    assert.match(deletion.sql, /NOT EXISTS/);
    assert.match(deletion.sql, /entry\.action_code = action\.code/);
    assert.match(deletion.sql, /chunk_plantations/);
    const assignment = calls.find(({ sql }) => sql.startsWith('INSERT INTO chunk_actions'));
    assert.deepEqual(assignment.values, [[31, 32], ['PLANTATION']]);
  } finally {
    pool.connect = originalConnect;
  }
});

test('syncFarmChunkActions rejects removing an action with recorded history', async () => {
  const originalConnect = pool.connect;
  const calls = [];
  pool.connect = async () => ({
    query: async (sql, values) => {
      calls.push({ sql, values });
      if (sql.startsWith('SELECT code')) {
        return { rows: [{ code: 'PLANTATION' }, { code: 'IRRIGATION' }] };
      }
      if (sql.startsWith('SELECT id FROM plots')) {
        return { rows: [{ id: 31 }] };
      }
      if (sql.startsWith('SELECT id, code')) {
        return {
          rows: [
            { id: 1, code: 'PLANTATION', recordedEntryCount: 1 },
            { id: 2, code: 'IRRIGATION', recordedEntryCount: 0 },
          ],
        };
      }
      return { rows: [], rowCount: 1 };
    },
    release() {},
  });

  try {
    await assert.rejects(
      plotsResolvers.Mutation.syncFarmChunkActions(
        null,
        { farmId: String(farmId), actionCodes: ['IRRIGATION'] },
        ownerContext,
      ),
      (error) =>
        error.extensions.code === 'BAD_USER_INPUT' &&
        error.message === 'Cannot remove actions with recorded entries: PLANTATION.',
    );
    assert.equal(
      calls.some(({ sql }) => sql.startsWith('DELETE FROM chunk_actions assigned')),
      false,
    );
    assert.equal(calls.some(({ sql }) => sql === 'ROLLBACK'), true);
  } finally {
    pool.connect = originalConnect;
  }
});
