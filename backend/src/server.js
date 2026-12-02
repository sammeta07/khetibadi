import Fastify from 'fastify';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import mercurius from 'mercurius';
import { createGraphQLContext } from './authorization/context.js';
import { env, requireJwtConfig } from './config/env.js';
import { pool } from './config/db.js';
import { initializeDatabase } from './config/startup.js';
import { resolvers, typeDefs } from './graphql/index.js';

export const app = Fastify({ logger: true });

app.register(cors, {
  credentials: true,
  origin: true,
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Apollo-Require-Preflight'],
  preflight: true,
  optionsSuccessStatus: 204,
});
app.get('/health', async () => ({ status: 'ok' }));
app.register(rateLimit, { global: true, max: 120, timeWindow: '1 minute' });
app.register(mercurius, {
  schema: typeDefs,
  resolvers,
  context: createGraphQLContext,
  graphiql: env.nodeEnv !== 'production',
});

app.addHook('onClose', async () => {
  await pool.end();
});

export const startupPromise = (async () => {
  requireJwtConfig();
  try {
    await initializeDatabase(pool);
  } catch (error) {
    app.log.error({ err: error }, 'Failed to initialize database schema and indexes.');
    throw error;
  }
  await app.ready();
  return app;
})();

export async function createServer() {
  return startupPromise;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.env.VERCEL !== '1') {
    await startupPromise;
    await app.listen({ port: env.port, host: '0.0.0.0' });
  }
}
