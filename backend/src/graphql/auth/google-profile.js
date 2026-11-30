import { normalizeText } from '../../utils/sanitize.js';
import { fail } from '../shared/errors.js';
import { normalizeEmail, requiredText } from '../shared/validation.js';

export function normalizeGoogleProfile(payload) {
  if (payload.email_verified !== true) {
    throw fail('Verify your Google account email before signing in.', 'UNAUTHENTICATED');
  }
  if (typeof payload.email !== 'string') {
    throw fail('Google did not provide an account email.', 'UNAUTHENTICATED');
  }

  const email = normalizeEmail(payload.email);
  if (!email) {
    throw fail('Google did not provide a valid account email.', 'UNAUTHENTICATED');
  }
  const name = requiredText(
    normalizeText(typeof payload.name === 'string' ? payload.name : email.split('@')[0]),
    'Google account name',
    100,
  );
  return { email, name };
}
