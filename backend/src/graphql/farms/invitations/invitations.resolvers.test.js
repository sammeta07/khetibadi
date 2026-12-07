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

test('myReceivedInvitations returns pending and response history with pending first', async () => {
  const originalQuery = pool.query;
  const invitations = [
    { id: 13, status: 'PENDING' },
    { id: 12, status: 'ACCEPTED' },
    { id: 11, status: 'REJECTED' },
  ];
  let query = '';
  let values;
  pool.query = async (sql, params) => {
    query = sql;
    values = params;
    return { rows: invitations };
  };

  try {
    const result = await invitationResolvers.Query.myReceivedInvitations(
      null,
      {},
      { user: { id: 9, email: '  user@example.com ' } },
    );

    assert.deepEqual(result, invitations);
    assert.deepEqual(values, ['  user@example.com ']);
    assert.match(query, /i\.status IN \('PENDING', 'ACCEPTED', 'REJECTED'\)/);
    assert.match(query, /CASE WHEN i\.status = 'PENDING' THEN 0 ELSE 1 END/);
    assert.match(query, /COALESCE\(i\.responded_at, i\.created_at\) DESC/);
  } finally {
    pool.query = originalQuery;
  }
});
