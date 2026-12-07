import { GraphQLError } from 'graphql';
import { SignJWT } from 'jose';
import { requireAuth } from '../../authorization/guards.js';
import { pool } from '../../config/db.js';
import { env } from '../../config/env.js';
import { loadCurrentUser } from '../users/user.resolvers.js';
import { fail } from '../shared/errors.js';
import { normalizeEmail, normalizeMobile, requiredText } from '../shared/validation.js';
import { normalizeLower, normalizeText } from '../../utils/sanitize.js';
import { hashPassword, verifyPassword } from './password.js';

const tokenIssuer = 'khetibadi-api';
const tokenAudience = 'khetibadi-client';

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

    updateProfile: async (_, { name, mobile }, context) => {
      const user = requireAuth(context);
      const displayName = requiredText(normalizeText(name), 'Name', 100);
      const accountMobile = normalizeMobile(mobile);

      let result;
      try {
        result = await pool.query(
          `UPDATE users
           SET name = $2, mobile = $3
           WHERE id = $1 AND is_active = TRUE
           RETURNING id, name, email, mobile`,
          [user.id, displayName, accountMobile],
        );
      } catch (error) {
        if (error.code === '23505') {
          throw fail('An account already uses this mobile number.', 'CONFLICT');
        }
        throw error;
      }
      if (!result.rows[0]) {
        throw fail('Account was not found.', 'NOT_FOUND');
      }
      return loadCurrentUser(result.rows[0]);
    },

    changePassword: async (_, { currentPassword, newPassword }, context) => {
      const user = requireAuth(context);
      if (typeof currentPassword !== 'string' || !currentPassword) {
        throw fail('Current password is required.');
      }
      if (typeof newPassword !== 'string' || !newPassword) {
        throw fail('New password is required.');
      }

      const result = await pool.query(
        'SELECT password_hash FROM users WHERE id = $1 AND is_active = TRUE',
        [user.id],
      );
      const passwordHash = result.rows[0]?.password_hash;
      if (!passwordHash || !(await verifyPassword(currentPassword, passwordHash))) {
        throw fail('Current password is incorrect.');
      }

      const newPasswordHash = await hashPassword(newPassword);
      const updated = await pool.query(
        'UPDATE users SET password_hash = $2 WHERE id = $1 AND is_active = TRUE',
        [user.id, newPasswordHash],
      );
      if (updated.rowCount === 0) {
        throw fail('Account was not found.', 'NOT_FOUND');
      }
      return true;
    },
  },
};
