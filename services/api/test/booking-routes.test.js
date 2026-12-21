import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { BookingError } from '../src/booking-service.js';

const showtimeId = '5db5b71b-e7bd-4708-a970-000000000020';
const seatId = '5db5b71b-e7bd-4708-a970-000000000010';
const idempotencyKey = '8b04a1bc-af8f-4f20-86c4-542c4f910001';

function makeApi(bookings) {
  return request(createApp({ bookings }));
}

function hold(api, {
  body = { showtimeId, seatIds: [seatId] },
  headers = {},
} = {}) {
  const call = api
    .post('/api/v1/bookings/holds')
    .set('Idempotency-Key', idempotencyKey)
    .set(headers);

  if (typeof body === 'string' || Buffer.isBuffer(body)) {
    return call.set('Content-Type', 'application/json').send(body);
  }
  return call.send(body);
}

function expectError(response, status, code) {
  expect(response.status).toBe(status);
  expect(response.body.error.code).toBe(code);
  expect(response.body.requestId).toBeTruthy();
  expect(response.headers['x-request-id']).toBe(response.body.requestId);
}

describe('seat map and hold routes', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('returns 503 for booking requests when the database is not configured', async () => {
    const api = makeApi();

    expectError(await api.get(`/api/v1/showtimes/${showtimeId}/seats`), 503, 'SERVICE_UNAVAILABLE');
    expectError(await hold(api), 503, 'SERVICE_UNAVAILABLE');
  });

  it('normalizes UUIDs and forwards validated input to the booking service', async () => {
    const calls = [];
    const bookings = {
      getSeatMap: vi.fn(async (_db, input) => (calls.push(input), { showtimeId, seats: [] })),
      createHold: vi.fn(async (_db, input) => (calls.push(input), { booking: { id: 'booking-id' } })),
    };
    const api = makeApi(bookings);

    const map = await api.get(`/api/v1/showtimes/${showtimeId.toUpperCase()}/seats`);
    expect(map.status).toBe(200);
    expect(map.headers['cache-control']).toBe('no-store');

    const result = await hold(api);
    expect(result.status).toBe(201);
    expect(calls).toEqual([
      { showtimeId },
      { showtimeId, seatIds: [seatId], idempotencyKey },
    ]);
  });

  it('rejects invalid requests before calling the booking service', async () => {
    const bookings = {
      getSeatMap: vi.fn(),
      createHold: vi.fn(),
    };
    const api = makeApi(bookings);

    expectError(await api.get('/api/v1/showtimes/not-a-uuid/seats'), 400, 'BAD_REQUEST');
    expectError(await hold(api, { headers: { 'Idempotency-Key': 'not-a-uuid' } }), 400, 'BAD_REQUEST');
    expectError(await hold(api, { body: '{' }), 400, 'BAD_REQUEST');
    expectError(await hold(api, { headers: { Authorization: 'Bearer unsupported-token' } }), 401, 'UNAUTHENTICATED');
    expectError(
      await api.post('/api/v1/bookings/holds')
        .set('Content-Type', 'text/plain')
        .set('Idempotency-Key', idempotencyKey)
        .send('not-json'),
      415,
      'UNSUPPORTED_MEDIA_TYPE',
    );

    for (const seatIds of [[], [seatId, seatId.toUpperCase()], Array(9).fill(seatId), ['not-a-uuid']]) {
      expectError(await hold(api, { body: { showtimeId, seatIds } }), 422, 'VALIDATION_ERROR');
    }
    expectError(
      await hold(api, { body: { showtimeId, seatIds: [seatId], unexpected: true } }),
      422,
      'VALIDATION_ERROR',
    );
    expect(bookings.getSeatMap).not.toHaveBeenCalled();
    expect(bookings.createHold).not.toHaveBeenCalled();
  });

  it('allows holds from the configured frontend on port 5174 and rejects unlisted origins', async () => {
    const origin = 'http://127.0.0.1:5174';
    vi.stubEnv('PUBLIC_APP_URL', origin);
    vi.stubEnv('CORS_ORIGINS', '');
    const createHold = vi.fn().mockResolvedValue({ booking: { id: 'booking-id' } });
    const api = makeApi({ createHold });

    const preflight = await api.options('/api/v1/bookings/holds')
      .set('Origin', origin)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type,idempotency-key');
    expect(preflight.status).toBe(204);
    expect(preflight.headers['access-control-allow-origin']).toBe(origin);

    const result = await hold(api, { headers: { Origin: origin } });
    expect(result.status).toBe(201);
    expect(result.headers['access-control-allow-origin']).toBe(origin);
    expectError(await hold(api, { headers: { Origin: 'http://127.0.0.1:5175' } }), 403, 'ORIGIN_NOT_ALLOWED');
    expect(createHold).toHaveBeenCalledTimes(1);
  });

  it('maps booking service errors to the documented HTTP statuses', async () => {
    const cases = [
      ['NOT_FOUND', 404],
      ['SEAT_UNAVAILABLE', 409],
      ['HOLD_EXPIRED', 409],
      ['IDEMPOTENCY_CONFLICT', 409],
      ['INVALID_SEAT_SELECTION', 422],
      ['SERVICE_UNAVAILABLE', 503],
    ];

    for (const [code, status] of cases) {
      const api = makeApi({
        getSeatMap: async () => { throw new BookingError(code, 'Booking error.'); },
        createHold: async () => { throw new BookingError(code, 'Booking error.'); },
      });

      const map = await api.get(`/api/v1/showtimes/${showtimeId}/seats`);
      expectError(map, status, code);
      expect(map.headers['cache-control']).toBe('no-store');
      expectError(await hold(api), status, code);
    }
  });

  it('returns 413 for a request body larger than the configured limit', async () => {
    const api = makeApi({ createHold: vi.fn() });
    const oversizedBody = Buffer.from(`{"padding":"${'x'.repeat(100 * 1024)}"}`);

    expectError(await hold(api, { body: oversizedBody }), 413, 'PAYLOAD_TOO_LARGE');
  });

  it('applies the hold rate limit and returns Retry-After', async () => {
    const api = makeApi({
      createHold: async () => { throw new BookingError('SEAT_UNAVAILABLE', 'Taken.'); },
    });

    for (let attempt = 0; attempt < 10; attempt += 1) {
      expectError(await hold(api), 409, 'SEAT_UNAVAILABLE');
    }
    const limited = await hold(api);
    expect(limited.headers['retry-after']).toBeTruthy();
    expectError(limited, 429, 'RATE_LIMITED');
  });

  it('applies the booking lookup rate limit with the standard error response', async () => {
    const api = makeApi();
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const response = await api.post('/api/v1/bookings/lookup').send({});
      expectError(response, 422, 'VALIDATION_ERROR');
    }
    expectError(await api.post('/api/v1/bookings/lookup').send({}), 429, 'RATE_LIMITED');
  });

  it('counts malformed bodies against the hold rate limit', async () => {
    const api = makeApi();

    for (let attempt = 0; attempt < 10; attempt += 1) {
      expectError(await hold(api, { body: '{' }), 400, 'BAD_REQUEST');
    }
    expectError(await hold(api, { body: '{' }), 429, 'RATE_LIMITED');
  });
});
