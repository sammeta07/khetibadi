import test from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../../config/db.js';
import { authResolvers } from './auth.resolvers.js';
import { hashPassword, verifyPassword } from './password.js';

const authenticatedContext = { user: { id: 7 } };

test('updateProfile normalizes account details and returns the refreshed user', async () => {
  const originalQuery = pool.query;
  const calls = [];
  pool.query = async (sql, values) => {
    calls.push({ sql, values });
    if (sql.includes('UPDATE users')) {
      return {
        rows: [{ id: 7, name: 'Asha Rao', email: 'asha@example.test', mobile: '+919876543210' }],
      };
    }
    return { rows: [] };
  };

  try {
    const user = await authResolvers.Mutation.updateProfile(
      null,
      { name: '  Asha Rao  ', mobile: '9876543210' },
      authenticatedContext,
    );

    assert.deepEqual(calls[0].values, [7, 'Asha Rao', '+919876543210']);
    assert.equal(calls.length, 2);
    assert.deepEqual(user, {
      id: 7,
      name: 'Asha Rao',
      email: 'asha@example.test',
      mobile: '+919876543210',
      ownedFarms: [],
      managedFarms: [],
      workerFarms: [],
      farmMemberships: [],
    });
  } finally {
    pool.query = originalQuery;
  }
});

test('changePassword verifies the current password and stores a new hash', async () => {
  const originalQuery = pool.query;
  const calls = [];
  const oldHash = await hashPassword('old-password');
  pool.query = async (sql, values) => {
    calls.push({ sql, values });
    return sql.startsWith('SELECT')
      ? { rows: [{ password_hash: oldHash }] }
      : { rowCount: 1, rows: [] };
  };

  try {
    const changed = await authResolvers.Mutation.changePassword(
      null,
      { currentPassword: 'old-password', newPassword: 'new-password' },
      authenticatedContext,
    );

    assert.equal(changed, true);
    assert.equal(calls.length, 2);
    assert.equal(calls[1].values[0], 7);
    assert.equal(await verifyPassword('new-password', calls[1].values[1]), true);
    assert.equal(await verifyPassword('old-password', calls[1].values[1]), false);
  } finally {
    pool.query = originalQuery;
  }
});

test('changePassword rejects an incorrect current password without updating it', async () => {
  const originalQuery = pool.query;
  const oldHash = await hashPassword('old-password');
  let updateCalled = false;
  pool.query = async (sql) => {
    if (sql.startsWith('SELECT')) {
      return { rows: [{ password_hash: oldHash }] };
    }
    updateCalled = true;
    return { rowCount: 1, rows: [] };
  };

  try {
    await assert.rejects(
      authResolvers.Mutation.changePassword(
        null,
        { currentPassword: 'wrong-password', newPassword: 'new-password' },
        authenticatedContext,
      ),
      /Current password is incorrect/,
    );
    assert.equal(updateCalled, false);
  } finally {
    pool.query = originalQuery;
  }
});
