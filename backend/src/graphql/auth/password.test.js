import assert from 'node:assert/strict';
import test from 'node:test';
import { hashPassword, verifyPassword } from './password.js';

test('stores a bcrypt hash and verifies only the matching password', async () => {
  const password = 'correct-horse-battery';
  const hash = await hashPassword(password);

  assert.notEqual(hash, password);
  assert.match(hash, /^\$2[aby]\$/);
  assert.equal(await verifyPassword(password, hash), true);
  assert.equal(await verifyPassword('wrong-password', hash), false);
});

test('rejects passwords outside bcrypt-safe length requirements', async () => {
  await assert.rejects(
    hashPassword('short'),
    (error) => error.extensions.code === 'BAD_USER_INPUT',
  );
  await assert.rejects(
    hashPassword('x'.repeat(73)),
    (error) => error.extensions.code === 'BAD_USER_INPUT',
  );
  assert.equal(await verifyPassword('x'.repeat(73), '$2b$12$invalid'), false);
});
