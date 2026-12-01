import { GraphQLError } from 'graphql';
import { jwtVerify } from 'jose';
import { pool } from '../config/db.js';
import { env } from '../config/env.js';

const issuer = 'khetibadi-api';
const audience = 'khetibadi-client';
const jwtKey = env.jwtSecret ? new TextEncoder().encode(env.jwtSecret) : null;

const unauthenticated = () =>
  new GraphQLError('A valid sign-in token is required.', {
    extensions: { code: 'UNAUTHENTICATED' },
  });

async function loadAuthenticatedUser(subject) {
  const userId = Number(subject);
  if (!Number.isSafeInteger(userId) || userId < 1) {
    return null;
  }
  const result = await pool.query(
    `SELECT id, name, mobile, email
     FROM users
     WHERE id = $1 AND is_active = TRUE`,
    [userId],
  );
  return result.rows[0] ?? null;
}

async function loadFarmRoles(userId) {
  const result = await pool.query(
    `SELECT id AS farm_id, 'OWNER'::text AS role
       FROM farms WHERE owner_id = $1
     UNION
     SELECT farm_id, role
       FROM farm_members
       WHERE user_id = $1 AND is_active = TRUE`,
    [userId],
  );
  const farmRoles = new Map();
  for (const row of result.rows) {
    const farmId = Number(row.farm_id);
    if (!farmRoles.has(farmId)) {
      farmRoles.set(farmId, new Set());
    }
    farmRoles.get(farmId).add(row.role);
  }
  return {
    farmRoles,
    ownedFarmIds: new Set(
      [...farmRoles].filter(([, roles]) => roles.has('OWNER')).map(([id]) => id),
    ),
    supervisorFarmIds: new Set(
      [...farmRoles].filter(([, roles]) => roles.has('SUPERVISOR')).map(([id]) => id),
    ),
    workerFarmIds: new Set(
      [...farmRoles].filter(([, roles]) => roles.has('WORKER')).map(([id]) => id),
    ),
  };
}

export function createGraphQLContextFactory({
  key = jwtKey,
  tokenIssuer = issuer,
  tokenAudience = audience,
  findUser = loadAuthenticatedUser,
  getFarmRoles = loadFarmRoles,
} = {}) {
  return async function createGraphQLContext(request) {
    const authorization = request.headers.authorization;
    const anonymousContext = {
      user: null,
      identity: null,
      farmRoles: new Map(),
      ownedFarmIds: new Set(),
      supervisorFarmIds: new Set(),
      workerFarmIds: new Set(),
    };
    if (authorization === undefined) {
      return anonymousContext;
    }
    if (typeof authorization !== 'string' || !/^Bearer\s+\S+$/i.test(authorization)) {
      throw unauthenticated();
    }
    if (!key) {
      throw new GraphQLError('Authentication is not configured on this server.', {
        extensions: { code: 'INTERNAL_SERVER_ERROR' },
      });
    }

    let claims;
    try {
      ({ payload: claims } = await jwtVerify(
        authorization.replace(/^Bearer\s+/i, ''),
        key,
        {
          issuer: tokenIssuer,
          audience: tokenAudience,
          algorithms: ['HS256'],
        },
      ));
    } catch {
      throw unauthenticated();
    }
    if (
      typeof claims.sub !== 'string' ||
      !/^[1-9]\d*$/.test(claims.sub) ||
      typeof claims.exp !== 'number'
    ) {
      throw unauthenticated();
    }

    const user = await findUser(claims.sub);
    if (!user) {
      throw unauthenticated();
    }
    const farmRoles = await getFarmRoles(user.id);
    return {
      user,
      identity: {
        subject: String(user.id),
        email: user.email,
        mobile: user.mobile,
      },
      ...farmRoles,
    };
  };
}

export const createGraphQLContext = createGraphQLContextFactory();
