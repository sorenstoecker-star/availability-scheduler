// Starts the real server on a throwaway in-memory database, for the browser tests.
import { createDb } from '../server/db.js';
import { buildApp } from '../server/app.js';
export async function startServer(port = 0) {
  const db = await createDb();
  const app = await buildApp({ db, logger: false, rateLimitMax: 100000 });
  await app.listen({ port, host: '127.0.0.1' });
  const base = `http://127.0.0.1:${app.server.address().port}`;
  return { base, stop: async () => { await app.close(); await db.close(); } };
}
export async function post(base, path, body, token, method = 'POST') {
  const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { 'x-token': token } : {}) }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
  return r.json();
}
