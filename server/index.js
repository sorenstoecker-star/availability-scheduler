import { buildApp } from './app.js';
import { createDb } from './db.js';

const db = await createDb();
const app = await buildApp({ db, logger: true });
const port = Number(process.env.PORT || 3000);
await app.listen({ port, host: '0.0.0.0' });
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, async () => { await app.close(); await db.close(); process.exit(0); });
