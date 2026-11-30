import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeGoogleProfile } from './google-profile.js';

test('normalizes the verified Google email and display name', () => {
  assert.deepEqual(
    normalizeGoogleProfile({
      email_verified: true,
      email: '  Vipin.Example@GMAIL.COM ',
      name: '  Vipin   Example  ',
    }),
    { email: 'vipin.example@gmail.com', name: 'Vipin Example' },
  );
});

test('rejects Google profiles without a verified email', () => {
  assert.throws(
    () => normalizeGoogleProfile({ email_verified: false, email: 'vipin@example.com' }),
    /Verify your Google account email/,
  );
});
