import assert from 'node:assert/strict';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { getSeatInventory, lockInventory } from '../src/booking/booking-repository.js';
import { createHold } from '../src/booking/hold-service.js';

const id = (n) => '5db5b71b-e7bd-4708-a970-' + String(n).padStart(12, '0');
const showtimeId = id(20);
const [a1, a2, b1, b2] = [10, 11, 12, 13].map(id);
const tables = ['bookings', 'showtime_seats', 'booking_seats', 'hold_idempotency_keys'];
const request = (...seatIds) => ({ showtimeId, seatIds, idempotencyKey: randomUUID() });

async function counts(db) {
  return Promise.all(tables.map(async (table) => Number((await db(table).count('* as n').first()).n)));
}

async function expire(db, bookingId) {
  await db('bookings').where({ id: bookingId }).update({
    created_at: db.raw("clock_timestamp() - interval '6 minutes'"),
    expires_at: db.raw("clock_timestamp() - interval '1 minute'"),
  });
}

// Hold the first transaction open until PostgreSQL confirms the other backend
// is waiting on it. Concurrent promises alone could pass with serialized calls.
async function compete(db, first, second, whileBlocked) {
  const winner = await db.transaction();
  const contender = await db.transaction();
  try {
    const [{ rows: [left] }, { rows: [right] }] = await Promise.all(
      [winner, contender].map((trx) => trx.raw('select pg_backend_pid() as pid')),
    );
    assert.notEqual(left.pid, right.pid);
    const result = await createHold(winner, first);
    const pending = Promise.allSettled([createHold(contender, second)]);
    const deadline = Date.now() + 3000;
    while (true) {
      const { rows: [row] } = await db.raw('select ? = any(pg_blocking_pids(?)) as blocked', [left.pid, right.pid]);
      if (row.blocked) break;
      assert.ok(Date.now() < deadline, 'Second transaction never waited for the first');
      await delay(10);
    }
    if (whileBlocked) await whileBlocked(winner, result.booking.id);
    await winner.commit();
    const [other] = await pending;
    await contender.commit();
    return { result, other };
  } finally {
    if (!winner.isCompleted()) await winner.rollback();
    if (!contender.isCompleted()) await contender.rollback();
  }
}

export async function checkBookings(t, db) {
  const secret = randomBytes(32).toString('hex');
  const previous = process.env.GUEST_TOKEN_SECRET;
  process.env.GUEST_TOKEN_SECRET = secret;
  t.after(() => {
    if (previous === undefined) delete process.env.GUEST_TOKEN_SECRET;
    else process.env.GUEST_TOKEN_SECRET = previous;
  });
  t.beforeEach(() => db.raw('truncate table bookings, showtime_seats, booking_seats, hold_idempotency_keys cascade'));

  await t.test('prices a multi-seat hold, records only hashes and replays the original response', async () => {
    const input = request(a2, a1);
    const result = await createHold(db, input);
    const { booking, guestToken } = result;
    assert.equal(booking.status, 'held');
    assert.equal(booking.total, 175_000);
    assert.equal(booking.currency, 'VND');
    assert.equal(Date.parse(booking.expiresAt) - Date.parse(booking.createdAt), 300_000);
    assert.equal(guestToken, createHmac('sha256', secret).update(booking.id).digest('base64url'));
    const stored = await db('bookings').first();
    assert.deepEqual(stored.guest_token_hash, createHash('sha256').update(guestToken).digest());
    const key = await db('hold_idempotency_keys').first();
    assert.deepEqual(key.key_hash, createHash('sha256').update(input.idempotencyKey).digest());
    assert.ok(key.expires_at - key.created_at >= 86_400_000);
    await db('pricing_rules').where({ id: id(30) }).update({ price: 1 });
    try {
      assert.deepEqual(await db('booking_seats').orderBy('seat_id').pluck('unit_price'), [80_000, 95_000]);
      assert.deepEqual(await createHold(db, { ...input, seatIds: [a1, a2] }), result);
    } finally {
      await db('pricing_rules').where({ id: id(30) }).update({ price: 80_000 });
    }
    for (const changes of [{ seatIds: [a1] }, { showtimeId: id(21) }]) {
      await assert.rejects(createHold(db, { ...input, ...changes }), { code: 'IDEMPOTENCY_CONFLICT' });
    }
    assert.deepEqual(await counts(db), [1, 12, 2, 1]);
  });

  await t.test('enforces unique inventory, room and booking scope directly in PostgreSQL', async () => {
    const { booking } = await createHold(db, request(a1));
    const inventory = await db('showtime_seats').where({ seat_id: a1 }).first();
    await assert.rejects(async () => db('showtime_seats').insert(inventory), { code: '23505' });
    await assert.rejects(async () => db('showtime_seats').insert({ ...inventory, seat_id: id(62) }), { code: '23503' });
    await assert.rejects(async () => db('showtime_seats').insert({ ...inventory, showtime_id: id(21) }), { code: '23503' });
    const other = await createHold(db, { ...request(a1), showtimeId: id(21) });
    assert.notEqual(booking.id, other.booking.id);
    assert.equal(other.booking.total, 100_000);
  });

  await t.test('rejects unknown showtimes, unrelated seats, duplicates, bad sizes, pairs and gaps', async () => {
    await assert.rejects(createHold(db, { ...request(a1), showtimeId: randomUUID() }), { code: 'NOT_FOUND' });
    const nine = [a1, ...Array.from({ length: 8 }, (_, i) => id(70 + i))];
    for (const ids of [[], nine, [a1, a1], [id(62)], [randomUUID()], [b1], [id(71)]]) {
      await assert.rejects(createHold(db, request(...ids)), { code: 'INVALID_SEAT_SELECTION' });
    }
    assert.deepEqual(await counts(db), [0, 0, 0, 0]);
  });

  await t.test('rejects inactive and unpriced seats and closed sales', async () => {
    const trx = await db.transaction();
    try {
      await trx('seats').where({ id: a1 }).update({ is_active: false });
      await trx('pricing_rules').where({ id: id(31) }).update({ is_active: false });
      for (const seatId of [a1, a2]) {
        await assert.rejects(createHold(trx, request(seatId)), { code: 'SEAT_UNAVAILABLE' });
      }
      await trx('showtimes').where({ id: showtimeId }).update({ status: 'cancelled' });
      await assert.rejects(createHold(trx, request(b1, b2)), { code: 'NOT_FOUND' });
    } finally {
      await trx.rollback();
    }
  });

  await t.test('fails without a sufficiently long secret and never returns a different token on replay', async () => {
    const input = request(a1);
    try {
      process.env.GUEST_TOKEN_SECRET = 'too-short';
      await assert.rejects(createHold(db, input), { code: 'SERVICE_UNAVAILABLE' });
      assert.deepEqual(await counts(db), [0, 0, 0, 0]);
      process.env.GUEST_TOKEN_SECRET = secret;
      await createHold(db, input);
      process.env.GUEST_TOKEN_SECRET = randomBytes(32).toString('hex');
      await assert.rejects(createHold(db, input), { code: 'SERVICE_UNAVAILABLE' });
    } finally {
      process.env.GUEST_TOKEN_SECRET = secret;
    }
  });

  await t.test('a taken seat rejects the whole selection and leaves the free seat untouched', async () => {
    await createHold(db, request(a2));
    await assert.rejects(createHold(db, request(a1, a2)), { code: 'SEAT_UNAVAILABLE' });
    assert.equal((await db('showtime_seats').where({ seat_id: a1 }).first()).booking_id, null);
    assert.deepEqual(await counts(db), [1, 12, 1, 1]);
  });

  await t.test('late snapshot failure rolls back owner, booking and key, allowing a retry', async () => {
    const input = request(a1, a2);
    await db.raw('alter table booking_seats add constraint fail_snapshot check (unit_price = 0)');
    try {
      await assert.rejects(createHold(db, input), { code: '23514', constraint: 'fail_snapshot' });
      assert.deepEqual(await counts(db), [0, 0, 0, 0]);
    } finally {
      await db.raw('alter table booking_seats drop constraint fail_snapshot');
    }
    assert.equal((await createHold(db, input)).booking.total, 175_000);
  });

  await t.test('projects expiry on reads, reclaims the entire old hold and preserves its history', async () => {
    const input = request(a1, b1, b2);
    const seatStatus = async () => (await getSeatInventory(db, showtimeId)).find((seat) => seat.id === a1).status;
    assert.equal(await seatStatus(), 'available');
    const { booking } = await createHold(db, input);
    assert.equal(await seatStatus(), 'held');
    await expire(db, booking.id);
    assert.equal(await seatStatus(), 'available');
    await assert.rejects(createHold(db, input), { code: 'HOLD_EXPIRED' });
    const replacement = await createHold(db, request(a1));
    assert.notEqual(replacement.booking.id, booking.id);
    assert.equal((await db('bookings').where({ id: booking.id }).first()).status, 'expired');
    assert.deepEqual(await db('showtime_seats').whereNotNull('booking_id').pluck('booking_id'), [replacement.booking.id]);
    assert.equal((await db('booking_seats').where({ booking_id: booking.id })).length, 3);
    await assert.rejects(createHold(db, input), { code: 'HOLD_EXPIRED' });
  });

  await t.test('never reclaims a confirmed seat even after the original deadline', async () => {
    const { booking } = await createHold(db, request(a1));
    await db('bookings').where({ id: booking.id }).update({ status: 'confirmed' });
    await expire(db, booking.id);
    await assert.rejects(createHold(db, request(a1)), { code: 'SEAT_UNAVAILABLE' });
    const seats = await getSeatInventory(db, showtimeId);
    assert.equal(seats.find((seat) => seat.id === a1).status, 'booked');
  });

  await t.test('reuses a key after its retention period without removing booking history', async () => {
    const input = request(a1);
    const { booking } = await createHold(db, input);
    await expire(db, booking.id);
    await db('hold_idempotency_keys').where({ booking_id: booking.id }).update({
      created_at: db.raw("statement_timestamp() - interval '25 hours'"),
      expires_at: db.raw("statement_timestamp() - interval '1 hour'"),
    });
    const replacement = await createHold(db, { ...input, seatIds: [a2] });
    assert.notEqual(replacement.booking.id, booking.id);
    assert.deepEqual(await counts(db), [2, 12, 2, 1]);
    assert.equal((await db('hold_idempotency_keys').first()).booking_id, replacement.booking.id);
  });

  await t.test('two first-time holds for the same seat cannot both succeed', async () => {
    const { result, other } = await compete(db, request(a1), request(a1));
    assert.equal(other.status, 'rejected');
    assert.equal(other.reason.code, 'SEAT_UNAVAILABLE');
    assert.equal((await db('showtime_seats').where({ seat_id: a1 }).first()).booking_id, result.booking.id);
    assert.deepEqual(await counts(db), [1, 12, 1, 1]);
  });

  await t.test('concurrent holds with reversed seat order have exactly one owner', async () => {
    // Exercise SELECT FOR UPDATE on existing inventory, independently of the initial insert race.
    await db.transaction((trx) => lockInventory(trx, showtimeId));
    const { result, other } = await compete(db, request(a1, a2), request(a2, a1));
    assert.equal(other.status, 'rejected');
    assert.equal(other.reason.code, 'SEAT_UNAVAILABLE');
    assert.deepEqual(await db('showtime_seats').whereNotNull('booking_id').pluck('booking_id'),
      [result.booking.id, result.booking.id]);
    assert.deepEqual(await counts(db), [1, 12, 2, 1]);
  });

  await t.test('uses the clock after waiting for a lock when the previous hold expires', async () => {
    await db.transaction((trx) => lockInventory(trx, showtimeId));
    const { result, other } = await compete(db, request(a1), request(a1), async (trx, bookingId) => {
      await trx('bookings').where({ id: bookingId }).update({
        created_at: trx.raw("statement_timestamp() - interval '5 minutes'"),
        expires_at: trx.raw("statement_timestamp() + interval '50 milliseconds'"),
      });
      // Keep the inventory lock past expiry so sub-millisecond timestamp
      // rounding cannot decide whether the waiting request sees the old hold.
      await delay(75);
    });
    assert.equal(other.status, 'fulfilled');
    assert.notEqual(result.booking.id, other.value.booking.id);
    assert.deepEqual(await db('showtime_seats').whereNotNull('booking_id').pluck('booking_id'),
      [other.value.booking.id]);
  });

  await t.test('concurrent requests with the same key replay a single booking', async () => {
    const input = request(a1);
    const { result, other } = await compete(db, input, input);
    assert.deepEqual(other, { status: 'fulfilled', value: result });
    assert.deepEqual(await counts(db), [1, 12, 1, 1]);
  });

  await t.test('a concurrent reuse of the same key with different seats conflicts', async () => {
    const input = request(a1);
    const { other } = await compete(db, input, { ...input, seatIds: [a2] });
    assert.equal(other.status, 'rejected');
    assert.equal(other.reason.code, 'IDEMPOTENCY_CONFLICT');
    assert.deepEqual(await counts(db), [1, 12, 1, 1]);
  });

  await t.test('rechecks adjacent inventory when independent requests would isolate C4', async () => {
    const { other } = await compete(db, request(id(72)), request(id(74)));
    assert.equal(other.status, 'rejected');
    assert.equal(other.reason.code, 'INVALID_SEAT_SELECTION');
    assert.deepEqual(await counts(db), [1, 12, 1, 1]);
  });
}
