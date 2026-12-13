import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createApp } from '../src/app.js';
import { BookingError } from '../src/booking-service.js';

const showtimeId = '5db5b71b-e7bd-4708-a970-000000000020';
const seatId = '5db5b71b-e7bd-4708-a970-000000000010';
const key = '8b04a1bc-af8f-4f20-86c4-542c4f910001';

async function start(t, options) {
  const server = createApp(options).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  return `http://127.0.0.1:${server.address().port}/api/v1`;
}

function hold(base, { body = { showtimeId, seatIds: [seatId] }, headers = {} } = {}) {
  return fetch(`${base}/bookings/holds`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key, ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function assertError(response, status, code) {
  assert.equal(response.status, status);
  const { error, requestId } = await response.json();
  assert.equal(error.code, code);
  assert.ok(requestId);
}

test('default booking service returns 501', async (t) => {
  const base = await start(t);
  await assertError(await fetch(`${base}/showtimes/${showtimeId}/seats`), 501, 'NOT_IMPLEMENTED');
  await assertError(await hold(base), 501, 'NOT_IMPLEMENTED');
});

test('routes pass validated input to the booking service', async (t) => {
  const calls = [];
  const base = await start(t, {
    bookings: {
      getSeatMap: async (_db, input) => (calls.push(input), { seats: [] }),
      createHold: async (_db, input) => (calls.push(input), { booking: {} }),
    },
  });
  const map = await fetch(`${base}/showtimes/${showtimeId.toUpperCase()}/seats`);
  assert.equal(map.status, 200);
  assert.equal(map.headers.get('cache-control'), 'no-store');
  assert.equal((await hold(base)).status, 201);
  assert.deepEqual(calls, [{ showtimeId }, { showtimeId, seatIds: [seatId], idempotencyKey: key }]);
});

test('invalid requests do not reach the booking service', async (t) => {
  const base = await start(t, { bookings: { getSeatMap: assert.fail, createHold: assert.fail } });
  await assertError(await fetch(`${base}/showtimes/abc/seats`), 400, 'BAD_REQUEST');
  await assertError(await hold(base, { headers: { 'Idempotency-Key': 'abc' } }), 400, 'BAD_REQUEST');
  await assertError(await hold(base, { body: '{' }), 400, 'BAD_REQUEST');
  await assertError(await hold(base, { headers: { Authorization: 'Bearer x' } }), 401, 'UNAUTHENTICATED');
  await assertError(await hold(base, { headers: { 'Content-Type': 'text/plain' } }), 415, 'UNSUPPORTED_MEDIA_TYPE');
  for (const seatIds of [[], [seatId, seatId.toUpperCase()], Array(9).fill(seatId), ['abc']]) {
    await assertError(await hold(base, { body: { showtimeId, seatIds } }), 422, 'VALIDATION_ERROR');
  }
  await assertError(await hold(base, { body: { showtimeId, seatIds: [seatId], price: 0 } }), 422, 'VALIDATION_ERROR');
});

test('booking errors are mapped and holds are rate limited', async (t) => {
  const base = await start(t, {
    bookings: { createHold: async () => { throw new BookingError('SEAT_UNAVAILABLE', 'Taken.'); } },
  });
  for (let i = 0; i < 10; i += 1) await assertError(await hold(base), 409, 'SEAT_UNAVAILABLE');
  const limited = await hold(base);
  assert.ok(limited.headers.get('retry-after'));
  await assertError(limited, 429, 'RATE_LIMITED');
});

test('requests with invalid bodies count toward the hold limit', async (t) => {
  const base = await start(t);
  for (let i = 0; i < 10; i += 1) await assertError(await hold(base, { body: '{' }), 400, 'BAD_REQUEST');
  await assertError(await hold(base, { body: '{' }), 429, 'RATE_LIMITED');
});
