import { app, startupPromise } from '../src/server.js';

export default async function handler(req, res) {
  await startupPromise;
  app.server.emit('request', req, res);
}
