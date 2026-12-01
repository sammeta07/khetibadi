import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCurrentUser } from './user.resolvers.js';

test('loadCurrentUser loads farm roles in one query and preserves the account farm groups', async () => {
  const user = { id: 7, name: 'Asha', mobile: '123', email: 'asha@example.test' };
  const calls = [];
  const db = {
    async query(sql, values) {
      calls.push({ sql, values });
      return {
        rows: [
          { id: 10, owner_id: 7, farm_name: 'Owned', location: null, total_area: 2, role: 'OWNER' },
          { id: 11, owner_id: 2, farm_name: 'Managed', location: 'North', total_area: 3, role: 'SUPERVISOR' },
          { id: 12, owner_id: 3, farm_name: 'Worker', location: 'South', total_area: null, role: 'WORKER' },
          { id: 13, owner_id: 7, farm_name: 'Owner only', location: null, total_area: null, role: null },
        ],
      };
    },
  };

  const result = await loadCurrentUser(user, db);

  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].values, [user.id]);
  assert.deepEqual(result, {
    ...user,
    ownedFarms: [
      { id: 10, farm_name: 'Owned', location: null, total_area: 2 },
      { id: 13, farm_name: 'Owner only', location: null, total_area: null },
    ],
    managedFarms: [
      { id: 11, farm_name: 'Managed', location: 'North', total_area: 3 },
    ],
    workerFarms: [
      { id: 12, farm_name: 'Worker', location: 'South', total_area: null },
    ],
    farmMemberships: [
      {
        role: 'OWNER',
        farm: { id: 10, farm_name: 'Owned', location: null, total_area: 2 },
      },
      {
        role: 'SUPERVISOR',
        farm: { id: 11, farm_name: 'Managed', location: 'North', total_area: 3 },
      },
      {
        role: 'WORKER',
        farm: { id: 12, farm_name: 'Worker', location: 'South', total_area: null },
      },
    ],
  });
});
