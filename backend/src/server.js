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

  await app.register(cors, {
    origin: env.corsOrigins,
    credentials: true,
  });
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
