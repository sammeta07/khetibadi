import assert from 'node:assert/strict';
import test from 'node:test';
import {
  requireAuth,
  requireFarmAccess,
  requireFarmSupervisor,
  requireFarmSupervisorOrOwner,
  requireFarmMember,
  requireFarmOwner,
  getFarmChunkAccess,
  requireFarmChunkAccess,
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
    supervisorFarmIds: new Set([12]),
    workerFarmIds: new Set(),
    farmRoles: new Map([[11, new Set(['OWNER'])], [12, new Set(['SUPERVISOR'])]]),
  };

  assert.equal(requireFarmOwner(context, '11'), user);
  assert.throws(
    () => requireFarmOwner(context, '12'),
    (error) => error.extensions.code === 'FORBIDDEN',
  );
});

test('farm managers are distinct from supervisors while all active members retain read access', () => {
  const context = {
    user,
    ownedFarmIds: new Set([11]),
    supervisorFarmIds: new Set([12]),
    workerFarmIds: new Set([13]),
    farmRoles: new Map([
      [11, new Set(['OWNER'])],
      [12, new Set(['SUPERVISOR'])],
      [13, new Set(['WORKER'])],
    ]),
  };

  assert.equal(requireFarmSupervisorOrOwner(context, '11'), user);
  assert.equal(requireFarmSupervisorOrOwner(context, '12'), user);
  assert.equal(requireFarmSupervisor(context, '12'), user);
  assert.throws(
    () => requireFarmSupervisor(context, '11'),
    (error) => error.extensions.code === 'FORBIDDEN',
  );
  assert.throws(
    () => requireFarmSupervisorOrOwner(context, '13'),
    (error) => error.extensions.code === 'FORBIDDEN',
  );
  assert.throws(
    () => requireFarmSupervisor(context, '13'),
    (error) => error.extensions.code === 'FORBIDDEN',
  );
  assert.equal(requireFarmMember(context, '13'), user);
  assert.equal(requireFarmAccess(context, '12'), user);
  assert.throws(
    () => requireFarmMember(context, '14'),
    (error) => error.extensions.code === 'FORBIDDEN',
  );
});

test('supervisor chunk access is limited to assigned chunks while owners remain unrestricted', () => {
  const context = {
    user,
    ownedFarmIds: new Set([11]),
    supervisorFarmIds: new Set([12]),
    farmChunkAccess: new Map([
      [11, { enabled: false, chunkIds: new Set() }],
      [12, { enabled: true, chunkIds: new Set([21, 22]) }],
    ]),
  };

  assert.deepEqual([...getFarmChunkAccess(context, 12)], [21, 22]);
  assert.equal(getFarmChunkAccess(context, 11), null);
  assert.doesNotThrow(() => requireFarmChunkAccess(context, 12, [21, 22]));
  assert.throws(
    () => requireFarmChunkAccess(context, 12, [23]),
    (error) => error.extensions.code === 'FORBIDDEN',
  );
  assert.doesNotThrow(() => requireFarmChunkAccess(context, 11, [23]));
});
//tets for vercile