import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createAuthService } from '../src/auth/auth-service.js';
import { issueAccessToken } from '../src/auth/security.js';
import { createDatabase } from '../src/db.js';
import { createHold } from '../src/booking/hold-service.js';
import { checkShowtimes } from './showtimes-cases.js';
import { checkBookings } from './booking-cases.js';
import { checkCinemas } from './cinema-cases.js';

const catalogCounts = {
  cinemas: 2,
  rooms: 2,
  seats: 13,
  genres: 2,
  movies: 4,
  movie_genres: 3,
  showtimes: 4,
  pricing_rules: 10,
  combos: 1,
};

async function availablePort() {
  const socket = createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const { port } = socket.address();
  const closed = once(socket, 'close');
  socket.close();
  await closed;
  return port;
}

async function assertApiError(response, status, code) {
  assert.equal(response.status, status);
  assert.match(response.headers.get('content-type'), /^application\/json\b/);
  const { error, requestId } = await response.json();
  assert.equal(error.code, code);
  assert.ok(error.message);
  assert.ok(requestId);
  assert.equal(requestId, response.headers.get('x-request-id'));
  return error;
}

async function startApi(t, databaseUrl, timezone, guestTokenSecret = '', jwtSecret = '', extraEnv = {}) {
  const port = await availablePort();
  const child = spawn(process.execPath, [fileURLToPath(new URL('../src/server.js', import.meta.url))], {
    env: {
      ...process.env, DATABASE_URL: databaseUrl, HOST: '127.0.0.1', PORT: String(port),
      TZ: timezone, GUEST_TOKEN_SECRET: guestTokenSecret, JWT_SECRET: jwtSecret,
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.on('error', (error) => { output += String(error); });
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8').on('data', (chunk) => { output += chunk; });
  }
  t.after(async () => {
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, 'exit');
      child.kill('SIGTERM');
      await stopped;
    }
  });

  const deadline = Date.now() + 30_000;
  while (!output.includes('"event":"api.listening"') && Date.now() < deadline &&
         child.pid && child.exitCode === null && child.signalCode === null) {
    await delay(100);
  }
  assert.match(output, /"event":"api.listening"/);
  return (path, options) => fetch(`http://127.0.0.1:${port}/api/v1${path}`, {
    ...options,
    signal: AbortSignal.timeout(5_000),
  });
}

async function checkBookingApi(t, db, databaseUrl) {
  const jwtSecret = randomBytes(32).toString('hex');
  const paymentWebhookSecret = randomBytes(32).toString('hex');
  const ticketQrSecret = randomBytes(32).toString('hex');
  const api = await startApi(t, databaseUrl, 'Asia/Ho_Chi_Minh', randomBytes(32).toString('hex'), jwtSecret, {
    PAYMENT_WEBHOOK_SECRET: paymentWebhookSecret, TICKET_QR_SECRET: ticketQrSecret,
  });
  t.after(() => db.raw('truncate table bookings, showtime_seats, booking_seats, hold_idempotency_keys cascade'));
  const showtimeId = '5db5b71b-e7bd-4708-a970-000000000020';
  const seatA1 = '5db5b71b-e7bd-4708-a970-000000000010';
  const seatA2 = '5db5b71b-e7bd-4708-a970-000000000011';
  const missingId = '00000000-0000-4000-8000-000000000001';
  const path = `/showtimes/${showtimeId}/seats`;
  const hold = (seatIds, key = randomUUID(), screening = showtimeId) => api('/bookings/holds', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
    body: JSON.stringify({ showtimeId: screening, seatIds }),
  });

  async function readMap() {
    const response = await api(path);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const map = await response.json();
    assert.equal(map.showtimeId, showtimeId);
    assert.ok(Number.isSafeInteger(map.version) && map.version > 0);
    assert.equal(map.version, Date.parse(map.updatedAt));
    return map.seats;
  }

  const seats = await readMap();
  assert.equal(seats.length, 12);
  assert.deepEqual(seats[0], {
    id: seatA1, row: 'A', number: 1, type: 'standard', pairId: null, price: 80_000, status: 'available',
  });
  assert.equal((await db('showtime_seats').first('seat_id')), undefined);
  await assertApiError(await api(`/showtimes/${missingId}/seats`), 404, 'NOT_FOUND');
  await assertApiError(await hold([seatA1], randomUUID(), missingId), 404, 'NOT_FOUND');
  await assertApiError(await hold([missingId]), 422, 'INVALID_SEAT_SELECTION');

  const keys = [randomUUID(), randomUUID()];
  const responses = await Promise.all(keys.map((key) => hold([seatA1], key)));
  assert.deepEqual(responses.map(({ status }) => status).toSorted(), [201, 409]);
  const winner = responses.findIndex(({ status }) => status === 201);
  const key = keys[winner];
  const created = responses[winner];
  await assertApiError(responses[1 - winner], 409, 'SEAT_UNAVAILABLE');
  assert.equal(created.headers.get('cache-control'), 'no-store');
  const result = await created.json();
  assert.deepEqual(result.booking.seatIds, [seatA1]);
  assert.equal(result.booking.total, 80_000);
  assert.equal(Date.parse(result.booking.expiresAt) - Date.parse(result.booking.createdAt), 300_000);
  assert.match(result.guestToken, /^[A-Za-z0-9_-]{43}$/);

  const replay = await hold([seatA1], key);
  assert.equal(replay.status, 201);
  assert.deepEqual(await replay.json(), result);
  await assertApiError(await hold([seatA2], key), 409, 'IDEMPOTENCY_CONFLICT');
  await assertApiError(await hold([seatA1, seatA2]), 409, 'SEAT_UNAVAILABLE');
  assert.equal((await db('bookings').count('* as count').first()).count, '1');
  assert.equal((await db('hold_idempotency_keys').count('* as count').first()).count, '1');
  assert.deepEqual((await readMap()).slice(0, 2).map(({ status }) => status), ['held', 'available']);

  await db('bookings').where({ id: result.booking.id }).update({
    created_at: db.raw("clock_timestamp() - interval '6 minutes'"),
    expires_at: db.raw("clock_timestamp() - interval '1 minute'"),
  });
  assert.equal((await readMap())[0].status, 'available');
  assert.equal((await db('bookings').where({ id: result.booking.id }).first('status')).status, 'held');
  await assertApiError(await hold([seatA1], key), 409, 'HOLD_EXPIRED');
  const reclaimed = await hold([seatA1]);
  assert.equal(reclaimed.status, 201);
  const reclaimedResult = await reclaimed.json();
  const { booking } = reclaimedResult;
  assert.notEqual(booking.id, result.booking.id);
  assert.equal((await db('bookings').where({ id: result.booking.id }).first('status')).status, 'expired');

  await db('bookings').where({ id: booking.id }).update({
    status: 'confirmed', customer_name: 'Guest Customer', customer_email: 'guest@example.test', customer_phone: '0900000000',
    created_at: db.raw("clock_timestamp() - interval '6 minutes'"),
    expires_at: db.raw("clock_timestamp() - interval '1 minute'"),
  });
  const lookupResponse = await api('/bookings/lookup', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ bookingCode: booking.bookingCode, email: 'guest@example.test' }),
  });
  assert.equal(lookupResponse.status, 200);
  const { lookupToken } = await lookupResponse.json();
  await assertApiError(await api(`/bookings/${booking.id}`, {
    headers: { Authorization: `Bearer ${reclaimedResult.guestToken}` },
  }), 404, 'NOT_FOUND');
  assert.equal((await api(`/bookings/${booking.id}`, {
    headers: { Authorization: `Bearer ${lookupToken}` },
  })).status, 200);

  const vipPrice = db('pricing_rules').where({ format: '2D', seat_type: 'vip', is_active: true });
  const { id: priceId } = await vipPrice.first('id');
  t.after(() => db('pricing_rules').where({ id: priceId }).update({ is_active: true }));
  await db('pricing_rules').where({ id: priceId }).update({ is_active: false });
  await db('bookings').where({ id: booking.id }).update({ status: 'confirmed' });
  const [booked, unpriced] = await readMap();
  assert.equal(booked.status, 'booked');
  assert.equal(unpriced.status, 'unavailable');
  assert.equal(unpriced.price, 0);

  const userId = randomUUID();
  const otherUserId = randomUUID();
  const verifiedAt = new Date();
  await db('users').insert([
    {
      id: userId, full_name: 'Booking Owner', email: 'booking-owner@example.test',
      password_hash: 'test-hash', role: 'customer', email_verified_at: verifiedAt,
    },
    {
      id: otherUserId, full_name: 'Other Customer', email: 'other-customer@example.test',
      password_hash: 'test-hash', role: 'customer', email_verified_at: verifiedAt,
    },
  ]);
  const userToken = await issueAccessToken({ id: userId, role: 'customer', cinemaId: null }, { secret: jwtSecret });
  const otherToken = await issueAccessToken({ id: otherUserId, role: 'customer', cinemaId: null }, { secret: jwtSecret });
  const adminId = randomUUID();
  await db('users').insert({
    id: adminId, full_name: 'Integration Admin', email: `${adminId}@example.test`,
    password_hash: 'test-hash', role: 'admin', email_verified_at: verifiedAt,
  });
  const adminToken = await issueAccessToken({ id: adminId, role: 'admin', cinemaId: null }, { secret: jwtSecret });
  const authenticatedHold = await api('/bookings/holds', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': randomUUID(),
      Authorization: `Bearer ${userToken}`,
    },
    body: JSON.stringify({
      showtimeId: '5db5b71b-e7bd-4708-a970-000000000022',
      seatIds: [seatA1],
    }),
  });
  assert.equal(authenticatedHold.status, 201);
  const authenticatedHoldPayload = await authenticatedHold.json();
  assert.equal(Object.hasOwn(authenticatedHoldPayload, 'guestToken'), false);
  const ownedBooking = authenticatedHoldPayload.booking;
  assert.equal((await db('bookings').where({ id: ownedBooking.id }).first('user_id')).user_id, userId);
  assert.equal((await db('bookings').where({ id: ownedBooking.id }).first('guest_token_hash')).guest_token_hash, null);
  await assertApiError(await api(`/bookings/${ownedBooking.id}`, {
    headers: { Authorization: 'Bearer opaque-guest-token' },
  }), 404, 'NOT_FOUND');
  const historyCombo = await db('combos').where({ cinema_id: '5db5b71b-e7bd-4708-a970-000000000001' })
    .first('id', 'name', 'price');
  await db('booking_combos').insert({
    booking_id: ownedBooking.id, combo_id: historyCombo.id, quantity: 2, unit_price: historyCombo.price,
  });
  const bookingTotal = Number(ownedBooking.total) + Number(historyCombo.price) * 2;
  await db('bookings').where({ id: ownedBooking.id }).update({ total_amount: bookingTotal });
  const history = await api('/me/bookings', { headers: { Authorization: `Bearer ${userToken}` } });
  assert.equal(history.status, 200);
  const historyData = await history.json();
  assert.deepEqual(historyData.data.map(({ id }) => id), [ownedBooking.id]);
  assert.equal(historyData.data[0].total, bookingTotal);
  assert.equal(historyData.data[0].canCancel, true);
  assert.deepEqual(historyData.data[0].combos, [{
    comboId: historyCombo.id, name: historyCombo.name, quantity: 2, unitPrice: Number(historyCombo.price),
  }]);
  const otherHistory = await api('/me/bookings', { headers: { Authorization: `Bearer ${otherToken}` } });
  assert.equal(otherHistory.status, 200);
  assert.deepEqual((await otherHistory.json()).data, []);

  const paymentSessionId = randomUUID();
  await db('bookings').where({ id: ownedBooking.id }).update({ status: 'pending_payment' });
  await db('core_payment_sessions').insert({
    id: paymentSessionId, booking_id: ownedBooking.id, status: 'pending', amount: bookingTotal,
    currency: 'VND', expires_at: new Date(Date.now() + 240_000),
  });
  const event = {
    eventId: randomUUID(), paymentSessionId, bookingId: ownedBooking.id,
    status: 'succeeded', amount: bookingTotal, currency: 'VND', occurredAt: new Date().toISOString(),
  };
  const rawBody = JSON.stringify(event);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac('sha256', paymentWebhookSecret).update(`${timestamp}.${rawBody}`).digest('hex');
  const webhook = () => api('/internal/v1/payments/webhook', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Event-Id': event.eventId,
      'X-Timestamp': timestamp, 'X-Signature': signature }, body: rawBody,
  });
  const cancellation = (screeningId) => api(`/management/showtimes/${screeningId}/status`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ status: 'cancelled' }),
  });
  const [confirmed, concurrentCancellation] = await Promise.all([webhook(), cancellation(ownedBooking.showtimeId)]);
  assert.equal(confirmed.status, 204);
  assert.equal(concurrentCancellation.status, 409);
  assert.equal((await db('bookings').where({ id: ownedBooking.id }).first('status')).status, 'confirmed');
  assert.equal(Number((await db('tickets').where({ booking_id: ownedBooking.id }).count('* as total').first()).total), ownedBooking.seatIds.length);
  assert.equal(Number((await db('notification_outbox').where({ booking_id: ownedBooking.id }).count('* as total').first()).total), 1);
  assert.equal((await webhook()).status, 204);
  assert.equal(Number((await db('tickets').where({ booking_id: ownedBooking.id }).count('* as total').first()).total), ownedBooking.seatIds.length);

  const cancelledShowtimeId = '5db5b71b-e7bd-4708-a970-000000000023';
  const otherSeat = await db('showtimes as st').join('rooms as r', 'r.id', 'st.room_id')
    .join('seats as s', 's.room_id', 'r.id').where('st.id', cancelledShowtimeId)
    .where({ 's.row_label': 'A', 's.seat_number': 1 }).first('s.id');
  assert.ok(otherSeat, 'second cinema fixture should have a first seat');
  const { booking: lateHold } = await createHold(db, {
    showtimeId: cancelledShowtimeId, seatIds: [otherSeat.id], idempotencyKey: randomUUID(), userId,
  });
  const lateSessionId = randomUUID();
  await db('bookings').where({ id: lateHold.id }).update({
    status: 'pending_payment',
    created_at: db.raw("clock_timestamp() - interval '6 minutes'"),
    expires_at: db.raw("clock_timestamp() - interval '1 minute'"),
  });
  await db('core_payment_sessions').insert({
    id: lateSessionId, booking_id: lateHold.id, status: 'pending', amount: lateHold.total,
    currency: 'VND', expires_at: new Date(Date.now() + 240_000),
  });
  const cancelled = await cancellation(cancelledShowtimeId);
  assert.equal(cancelled.status, 200);
  const lateEvent = {
    eventId: randomUUID(), paymentSessionId: lateSessionId, bookingId: lateHold.id,
    status: 'succeeded', amount: lateHold.total, currency: 'VND', occurredAt: new Date().toISOString(),
  };
  const lateRaw = JSON.stringify(lateEvent);
  const lateTimestamp = String(Math.floor(Date.now() / 1000));
  const lateSignature = createHmac('sha256', paymentWebhookSecret).update(`${lateTimestamp}.${lateRaw}`).digest('hex');
  const lateWebhook = await api('/internal/v1/payments/webhook', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Event-Id': lateEvent.eventId,
      'X-Timestamp': lateTimestamp, 'X-Signature': lateSignature }, body: lateRaw,
  });
  assert.equal(lateWebhook.status, 204);
  assert.equal((await db('bookings').where({ id: lateHold.id }).first('status')).status, 'expired');
  assert.equal((await db('core_payment_sessions').where({ id: lateSessionId }).first('status')).status, 'expired');
  assert.equal(Number((await db('tickets').where({ booking_id: lateHold.id }).count('* as total').first()).total), 0);
  assert.equal((await db('showtime_seats').where({ showtime_id: cancelledShowtimeId, seat_id: otherSeat.id }).first('booking_id')).booking_id, null);

  const prioritizedHistoryRes = await api('/me/bookings', { headers: { Authorization: `Bearer ${userToken}` } });
  assert.equal(prioritizedHistoryRes.status, 200);
  const prioritizedHistory = await prioritizedHistoryRes.json();
  assert.equal(prioritizedHistory.data[0].id, ownedBooking.id);
  assert.equal(prioritizedHistory.data[0].effectiveStatus, 'confirmed');
  assert.equal(prioritizedHistory.data[0].usageStatus, 'unused');
  assert.equal(prioritizedHistory.data[0].ticketCount, ownedBooking.seatIds.length);
  assert.equal(prioritizedHistory.data[0].checkedInCount, 0);
  assert.ok(prioritizedHistory.data[0].showtime?.movieTitle);
  assert.equal(prioritizedHistory.data.at(-1).id, lateHold.id);
  assert.equal(prioritizedHistory.data.at(-1).effectiveStatus, 'expired');
  assert.equal(prioritizedHistory.summary.expired, 1);

  const expiredOnlyRes = await api('/me/bookings?category=expired', { headers: { Authorization: `Bearer ${userToken}` } });
  assert.equal(expiredOnlyRes.status, 200);
  const expiredOnly = await expiredOnlyRes.json();
  assert.deepEqual(expiredOnly.data.map(({ id }) => id), [lateHold.id]);
  assert.equal(expiredOnly.pagination.total, 1);

  await assertApiError(await api('/bookings/lookup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ bookingCode: booking.bookingCode, email: 'guest@example.test' }),
  }), 403, 'FORBIDDEN');

  await t.test('limits staff attendee and check-in access to the assigned cinema', async () => {
    const checkInStart = new Date();
    await db('showtimes').where({ id: ownedBooking.showtimeId }).update({
      status: 'started',
      starts_at: checkInStart,
      ends_at: new Date(checkInStart.getTime() + 105 * 60_000),
    });
    const { rows: [screening] } = await db.raw(`
      select st.id as showtime_id, r.cinema_id
      from showtimes st join rooms r on r.id = st.room_id
      where st.id = ?
    `, [ownedBooking.showtimeId]);
    const { rows: [outsideScreening] } = await db.raw(`
      select st.id as showtime_id, r.cinema_id
      from showtimes st join rooms r on r.id = st.room_id
      where r.cinema_id <> ?
      order by st.id
      limit 1
    `, [screening.cinema_id]);
    assert.ok(outsideScreening, 'the catalog fixture must contain a second cinema');

    const staffId = randomUUID();
    const otherStaffId = randomUUID();
    await db('users').insert([
      {
        id: staffId, full_name: 'Assigned Staff', email: `${staffId}@example.test`,
        password_hash: 'test-hash', role: 'staff', cinema_id: screening.cinema_id,
        email_verified_at: new Date(),
      },
      {
        id: otherStaffId, full_name: 'Other Cinema Staff', email: `${otherStaffId}@example.test`,
        password_hash: 'test-hash', role: 'staff', cinema_id: outsideScreening.cinema_id,
        email_verified_at: new Date(),
      },
    ]);
    const staffToken = await issueAccessToken({ id: staffId, role: 'staff', cinemaId: screening.cinema_id }, { secret: jwtSecret });
    const otherStaffToken = await issueAccessToken({ id: otherStaffId, role: 'staff', cinemaId: outsideScreening.cinema_id }, { secret: jwtSecret });
    const ticketsResponse = await api(`/bookings/${ownedBooking.id}/tickets`, {
      headers: { Authorization: `Bearer ${userToken}` },
    });
    assert.equal(ticketsResponse.status, 200);
    const { data: tickets } = await ticketsResponse.json();
    assert.equal(tickets.length, ownedBooking.seatIds.length);

    const attendeePath = `/staff/showtimes/${ownedBooking.showtimeId}/attendees`;
    const attendeesResponse = await api(attendeePath, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    assert.equal(attendeesResponse.status, 200);
    const attendees = await attendeesResponse.json();
    assert.equal(attendees.pagination.total, tickets.length);
    assert.deepEqual(attendees.data.map(({ checkedInAt }) => checkedInAt), tickets.map(() => null));

    await assertApiError(await api(attendeePath, {
      headers: { Authorization: `Bearer ${otherStaffToken}` },
    }), 404, 'NOT_FOUND');
    const outsideCheckIn = await api('/staff/tickets/check-in', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${otherStaffToken}`,
        'Idempotency-Key': randomUUID(),
      },
      body: JSON.stringify({ qrPayload: tickets[0].qrPayload }),
    });
    await assertApiError(outsideCheckIn, 404, 'NOT_FOUND');

    const idempotencyKey = randomUUID();
    const checkIn = () => api('/staff/tickets/check-in', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json', Authorization: `Bearer ${staffToken}`,
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify({ qrPayload: tickets[0].qrPayload }),
    });
    const checkedIn = await checkIn();
    assert.equal(checkedIn.status, 200);
    const checkInResult = await checkedIn.json();
    assert.ok(checkInResult.checkedInAt);
    assert.equal((await checkIn()).status, 200, 'a retry with the same idempotency key replays the check-in');
    await assertApiError(await api('/staff/tickets/check-in', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json', Authorization: `Bearer ${staffToken}`,
        'Idempotency-Key': randomUUID(),
      },
      body: JSON.stringify({ qrPayload: tickets[0].qrPayload }),
    }), 409, 'TICKET_ALREADY_USED');

    const refreshedAttendees = await api(attendeePath, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    assert.equal(refreshedAttendees.status, 200);
    assert.equal((await refreshedAttendees.json()).data[0].checkedInAt, checkInResult.checkedInAt);
  });
}

async function checkApi(t, databaseUrl) {
  const get = await startApi(t, databaseUrl, 'Asia/Ho_Chi_Minh');
  const response = await get('/health');
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, 'ok');

  const demoMovie = {
    id: '5db5b71b-e7bd-4708-a970-000000000004',
    title: 'Chuyến tàu đêm',
    slug: 'chuyen-tau-dem',
    synopsis: 'Một chuyến đi bất ngờ qua những ga tàu ven biển.',
    durationMinutes: 105,
    ageRating: 'P',
    genres: ['Phiêu lưu'],
    posterUrl: 'https://picsum.photos/seed/chuyen-tau-dem/600/900',
    trailerUrl: null,
    releaseDate: '2026-12-01',
    status: 'now_showing',
  };

  await t.test('lists the catalog using the default order and movie DTO', async () => {
    const response = await get('/movies');
    assert.equal(response.status, 200);
    const { data, pagination } = await response.json();
    assert.deepEqual(pagination, { page: 1, pageSize: 20, total: 4 });
    assert.deepEqual(data.map((movie) => movie.releaseDate), [
      '2026-12-20', '2026-12-01', '2026-12-01', '2026-11-15',
    ]);
    const tiedIds = data.slice(1, 3).map((movie) => movie.id);
    assert.deepEqual(tiedIds, tiedIds.toSorted());
    assert.deepEqual(data.find((movie) => movie.id === demoMovie.id), demoMovie);
    assert.deepEqual(data[0].genres, ['Phiêu lưu', 'Tâm lý']);
    assert.deepEqual(data.at(-1).genres, []);
  });

  await t.test('combines case-insensitive title search and status filtering', async () => {
    const params = new URLSearchParams({ q: 'TÀU ĐÊM', status: 'now_showing', pageSize: '1' });
    const response = await get(`/movies?${params}`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      data: [demoMovie],
      pagination: { page: 1, pageSize: 1, total: 1 },
    });

    params.set('q', 'tau dem');
    const withoutAccents = await get(`/movies?${params}`);
    assert.deepEqual((await withoutAccents.json()).data, [demoMovie]);

    params.set('status', 'ended');
    const unmatched = await get(`/movies?${params}`);
    assert.equal(unmatched.status, 200);
    assert.deepEqual(await unmatched.json(), {
      data: [], pagination: { page: 1, pageSize: 1, total: 0 },
    });
  });

  await t.test('sorts by title and paginates with the unpaged total', async () => {
    const titles = [];
    for (const page of [1, 2, 3]) {
      const response = await get(`/movies?sort=title&page=${page}&pageSize=2`);
      assert.equal(response.status, 200);
      const { data, pagination } = await response.json();
      assert.deepEqual(pagination, { page, pageSize: 2, total: 4 });
      assert.equal(data.length, page < 3 ? 2 : 0);
      titles.push(...data.map((movie) => movie.title));
    }
    assert.deepEqual(titles, [demoMovie.title, 'Ga cuối mùa đông', 'Legacy movie', 'Trạm ký ức']);
  });

  await t.test('returns an empty page when literal title search has no match', async () => {
    for (const q of ['%', '_', '\\', '\0', '🎬'.repeat(100)]) {
      const response = await get(`/movies?${new URLSearchParams({ q })}`);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), {
        data: [], pagination: { page: 1, pageSize: 20, total: 0 },
      });
    }
  });

  await t.test('rejects invalid list parameters with field details', async () => {
    const invalidQueries = [
      ['page=0', 'page'],
      ['page=1.5', 'page'],
      ['page=9007199254740992', 'page'],
      ['pageSize=101', 'pageSize'],
      ['status=draft', 'status'],
      ['sort=slug', 'sort'],
      ['q=one&q=two', 'q'],
      [`q=${'x'.repeat(101)}`, 'q'],
    ];
    for (const [query, field] of invalidQueries) {
      const error = await assertApiError(await get(`/movies?${query}`), 400, 'BAD_REQUEST');
      assert.deepEqual(error.details.map((detail) => detail.field), [field]);
    }
  });

  await t.test('gets the exact movie DTO by UUID', async () => {
    const response = await get(`/movies/${demoMovie.id.toUpperCase()}`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), demoMovie);
  });

  await t.test('returns JSON errors for an invalid or missing movie UUID', async () => {
    await assertApiError(await get('/movies/invalid-uuid'), 400, 'BAD_REQUEST');
    await assertApiError(await get('/movies/%ZZ'), 400, 'BAD_REQUEST');
    await assertApiError(
      await get('/movies/00000000-0000-4000-8000-000000000001'), 404, 'NOT_FOUND',
    );
  });
}

test('Core API PostgreSQL integration', { timeout: 90_000 }, async (t) => {
  assert.ok(process.env.TEST_DATABASE_URL, 'Set TEST_DATABASE_URL to a PostgreSQL test database.');
  const schema = `catalog_test_${randomUUID().replaceAll('-', '')}`;
  const admin = createDatabase({ DATABASE_URL: process.env.TEST_DATABASE_URL });
  const url = new URL(process.env.TEST_DATABASE_URL);
  url.searchParams.set('options', `-c search_path=${schema}`);
  const db = createDatabase({ DATABASE_URL: url.href });

  t.after(async () => {
    try {
      await db.destroy();
      await admin.raw('drop schema if exists ?? cascade', [schema]);
    } finally {
      await admin.destroy();
    }
  });
  await admin.raw('create schema ??', [schema]);
  const { rows: [connection] } = await db.raw('select 1 as ok, current_schema() as schema');
  assert.deepEqual(connection, { ok: 1, schema });

  await t.test('cancels a query that exceeds the configured statement timeout', async () => {
    const limited = createDatabase({ DATABASE_URL: url.href, DB_STATEMENT_TIMEOUT_MS: '250' });
    try {
      await limited.raw('select 1');
      await assert.rejects(async () => limited.raw('select pg_sleep(2)'), { code: '57014' });
    } finally {
      await limited.destroy();
    }
  });

  await t.test('creates the catalog and upgrades an existing movie without a poster', async () => {
    await db.migrate.up({ name: '202612060001_create_catalog.js' });
    for (const table of Object.keys(catalogCounts)) {
      assert.equal(await db.schema.hasTable(table), true, table);
    }
    await db('movies').insert({
      title: 'Legacy movie', slug: 'legacy-movie', synopsis: '',
      duration_minutes: 90, age_rating: 'P', release_date: '2026-12-01', status: 'now_showing',
    });
    await db.migrate.latest();
    const legacy = await db('movies').where({ slug: 'legacy-movie' }).first();
    assert.equal(new URL(legacy.poster_url).protocol, 'https:');
    await assert.rejects(async () => db('movies').where({ id: legacy.id }).update({ poster_url: null }), {
      code: '23502',
    });
  });

  await t.test('upgrades existing cinemas in place and rolls the extension back', async () => {
    const migration = { name: '202612240001_extend_cinemas.js' };
    await db.migrate.down(migration);
    for (const column of ['phone', 'email', 'is_active']) {
      assert.equal(await db.schema.hasColumn('cinemas', column), false);
    }
    const [legacy] = await db('cinemas').insert({ name: 'Legacy', address: '1 Road', city: 'Hue' }).returning('*');
    await db.migrate.up(migration);
    assert.deepEqual(await db('cinemas').where({ id: legacy.id }).first(), {
      ...legacy, phone: null, email: null, is_active: true,
    });
    await db('cinemas').where({ id: legacy.id }).delete();
  });

  await t.test('seeds twice without duplicating catalog rows', async () => {
    for (const attempt of [1, 2]) {
      await db.seed.run();
      for (const [table, expected] of Object.entries(catalogCounts)) {
        const { count } = await db(table).count('* as count').first();
        assert.equal(Number(count), expected, `${table}, seed run ${attempt}`);
      }
    }

    // Older installations may contain the same demo schedule under a legacy
    // ID. Seeding must preserve that schedule instead of violating the room
    // overlap exclusion constraint while trying to insert the current ID.
    const seededShowtimeId = '5db5b71b-e7bd-4708-a970-000000000020';
    const legacyShowtimeId = randomUUID();
    await db('showtimes').where({ id: seededShowtimeId }).update({ id: legacyShowtimeId });
    try {
      await db.seed.run();
      assert.equal(await db('showtimes').where({ id: legacyShowtimeId }).count('* as count').first()
        .then(({ count }) => Number(count)), 1);
      assert.equal(await db('showtimes').where({ id: seededShowtimeId }).count('* as count').first()
        .then(({ count }) => Number(count)), 0);
      assert.equal(Number((await db('showtimes').count('* as count').first()).count), catalogCounts.showtimes);
    } finally {
      await db('showtimes').where({ id: legacyShowtimeId }).update({ id: seededShowtimeId });
    }

    const demo = await db('movies').where({ slug: 'chuyen-tau-dem' }).first();
    assert.equal(new URL(demo.poster_url).protocol, 'https:');
  });

  await t.test('creates account, action token and refresh token tables with access constraints', async () => {
    for (const table of ['users', 'auth_action_tokens', 'refresh_sessions', 'core_payment_sessions', 'payment_webhook_events', 'tickets', 'checkin_idempotency_keys', 'notification_outbox', 'booking_combos', 'payment_creation_keys', 'booking_lookup_tokens', 'booking_cancel_idempotency']) {
      assert.equal(await db.schema.hasTable(table), true, table);
    }
    assert.equal(await db.schema.hasColumn('bookings', 'user_id'), true);
    const cinema = await db('cinemas').first('id');
    const [manager] = await db('users').insert({
      full_name: 'Demo Manager',
      email: 'constraint-manager@example.test',
      password_hash: '$2b$12$test-hash-not-used-by-this-database-check',
      role: 'manager',
      cinema_id: cinema.id,
      email_verified_at: db.fn.now(),
    }).returning(['id', 'role', 'cinema_id']);
    assert.deepEqual(manager, { id: manager.id, role: 'manager', cinema_id: cinema.id });
    await assert.rejects(async () => db('users').insert({
      full_name: 'Unverified Account',
      email: 'unverified-account@example.test',
      password_hash: 'attacker-selected-hash',
      role: 'customer',
      cinema_id: null,
    }), { code: '23514' });
    await assert.rejects(async () => db('users').insert({
      full_name: 'Invalid Manager',
      email: 'invalid-manager@example.test',
      password_hash: 'hash',
      role: 'manager',
      cinema_id: null,
    }), { code: '23514' });
    await assert.rejects(async () => db('auth_action_tokens').insert({
      token_hash: Buffer.alloc(16),
      user_id: manager.id,
      purpose: 'verify_email',
      created_at: db.fn.now(),
      expires_at: db.raw("now() + interval '1 hour'"),
    }), { code: '23514' });
  });

  await t.test('verifies email before the owner sets credentials, then rotates and revokes refresh tokens', async () => {
    const now = Date.now();
    const auth = createAuthService({
      now: () => now,
      jwtSecret: randomBytes(32).toString('hex'),
    });
    // A registers first, B requests another link, then A requests one again.
    // None of these requests may write a password or name before mailbox proof.
    const registrationA1 = await auth.register(db, { email: '  account-test@example.test ' });
    const registrationB = await auth.register(db, { email: 'account-test@example.test' });
    const registrationA2 = await auth.register(db, { email: 'account-test@example.test' });
    const pending = await db('users').where({ email: 'account-test@example.test' }).first();
    assert.equal(pending.password_hash, null);
    assert.equal(pending.full_name, 'Pending Account');
    await assert.rejects(auth.verifyEmail(db, registrationA1.action.token), { code: 'INVALID_ACTION_TOKEN' });
    await assert.rejects(auth.verifyEmail(db, registrationB.action.token), { code: 'INVALID_ACTION_TOKEN' });
    const verified = await auth.verifyEmail(db, registrationA2.action.token);
    assert.ok(verified.setupToken);
    const verifiedAccount = await db('users').where({ email: 'account-test@example.test' }).first();
    assert.ok(verifiedAccount.email_verified_at);
    assert.equal(verifiedAccount.password_hash, null);
    await auth.setPassword(db, verified.setupToken, {
      fullName: 'Account Owner B',
      password: 'owner-b-test-password',
    });
    await assert.rejects(auth.login(db, {
      email: 'account-test@example.test',
      password: 'attacker-a-test-password',
    }), { code: 'INVALID_CREDENTIALS' });

    const signedIn = await auth.login(db, {
      email: 'ACCOUNT-TEST@example.test',
      password: 'owner-b-test-password',
    });
    assert.equal(signedIn.session.expiresIn, 900);
    assert.equal(signedIn.session.user.email, 'account-test@example.test');
    const rotated = await auth.refresh(db, signedIn.refreshToken);
    assert.equal(rotated.session.user.id, signedIn.session.user.id);
    await assert.rejects(auth.refresh(db, signedIn.refreshToken), { code: 'UNAUTHENTICATED' });
    const family = await db('refresh_sessions').where({ family_id: (await db('refresh_sessions')
      .where({ user_id: signedIn.session.user.id }).first('family_id')).family_id });
    assert.equal(family.length, 2);
    assert.ok(family.every(({ revoked_at }) => revoked_at));
    await assert.rejects(auth.login(db, {
      email: 'account-test@example.test',
      password: 'incorrect-test-password',
    }), { code: 'INVALID_CREDENTIALS' });

    const activeSession = await auth.login(db, {
      email: 'account-test@example.test',
      password: 'owner-b-test-password',
    });
    assert.equal((await auth.forgotPassword(db, 'missing@example.test')).action, null);
    const reset = await auth.forgotPassword(db, 'account-test@example.test');
    await auth.resetPassword(db, reset.action.token, 'another-long-test-password');
    await assert.rejects(auth.refresh(db, activeSession.refreshToken), { code: 'UNAUTHENTICATED' });
    await assert.rejects(auth.login(db, {
      email: 'account-test@example.test',
      password: 'owner-b-test-password',
    }), { code: 'INVALID_CREDENTIALS' });
    assert.equal((await auth.login(db, {
      email: 'account-test@example.test',
      password: 'another-long-test-password',
    })).session.user.id, signedIn.session.user.id);
  });

  await t.test('refreshes an expired demo showtime and keeps the future schedules', async () => {
    const before = await db('showtimes').orderBy('id');
    await db('showtimes').where('id', before[0].id).update({
      starts_at: db.raw("now() - interval '2 days'"),
      ends_at: db.raw("now() - interval '2 days' + interval '105 minutes'"),
    });
    await db.seed.run();
    const showtimes = await db('showtimes').orderBy('id');
    assert.equal(showtimes[0].id, before[0].id);
    assert.equal((await db('showtimes').where('starts_at', '>', db.fn.now()).count('* as count').first()).count, '4');
    assert.deepEqual(showtimes.slice(1), before.slice(1));
  });

  await t.test('rejects duplicate seats, negative prices and duplicate active pricing', async () => {
    const seat = await db('seats').first('room_id', 'row_label', 'seat_number', 'seat_type', 'pair_id');
    await assert.rejects(async () => db('seats').insert(seat), { code: '23505' });
    const price = await db('pricing_rules').where({ is_active: true })
      .first('cinema_id', 'name', 'seat_type', 'format', 'price', 'is_active');
    await assert.rejects(async () => db('pricing_rules').insert({ ...price, price: -1, is_active: false }), {
      code: '23514',
    });
    await assert.rejects(async () => db('pricing_rules').insert(price), {
      code: '23505', constraint: 'uq_active_pricing_rule',
    });
    await db('pricing_rules').insert({ ...price, is_active: false });
  });

  await t.test('serves Core API requests using the configured database', (apiTest) => checkApi(apiTest, url.href));

  await t.test('guest seat holds', (bookingTest) => checkBookings(bookingTest, db));

  await t.test('rolls back and reapplies the account and booking migrations without losing the catalog', async () => {
    await db.migrate.down({ name: '202612180006_require_email_verification_before_password.js' });
    await db.migrate.down({ name: '202612180005_allow_account_bookings_without_guest_tokens.js' });
    await db.migrate.down({ name: '202612180004_add_checkout_operations.js' });
    await db.migrate.down({ name: '202612180003_create_payment_ticket_records.js' });
    await db.migrate.down({ name: '202612180002_add_showtime_overlap.js' });
    await db.migrate.down({ name: '202612180001_create_accounts.js' });
    await db.migrate.down({ name: '202612170001_create_booking_inventory.js' });
    for (const table of ['users', 'auth_action_tokens', 'refresh_sessions', 'core_payment_sessions', 'payment_webhook_events', 'tickets', 'checkin_idempotency_keys', 'notification_outbox', 'booking_combos', 'payment_creation_keys', 'booking_lookup_tokens', 'booking_cancel_idempotency', 'bookings', 'booking_seats', 'showtime_seats', 'hold_idempotency_keys']) {
      assert.equal(await db.schema.hasTable(table), false, table);
    }
    assert.equal((await db('showtimes')).length, catalogCounts.showtimes);
    await db.migrate.latest();
    assert.equal(await db.schema.hasTable('bookings'), true);
    assert.equal(await db.schema.hasTable('users'), true);
    assert.equal(await db.schema.hasTable('tickets'), true);
    assert.equal((await db('bookings').columnInfo()).guest_token_hash.nullable, true);
    assert.equal((await db('users').columnInfo()).password_hash.nullable, true);
    assert.equal(await db.raw("select 1 from pg_constraint where conname = 'users_password_requires_verified_email' and connamespace = current_schema()::regnamespace").then(({ rows }) => rows.length), 1);
    assert.equal(await db.raw("select 1 from pg_constraint where conname = 'auth_action_tokens_purpose_check' and connamespace = current_schema()::regnamespace and pg_get_constraintdef(oid) like '%set_password%'").then(({ rows }) => rows.length), 1);
    assert.equal(await db.raw("select 1 from pg_constraint where conname = 'showtimes_no_overlapping_active_times' and connamespace = current_schema()::regnamespace").then(({ rows }) => rows.length), 1);
  });

  await t.test('serves seat maps, atomic holds and replays over HTTP', (apiTest) =>
    checkBookingApi(apiTest, db, url.href));

  await t.test('serves the public showtime list and cinema management API', async (apiTest) => {
    const showtimeUrl = new URL(url);
    showtimeUrl.searchParams.set('options', `${url.searchParams.get('options')} -c TimeZone=Pacific/Auckland`);
    const secret = randomBytes(32).toString('hex');
    const api = await startApi(apiTest, showtimeUrl.href, 'America/Los_Angeles', randomBytes(32).toString('hex'), secret);
    await checkShowtimes(apiTest, db, api, assertApiError);
    await apiTest.test('manages cinemas without losing history', (cinemaTest) =>
      checkCinemas(cinemaTest, db, api, secret, assertApiError));
  });

  await t.test('rolls the catalog back', async () => {
    await db.migrate.rollback(undefined, true);
    for (const table of Object.keys(catalogCounts)) {
      assert.equal(await db.schema.hasTable(table), false, table);
    }
  });
});
