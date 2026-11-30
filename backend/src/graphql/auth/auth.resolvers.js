import { GraphQLError } from 'graphql';
import { SignJWT } from 'jose';
import { OAuth2Client } from 'google-auth-library';
import { requireAuth } from '../../authorization/guards.js';
import { pool } from '../../config/db.js';
import { env } from '../../config/env.js';
import { loadCurrentUser } from '../users/user.resolvers.js';
import { fail } from '../shared/errors.js';
import { normalizeEmail, normalizeMobile, requiredText } from '../shared/validation.js';
import { normalizeLower } from '../../utils/sanitize.js';
import { hashPassword, verifyPassword } from './password.js';
import { normalizeGoogleProfile } from './google-profile.js';

const tokenIssuer = 'khetibadi-api';
const tokenAudience = 'khetibadi-client';
const googleOAuthClient = new OAuth2Client();

function normalizedEmail(value) {
  const email = normalizeEmail(value);
  if (!email) {
    throw fail('Email is required for account registration.');
  }
  return email;
}

async function issueAccessToken(userId) {
  if (!env.jwtSecret) {
    throw new GraphQLError('Authentication is not configured on this server.', {
      extensions: { code: 'INTERNAL_SERVER_ERROR' },
    });
  }
  return new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(tokenIssuer)
    .setAudience(tokenAudience)
    .setSubject(String(userId))
    .setIssuedAt()
    .setExpirationTime('8h')
    .sign(new TextEncoder().encode(env.jwtSecret));
}

async function authPayload(user) {
  const [token, currentUser] = await Promise.all([
    issueAccessToken(user.id),
    loadCurrentUser(user),
  ]);
  return { token, user: currentUser };
}

export const authResolvers = {
  Query: {
    me: async (_, __, context) => loadCurrentUser(requireAuth(context)),
  },
  Mutation: {
    registerAccount: async (_, { name, email, mobile, password }) => {
      const displayName = requiredText(normalizeLower(name), 'Name', 100);
      const accountEmail = normalizedEmail(normalizeLower(email));
      const accountMobile = normalizeMobile(mobile);
      const passwordHash = await hashPassword(password);

      let result;
      try {
        result = await pool.query(
          `INSERT INTO users (name, email, mobile, password_hash)
           VALUES ($1, $2, $3, $4)
           RETURNING id, name, email, mobile`,
          [displayName, accountEmail, accountMobile, passwordHash],
        );
      } catch (error) {
        if (error.code === '23505') {
          throw fail('An account already uses this email or mobile number.', 'CONFLICT');
        }
        throw error;
      }
      return authPayload(result.rows[0]);
    },

    login: async (_, { emailOrMobile, password }) => {
      const identifier = typeof emailOrMobile === 'string' ? normalizeLower(emailOrMobile) : '';
      if (!identifier || typeof password !== 'string') {
        throw fail('Email/mobile and password are required.');
      }
      const isEmail = identifier.includes('@');
      const normalizedIdentifier = isEmail
        ? normalizedEmail(identifier)
        : normalizeMobile(identifier);
      const result = await pool.query(
        `SELECT id, name, email, mobile, password_hash
         FROM users
         WHERE ${isEmail ? 'email' : 'mobile'} = $1 AND is_active = TRUE`,
        [normalizedIdentifier],
      );
      const user = result.rows[0];
      const passwordMatches = user?.password_hash
        ? await verifyPassword(password, user.password_hash)
        : false;
      if (!passwordMatches) {
        throw fail('Email/mobile or password is incorrect.', 'UNAUTHENTICATED');
      }
      return authPayload(user);
    },

    loginWithGoogle: async (_, { idToken }) => {
      if (!env.googleClientId) {
        throw new GraphQLError('Google sign-in is not configured on this server.', {
          extensions: { code: 'INTERNAL_SERVER_ERROR' },
        });
      }
      if (typeof idToken !== 'string' || !idToken.trim()) {
        throw fail('A Google sign-in token is required.');
      }

      let payload;
      try {
        const ticket = await googleOAuthClient.verifyIdToken({
          idToken: idToken.trim(),
          audience: env.googleClientId,
        });
        payload = ticket.getPayload();
      } catch (error) {
        console.warn(
          'Google ID token verification failed.',
          error instanceof Error ? error.message : 'Unknown verification error.',
        );
        throw fail('Google sign-in could not be verified. Please try again.', 'UNAUTHENTICATED');
      }
      if (!payload) {
        throw fail('Google sign-in did not provide a valid account.', 'UNAUTHENTICATED');
      }

      const profile = normalizeGoogleProfile(payload);
      let inserted;
      try {
        inserted = await pool.query(
          `INSERT INTO users (name, email, mobile, password_hash)
           VALUES ($1, $2, NULL, NULL)
           ON CONFLICT DO NOTHING
           RETURNING id, name, email, mobile, is_active`,
          [profile.name, profile.email],
        );
      } catch (error) {
        console.error('Failed to insert Google-authenticated user.', {
          code: error?.code,
          message: error instanceof Error ? error.message : String(error),
        });
        throw error;
      }
      let user = inserted.rows[0];
      if (!user) {
        const existing = await pool.query(
          `SELECT id, name, email, mobile, is_active
           FROM users
           WHERE LOWER(TRIM(email)) = $1`,
          [profile.email],
        );
        user = existing.rows[0];
      }
      if (!user) {
        throw new GraphQLError('Could not create or load your Google account.', {
          extensions: { code: 'INTERNAL_SERVER_ERROR' },
        });
      }
      if (!user.is_active) {
        throw fail('This account is inactive. Contact your farm administrator.', 'FORBIDDEN');
      }
      return authPayload(user);
    },
  },
};
