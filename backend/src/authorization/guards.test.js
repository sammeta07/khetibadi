import assert from 'node:assert/strict';
import test from 'node:test';
import {
  requireAuth,
  requireFarmAccess,
  requireFarmLeader,
  requireFarmLeaderOrOwner,
  requireFarmMember,
  requireFarmOwner,
} from './guards.js';

const user = { id: 8, mobile: '+919876543210' };

test('requires authentication for protected operations', () => {
  assert.throws(
    () => requireAuth({ user: null }),
    (error) => error.extensions.code === 'UNAUTHENTICATED',
  );
});

test('only owners can change farm ownership settings', () => {
  const context = {
    user,
    ownedFarmIds: new Set([11]),
    leaderFarmIds: new Set([12]),
    workerFarmIds: new Set(),
    farmRoles: new Map([[11, new Set(['OWNER'])], [12, new Set(['LEADER'])]]),
  };

  assert.equal(requireFarmOwner(context, '11'), user);
  assert.throws(
    () => requireFarmOwner(context, '12'),
    (error) => error.extensions.code === 'FORBIDDEN',
  );
});

test('farm managers are distinct from leaders while all active members retain read access', () => {
  const context = {
    user,
    ownedFarmIds: new Set([11]),
    leaderFarmIds: new Set([12]),
    workerFarmIds: new Set([13]),
    farmRoles: new Map([
      [11, new Set(['OWNER'])],
      [12, new Set(['LEADER'])],
      [13, new Set(['WORKER'])],
    ]),
  };

  assert.equal(requireFarmLeaderOrOwner(context, '11'), user);
  assert.equal(requireFarmLeaderOrOwner(context, '12'), user);
  assert.equal(requireFarmLeader(context, '12'), user);
  assert.throws(
    () => requireFarmLeader(context, '11'),
    (error) => error.extensions.code === 'FORBIDDEN',
  );
  assert.throws(
    () => requireFarmLeaderOrOwner(context, '13'),
    (error) => error.extensions.code === 'FORBIDDEN',
  );
  assert.throws(
    () => requireFarmLeader(context, '13'),
    (error) => error.extensions.code === 'FORBIDDEN',
  );
  assert.equal(requireFarmMember(context, '13'), user);
  assert.equal(requireFarmAccess(context, '12'), user);
  assert.throws(
    () => requireFarmMember(context, '14'),
    (error) => error.extensions.code === 'FORBIDDEN',
  );
});
