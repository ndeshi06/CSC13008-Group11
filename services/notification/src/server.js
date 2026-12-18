import app from './app.js';
import { config } from './config.js';
import { createDatabase } from './db.js';
import { createNotificationWorker } from './worker.js';

const db = createDatabase();
await db.raw('select 1');
await db.migrate.latest();
app.locals.db = db;
const sendOne = createNotificationWorker({ db });
const retryTimer = setInterval(() => { void sendOne().catch(() => {}); }, 1_000);
retryTimer.unref();
const server = app.listen(config.port, config.host, () => {
  console.log(`${config.serviceName} running at http://${config.host}:${config.port}`);
});
server.once('error', (error) => {
  console.error('Notification Service startup error:', error.code ?? error.name);
  process.exit(1);
});
server.once('close', async () => { clearInterval(retryTimer); await db.destroy(); });
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close());
