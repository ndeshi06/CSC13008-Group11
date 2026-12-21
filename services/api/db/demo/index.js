import { randomUUID } from 'node:crypto';
import { rename, rm, writeFile } from 'node:fs/promises';
import { assertDemoSeedAllowed, paymentManifestPath } from '../../../../packages/shared/demo/config.js';
import { ticketQrKey } from '../../src/management/ticket-security.js';
import { lockDemoSeed } from '../seeds/001_demo_catalog.js';
import { seedBookings } from './bookings.js';
import { seedMovies } from './catalog.js';
import { demoCalendar, seedShowtimes } from './showtimes.js';
import { demoAccounts, seedUsers } from './users.js';
import { seedVenues } from './venues.js';

export async function seedDemo(db, { env = process.env, now = new Date() } = {}) {
  assertDemoSeedAllowed(env);
  const accounts = demoAccounts(env);
  const qrSecret = ticketQrKey(env.TICKET_QR_SECRET);
  return db.transaction(async (trx) => {
    await lockDemoSeed(trx);
    const atLocalDay = await demoCalendar(trx, now);
    await seedMovies(trx, atLocalDay);
    await seedVenues(trx);
    await seedShowtimes(trx, atLocalDay);
    const users = await seedUsers(trx, accounts, now);
    const staff = [...users.values()].find(({ role }) => role === 'staff');
    const admin = [...users.values()].find(({ role }) => role === 'admin');
    return seedBookings(trx, { users, staff, admin, now, qrSecret });
  });
}

export async function writeDemoPaymentManifest(db, env = process.env) {
  const path = paymentManifestPath(env);
  const payments = await seedDemo(db, { env });
  const temporaryPath = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporaryPath, JSON.stringify(payments), { flag: 'wx', mode: 0o644 });
    await rename(temporaryPath, path);
  } finally {
    await rm(temporaryPath, { force: true });
  }
}
