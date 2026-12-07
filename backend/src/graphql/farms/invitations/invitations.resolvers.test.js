import test from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../../../config/db.js';
import { invitationResolvers } from './invitations.resolvers.js';

test('mySentInvitations returns all invitation statuses owned by the authenticated user', async () => {
  const originalQuery = pool.query;
  const invitation = { id: 13, farm_id: 4, invitee_name: 'Ravi', status: 'PENDING' };
  let query = '';
  let values;
  pool.query = async (sql, params) => {
    query = sql;
    values = params;
    return { rows: [invitation] };
  };

  try {
    const invitations = await invitationResolvers.Query.mySentInvitations(
      null,
      {},
      { user: { id: 9 } },
    );

    assert.deepEqual(invitations, [invitation]);
    assert.deepEqual(values, [9]);
    assert.match(query, /WHERE f\.owner_id = \$1 AND i\.invited_by = \$1/);
    assert.match(query, /LEFT JOIN users invitee/);
  } finally {
    pool.query = originalQuery;
  }
});
