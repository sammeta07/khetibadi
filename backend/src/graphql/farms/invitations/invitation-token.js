import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export function createInvitationToken() {
  const token = randomBytes(32).toString('hex');
  const tokenHash = createHash('sha256').update(token, 'utf8').digest('hex');
  return { token, tokenHash };
}

export function invitationTokenMatches(candidate, storedHash) {
  if (
    typeof candidate !== 'string' ||
    !/^[a-f\d]{64}$/i.test(candidate) ||
    typeof storedHash !== 'string' ||
    !/^[a-f\d]{64}$/i.test(storedHash)
  ) {
    return false;
  }
  const candidateHash = createHash('sha256').update(candidate, 'utf8').digest();
  const expectedHash = Buffer.from(storedHash, 'hex');
  return timingSafeEqual(candidateHash, expectedHash);
}
