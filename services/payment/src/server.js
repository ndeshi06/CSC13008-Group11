import app from './app.js';
import { config } from './config.js';
import { createDatabase } from './db.js';
import { createWebhookWorker, expirePaymentSessions } from './payment-service.js';

const db = createDatabase();
await db.raw('select 1');
await db.migrate.latest();
app.locals.db = db;
const deliverWebhook = createWebhookWorker({ db });
const retryTimer = setInterval(() => { void deliverWebhook().catch(() => {}); }, 1_000);
const expiryTimer = setInterval(() => { void expirePaymentSessions(db).catch(() => {}); }, 10_000);
retryTimer.unref();
expiryTimer.unref();

const server = app.listen(config.port, config.host, () => {
  console.log(`${config.serviceName} running at http://${config.host}:${config.port}`);
});
server.once('error', (error) => {
  console.error('Payment Service startup error:', error.code ?? error.name);
  process.exit(1);
});
server.once('close', async () => {
  clearInterval(retryTimer);
  clearInterval(expiryTimer);
  await db.destroy();
});
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close());
