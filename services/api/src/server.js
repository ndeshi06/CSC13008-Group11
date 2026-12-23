import { createApp } from './app.js';
import { loadApiEnv } from './config.js';
import { createDatabase } from './db.js';
import { createNotificationOutboxWorker } from './internal/notification-outbox.js';
import { advanceShowtimeStatuses } from './management/showtime-status-worker.js';

loadApiEnv();

const host = (process.env.HOST ?? '127.0.0.1').trim();
const portValue = process.env.PORT ?? '3000';
const port = Number(portValue);

if (!host) throw new Error('HOST must not be empty.');
if (!/^\d+$/.test(portValue) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535.');
}

const app = createApp();
const db = process.env.DATABASE_URL !== undefined || process.env.PGHOST !== undefined
  ? createDatabase()
  : undefined;

if (db) {
  try {
    await db.raw('select 1');
    app.locals.db = db;
  } catch (error) {
    console.error(JSON.stringify({ event: 'api.database_error', code: error.code ?? error.name }));
    await db.destroy();
    process.exit(1);
  }
}

const processNotification = createNotificationOutboxWorker({ db, ticketQrSecret: process.env.TICKET_QR_SECRET });
const notificationRetryTimer = db ? setInterval(() => { void processNotification().catch(() => {}); }, 1_000) : null;
notificationRetryTimer?.unref();
const syncShowtimeStatuses = () => {
  void advanceShowtimeStatuses(db).catch((error) => {
    console.error(JSON.stringify({ event: 'api.showtime_status_sync_error', code: error.code ?? error.name }));
  });
};
if (db) syncShowtimeStatuses();
const showtimeStatusTimer = db ? setInterval(syncShowtimeStatuses, 5_000) : null;
showtimeStatusTimer?.unref();

const server = app.listen(port, host);

server.once('listening', () => {
  console.log(JSON.stringify({ event: 'api.listening', host, port }));
});

server.once('error', async (error) => {
  console.error(JSON.stringify({ event: 'api.listen_error', code: error.code, host, port }));
  process.exitCode = 1;
  await db?.destroy();
});

server.once('close', async () => {
  if (notificationRetryTimer) clearInterval(notificationRetryTimer);
  if (showtimeStatusTimer) clearInterval(showtimeStatusTimer);
  await db?.destroy();
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close());
}
