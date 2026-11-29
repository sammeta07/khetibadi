import bcrypt from 'bcryptjs';
import { fail } from '../shared/errors.js';

export function validatePassword(password) {
  if (
    typeof password !== 'string' ||
    password.length < 10 ||
    Buffer.byteLength(password, 'utf8') > 72
  ) {
    throw fail('Password must be at least 10 characters and no more than 72 bytes.');
  }
  return password;
}

export async function hashPassword(password) {
  return bcrypt.hash(validatePassword(password), 12);
}

export async function verifyPassword(password, passwordHash) {
  if (
    typeof password !== 'string' ||
    Buffer.byteLength(password, 'utf8') > 72 ||
    typeof passwordHash !== 'string'
  ) {
    return false;
  }
  return bcrypt.compare(password, passwordHash);
}
