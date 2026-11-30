import bcrypt from 'bcryptjs';
import { createHash } from 'node:crypto';

function normalizePasswordForHash(password) {
  return createHash('sha256').update(password, 'utf8').digest('hex');
}

export function validatePassword(password) {
  if (typeof password !== 'string') {
    throw new TypeError('Password must be a string.');
  }
  return password;
}

export async function hashPassword(password) {
  return bcrypt.hash(normalizePasswordForHash(validatePassword(password)), 12);
}

export async function verifyPassword(password, passwordHash) {
  if (typeof password !== 'string' || typeof passwordHash !== 'string') {
    return false;
  }
  if (await bcrypt.compare(normalizePasswordForHash(password), passwordHash)) {
    return true;
  }
  // Support passwords already stored with the previous direct bcrypt format.
  return bcrypt.compare(password, passwordHash);
}
