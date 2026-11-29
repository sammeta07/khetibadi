import assert from 'node:assert/strict';
import test from 'node:test';
import { createInvitationToken, invitationTokenMatches } from './invitation-token.js';

test('invitation tokens are random, hashed for storage, and verifiable', () => {
  const first = createInvitationToken();
  const second = createInvitationToken();

  assert.notEqual(first.token, second.token);
  assert.notEqual(first.token, first.tokenHash);
  assert.equal(first.tokenHash.length, 64);
  assert.equal(invitationTokenMatches(first.token, first.tokenHash), true);
  assert.equal(invitationTokenMatches(second.token, first.tokenHash), false);
  assert.equal(invitationTokenMatches('malformed', first.tokenHash), false);
});
