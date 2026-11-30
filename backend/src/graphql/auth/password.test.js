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

test('accepts short, empty, and very long passwords', async () => {
  for (const password of ['', 'a', 'x'.repeat(73), 'पासवर्ड 🔐']) {
    const hash = await hashPassword(password);
    assert.equal(await verifyPassword(password, hash), true);
  }
});
