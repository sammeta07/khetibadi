import { app, startupPromise } from '../src/server.js';
import { env } from '../src/config/env.js';
import { isCorsOriginAllowed } from '../src/config/cors.js';

export default async function handler(req, res) {
  const origin = req.headers.origin;
  if (typeof origin === 'string' && isCorsOriginAllowed(origin, env.corsOrigins)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type,Authorization,Apollo-Require-Preflight',
  );
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Vary', 'Origin');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  await startupPromise;
  app.server.emit('request', req, res);
}
