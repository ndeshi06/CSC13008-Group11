import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import request from 'supertest';
import { createDatabase as createPaymentDatabase } from '../../payment/src/db.js';
import { seedDemoPayments } from '../../payment/db/demo/index.js';
import { seedDemo } from '../db/demo/index.js';
import { demoId } from '../db/seeds/001_demo_catalog.js';
import { createApp } from '../src/app.js';
import { createDatabase } from '../src/db.js';

const password = 'fixture-test-password';
const env = {
  DEMO_SEED_ENABLED: 'true',
  DEMO_ADMIN_PASSWORD: password,
  DEMO_MANAGER_PASSWORD: password,
  DEMO_STAFF_PASSWORD: password,
  DEMO_CUSTOMER_PASSWORD: password,
  TICKET_QR_SECRET: 'demo integration test ticket QR secret',
};
const jwtSecret = 'demo integration test login token secret';
const dayMs = 86_400_000;

function dbUrlWithSchema(schema) {
  const url = new URL(process.env.TEST_DATABASE_URL);
  url.searchParams.set('options', `-c search_path=${schema}`);
  return url.href;
}

async function isolatedDatabase(t, connect) {
  assert.ok(process.env.TEST_DATABASE_URL, 'Set TEST_DATABASE_URL to a PostgreSQL test database.');
  const schema = `demo_test_${randomUUID().replaceAll('-', '')}`;
  const admin = createDatabase({ DATABASE_URL: process.env.TEST_DATABASE_URL });
  await admin.raw('create schema ??', [schema]);
  const db = connect(dbUrlWithSchema(schema));
  t.after(async () => {
    try {
      await db.destroy();
      await admin.raw('drop schema ?? cascade', [schema]);
    } finally {
      await admin.destroy();
    }
  });
  await db.migrate.latest();
  return db;
}

const coreDatabase = (url) => createDatabase({ DATABASE_URL: url });
const paymentDatabase = (url) => createPaymentDatabase({ PAYMENT_DATABASE_URL: url });

async function counts(db, expected) {
  for (const [table, target] of Object.entries(expected)) {
    assert.equal(Number((await db(table).count('* as total').first()).total), target, table);
  }
}

test('full demo dataset is complete and preserves changes made through the API', async (t) => {
  const db = await isolatedDatabase(t, coreDatabase);
  const paymentDb = await isolatedDatabase(t, paymentDatabase);
  const targets = {
    movies: 30, genres: 8, cinemas: 3, rooms: 6, seats: 576, showtimes: 48,
    showtime_seats: 4608, combos: 10, bookings: 24, users: 15,
    core_payment_sessions: 20, notification_outbox: 0,
  };
  await assert.rejects(seedDemo(db, { env: { ...env, NODE_ENV: 'production' } }), /outside production/);
  await assert.rejects(seedDemo(db, { env: { ...env, DEMO_SEED_ENABLED: 'false' } }), /requires DEMO_SEED_ENABLED/);
  await assert.rejects(seedDemo(db, { env: { ...env, TICKET_QR_SECRET: '' } }), /TICKET_QR_SECRET/);
  await counts(db, { movies: 0, bookings: 0 });

  const now = new Date();
  const [manifest, concurrentManifest] = await Promise.all([seedDemo(db, { env, now }), seedDemo(db, { env, now })]);
  assert.deepEqual(concurrentManifest, manifest);
  await counts(db, targets);
  assert.deepEqual(
    Object.fromEntries((await db('movies').groupBy('status').select('status').count('* as total')).map(({ status, total }) => [status, Number(total)])),
    { now_showing: 15, coming_soon: 8, ended: 7 },
  );
  assert.deepEqual(
    Object.fromEntries((await db('bookings').groupBy('status').select('status').count('* as total')).map(({ status, total }) => [status, Number(total)])),
    { cancelled: 4, expired: 4, confirmed: 16 },
  );
  const { rows } = await db.raw(`
    select b.id from bookings b
    where b.total_amount <>
      (select coalesce(sum(bs.unit_price), 0) from booking_seats bs where bs.booking_id = b.id) +
      (select coalesce(sum(bc.quantity * bc.unit_price), 0) from booking_combos bc where bc.booking_id = b.id)
      or (b.status = 'confirmed' and
        (select count(*) from tickets t where t.booking_id = b.id) <>
        (select count(*) from booking_seats bs where bs.booking_id = b.id))
      or (b.status <> 'confirmed' and exists (select from showtime_seats ss where ss.booking_id = b.id))
  `);
  assert.deepEqual(rows, []);
  for (const { room_id, pair_id } of await db('seats').where('seat_type', 'couple')
    .groupBy('room_id', 'pair_id').select('room_id', 'pair_id')) {
    const pair = await db('seats').where({ room_id, pair_id }).orderBy('seat_number');
    assert.equal(pair.length, 2);
    assert.equal(pair[0].row_label, pair[1].row_label);
    assert.equal(pair[1].seat_number, pair[0].seat_number + 1);
  }

  // Core has committed, but Payment cannot accept this manifest. Retry after restoring the valid input.
  await assert.rejects(seedDemoPayments(paymentDb, [{ ...manifest[0], currency: 'USD' }], env), { code: '23514' });
  await counts(paymentDb, { payment_sessions: 0, payment_webhook_outbox: 0 });
  const retryManifest = await seedDemo(db, { env, now });
  await seedDemoPayments(paymentDb, JSON.parse(JSON.stringify(retryManifest)), env);
  await seedDemoPayments(paymentDb, manifest, env);
  const expectedPaymentRows = manifest.map(({
    id,
    booking_id,
    status,
    amount,
    currency,
    expires_at,
    created_at,
    updated_at,
  }) => ({
    id,
    booking_id,
    status,
    amount,
    currency,
    expires_at,
    created_at,
    updated_at,
  }));

  assert.deepEqual(
    await paymentDb('payment_sessions')
      .select(
        'id',
        'booking_id',
        'status',
        'amount',
        'currency',
        'expires_at',
        'created_at',
        'updated_at'
      )
      .orderBy('id'),
    expectedPaymentRows
  );
  await counts(paymentDb, { payment_webhook_outbox: 0 });

  const app = createApp({ jwtSecret, ticketQrSecret: env.TICKET_QR_SECRET });
  app.locals.db = db;
  const api = request(app);
  const movieList = await api.get('/api/v1/movies').query({ q: 'Chuyến tàu đêm' }).expect(200);
  assert.equal(movieList.body.data.length, 1);
  const movie = await api.get(`/api/v1/movies/${movieList.body.data[0].id}`).expect(200);
  assert.equal(new URL(movie.body.trailerUrl).protocol, 'https:');

  async function login(email) {
    const response = await api.post('/api/v1/auth/login').set('Origin', 'http://localhost:5173')
      .send({ email, password }).expect(200);
    assert.ok(response.body.accessToken);
    return `Bearer ${response.body.accessToken}`;
  }
  const customer = await login('customer07@example.test');
  const admin = await login('admin@example.test');
  const cinemas = await api.get('/api/v1/admin/cinemas').set('Authorization', admin).expect(200);
  assert.deepEqual(cinemas.body.data.map(({ roomCount }) => roomCount), [3, 3, 0]);
  assert.ok(cinemas.body.data.every(({ phone, email, isActive }) => phone && email && isActive));
  await api.delete(`/api/v1/admin/cinemas/${demoId(63)}`).set('Authorization', admin).expect(204);
  const staff = await login('staff@example.test');
  const manager = await login('manager@example.test');
  const bookingId = demoId(4006);
  const history = await api.get('/api/v1/me/bookings').set('Authorization', customer).expect(200);
  const example = history.body.data.find(({ id }) => id === bookingId);
  assert.equal(example.status, 'confirmed');
  const showtimes = await api.get('/api/v1/showtimes').query({ pageSize: 100 }).expect(200);
  assert.equal(showtimes.body.pagination.total, 42);
  const seatMap = await api.get(`/api/v1/showtimes/${example.showtimeId}/seats`).expect(200);
  assert.equal(seatMap.body.seats.length, 96);
  assert.equal(seatMap.body.seats.filter(({ status }) => status === 'booked').length, example.seatIds.length);

  const payment = await api.get(`/api/v1/bookings/${bookingId}/payment-sessions/${demoId(5006)}`)
    .set('Authorization', customer).expect(200);
  assert.equal(payment.body.amount, example.total);
  assert.equal(payment.body.status, 'succeeded');
  const ticket = (await api.get(`/api/v1/bookings/${bookingId}/tickets`)
    .set('Authorization', customer).expect(200)).body.data[0];
  // Keep this API-flow fixture inside the production check-in window.
  const checkInStartsAt = new Date();
  await db('showtimes').where({ id: example.showtimeId }).update({
    status: 'started',
    starts_at: checkInStartsAt,
    ends_at: new Date(checkInStartsAt.getTime() + 105 * 60_000),
  });
  await api.post('/api/v1/staff/tickets/check-in').set('Authorization', staff)
    .set('Idempotency-Key', randomUUID()).send({ qrPayload: ticket.qrPayload }).expect(200);
  await api.post('/api/v1/staff/tickets/check-in').set('Authorization', staff)
    .set('Idempotency-Key', randomUUID()).send({ qrPayload: ticket.qrPayload }).expect(409);
  const checkedInAt = (await db('tickets').where({ id: ticket.id }).first()).checked_in_at;

  const guest = await api.post('/api/v1/bookings/lookup')
    .send({ bookingCode: 'CNMDEMO015', email: 'guest1@example.test' }).expect(200);
  assert.equal(guest.body.booking.status, 'confirmed');
  const localDate = (offset) => new Date(now.getTime() + offset * dayMs + 7 * 3_600_000).toISOString().slice(0, 10);
  const report = await api.get('/api/v1/reports/summary').query({ from: localDate(-1), to: localDate(5) })
    .set('Authorization', manager).expect(200);
  assert.ok(report.body.revenue > 0 && report.body.ticketsSold > 0 && report.body.occupancyRate > 0);

  const otherCustomer = await login('customer08@example.test');
  await api.post(`/api/v1/bookings/${demoId(4007)}/cancel`).set('Authorization', otherCustomer)
    .set('Idempotency-Key', randomUUID()).expect(200);
  const changedPasswordHash = 'test hash representing a changed password';
  await db('users').where({ email: 'customer07@example.test' }).update({ password_hash: changedPasswordHash });
  const originalShowtimes = await db('showtimes').orderBy('id');
  await seedDemo(db, { env, now: new Date(now.getTime() + 8 * dayMs) });
  await counts(db, { ...targets, notification_outbox: 1 });
  assert.equal((await db('cinemas').where({ id: demoId(63) }).first()).is_active, false);
  assert.deepEqual(await db('showtimes').orderBy('id'), originalShowtimes);
  assert.equal((await db('users').where({ email: 'customer07@example.test' }).first()).password_hash, changedPasswordHash);
  assert.deepEqual((await db('tickets').where({ id: ticket.id }).first()).checked_in_at, checkedInAt);
  assert.equal((await db('bookings').where({ id: demoId(4007) }).first()).status, 'cancelled');
  assert.equal(await db('showtime_seats').where({ booking_id: demoId(4007) }).first(), undefined);
});

test('upgrades Minimal without moving a legacy showtime with bookings', async (t) => {
  const db = await isolatedDatabase(t, coreDatabase);
  await db.seed.run();
  await counts(db, { movies: 3, rooms: 2, seats: 13, showtimes: 4 });
  const showtimeId = demoId(20);
  const now = new Date();
  const startsAt = new Date(now.getTime() - 2 * dayMs);
  await db('showtimes').where({ id: showtimeId }).update({
    starts_at: startsAt, ends_at: new Date(startsAt.getTime() + 105 * 60_000),
  });
  await db('bookings').insert({
    id: randomUUID(), showtime_id: showtimeId, booking_code: 'LEGACYBOOKING',
    status: 'expired', total_amount: 0, created_at: new Date(startsAt.getTime() - dayMs),
  });
  await db.seed.run();
  assert.deepEqual((await db('showtimes').where({ id: showtimeId }).first()).starts_at, startsAt);

  await seedDemo(db, { env, now });
  await counts(db, { movies: 30, rooms: 6, seats: 576, showtimes: 48, showtime_seats: 4608, bookings: 25 });
  assert.deepEqual((await db('showtimes').where({ id: showtimeId }).first()).starts_at, startsAt);
  assert.equal((await db('seats').where({ id: demoId(11) }).first()).seat_type, 'vip');
});
