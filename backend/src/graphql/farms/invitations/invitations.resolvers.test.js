import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSchema } from 'graphql';
import { pool } from '../../../config/db.js';
import { typeDefs } from '../../index.js';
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
    assert.deepEqual(values, ['  user@example.com ', null]);
    assert.match(query, /i\.status IN \('PENDING', 'ACCEPTED', 'REJECTED'\)/);
    assert.match(query, /CASE WHEN i\.status = 'PENDING' THEN 0 ELSE 1 END/);
    assert.match(query, /COALESCE\(i\.responded_at, i\.created_at\) DESC/);
  } finally {
    pool.query = originalQuery;
  }
});

test('myReceivedInvitations can find phone-addressed invitations', async () => {
  const originalQuery = pool.query;
  const invitations = [{ id: 21, invitee_mobile: '+919425512044', status: 'PENDING' }];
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
      { user: { id: 9, email: null, mobile: '+919425512044' } },
    );

    assert.deepEqual(result, invitations);
    assert.deepEqual(values, [null, '+919425512044']);
    assert.match(query, /i\.invitee_mobile IS NOT NULL AND i\.invitee_mobile = \$2/);
  } finally {
    pool.query = originalQuery;
  }
});

test('invitation schema exposes contact and assigned chunk fields', () => {
  const schema = buildSchema(typeDefs);
  const invitationType = schema.getType('FarmInvitation');
  const mutation = schema.getMutationType()?.getFields().inviteFarmMember;

  assert.ok(invitationType);
  assert.ok(invitationType.getFields().invitee_mobile);
  assert.ok(invitationType.getFields().assigned_chunks);
  assert.ok(mutation?.args.some((argument) => argument.name === 'mobile'));
  assert.ok(mutation?.args.some((argument) => argument.name === 'chunkIds'));
});

test('accepting a scoped supervisor invitation transfers the chunk restrictions to membership', async () => {
  const originalConnect = pool.connect;
  const originalQuery = pool.query;
  const membershipInsert = [];
  const chunkInsert = [];
  const invitation = {
    id: 16,
    farm_id: 4,
    invitee_email: null,
    invitee_mobile: '+919425512044',
    role: 'SUPERVISOR',
    status: 'PENDING',
    token: 'hashed-token',
    chunk_access_enabled: true,
    owner_id: 2,
  };
  pool.connect = async () => ({
    async query(sql, values) {
      if (sql.includes('SELECT i.id, i.farm_id, i.invitee_email')) {
        return { rows: [invitation], rowCount: 1 };
      }
      if (sql.includes('INSERT INTO farm_members')) {
        membershipInsert.push({ sql, values });
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('INSERT INTO farm_member_chunks')) {
        chunkInsert.push({ sql, values });
        return { rows: [], rowCount: 2 };
      }
      return { rows: [], rowCount: 1 };
    },
    release() {},
  });
  pool.query = async () => ({ rows: [{ ...invitation, status: 'ACCEPTED' }] });

  try {
    const accepted = await invitationResolvers.Mutation.respondToFarmInvitation(
      null,
      { invitationId: String(invitation.id), accept: true },
      { user: { id: 9, email: null, mobile: invitation.invitee_mobile } },
    );

    assert.equal(accepted.status, 'ACCEPTED');
    assert.equal(membershipInsert[0].values[4], true);
    assert.match(chunkInsert[0].sql, /FROM farm_invitation_chunks/);
    assert.deepEqual(chunkInsert[0].values, [invitation.farm_id, 9, invitation.id]);
  } finally {
    pool.connect = originalConnect;
    pool.query = originalQuery;
  }
});
