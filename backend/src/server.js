import Fastify from 'fastify';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import mercurius from 'mercurius';
import { createGraphQLContext } from './authorization/context.js';
import { env, requireJwtConfig } from './config/env.js';
import { pool } from './config/db.js';
import { resolvers, typeDefs } from './graphql/index.js';

export async function createServer() {
  requireJwtConfig();
  const app = Fastify({ logger: true });
  try {
    await pool.query('ALTER TABLE users ALTER COLUMN mobile DROP NOT NULL');
  } catch (error) {
    app.log.error({ err: error }, 'Failed to make users.mobile nullable.');
    throw error;
  }
  try {
    await pool.query('ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL');
  } catch (error) {
    app.log.error({ err: error }, 'Failed to make users.password_hash nullable.');
    throw error;
  }

  const allowedOrigins = new Set([
    ...env.corsOrigins,
    'capacitor://localhost',
    'https://localhost',
    'http://localhost',
    'http://localhost:4200',
  ]);

  await app.register(cors, {
    // origin: (origin, callback) => {
    //   const isLanOrigin = /^http:\/\/192\.168\.\d{1,3}\.\d{1,3}(?::\d+)?$/.test(origin ?? '');
    //   callback(null, !origin || allowedOrigins.has(origin) || isLanOrigin);
    // },
    credentials: true,
    origin: true,
  });
  app.get('/health', async () => ({ status: 'ok' }));
  await app.register(rateLimit, { global: true, max: 120, timeWindow: '1 minute' });
  await app.register(mercurius, {
    schema: typeDefs,
    resolvers,
    context: createGraphQLContext,
    graphiql: env.nodeEnv !== 'production',
  });

  app.addHook('onClose', async () => {
    await pool.end();
  });
  return app;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const app = await createServer();
  await app.listen({ port: env.port, host: '0.0.0.0' });
}
