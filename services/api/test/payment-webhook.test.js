import { createHash, createHmac, randomUUID } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { createTicketQrPayload } from '../src/management/ticket-security.js';

const secret = 'payment-webhook-test-secret-with-32-bytes';
const ticketSecret = 'payment-webhook-ticket-secret-with-32-bytes';
const bookingId = '7ea820de-4ddd-4b9a-b276-9114b202ee01';
const sessionId = '7ea820de-4ddd-4b9a-b276-9114b202ee02';
const seatId = '7ea820de-4ddd-4b9a-b276-9114b202ee03';

function signedHeaders(body, { timestamp = String(Math.floor(Date.now() / 1000)), eventId = body.eventId } = {}) {
  const rawBody = JSON.stringify(body);
  return {
    rawBody,
    headers: {
      'Content-Type': 'application/json', 'X-Event-Id': eventId, 'X-Timestamp': timestamp,
      'X-Signature': createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex'),
    },
  };
}

function fakeDatabase(queries = {}) {
  const queues = new Map(Object.entries(queries).map(([table, configs]) => [table, [...configs]]));
  const calls = [];
  const db = vi.fn((table) => {
    const config = queues.get(table)?.shift() ?? {};
    let wantsFirst = false;
    let inserted = [];
    const query = {};
    for (const method of ['join', 'where', 'whereIn', 'whereNot', 'whereNotIn', 'whereNull', 'whereNotNull', 'forUpdate', 'orderBy', 'select', 'onConflict']) {
      query[method] = vi.fn(() => query);
    }
    query.first = vi.fn(() => { wantsFirst = true; return query; });
    query.update = vi.fn(() => Promise.resolve(config.updateCount ?? 1));
    query.pluck = vi.fn(() => Promise.resolve(config.pluck ?? []));
    query.insert = vi.fn((values) => { inserted = Array.isArray(values) ? values : [values]; return query; });
    query.ignore = vi.fn(() => query);
    query.then = (resolve, reject) => Promise.resolve(wantsFirst ? config.firstValue ?? null : config.rows ?? inserted)
      .then(resolve, reject);
    calls.push({ table, query });
    return query;
  });
  db.raw = vi.fn((sql) => sql);
  db.transaction = vi.fn((callback) => callback(db));
  return { db, calls };
}

function setup(queries = {}) {
  const app = createApp({
    authService: {}, paymentWebhookSecret: secret, ticketQrSecret: ticketSecret, allowedOrigins: new Set(),
  });
  const { db, calls } = fakeDatabase(queries);
  app.locals.db = db;
  return { api: request(app), db, calls };
}

describe('payment webhook validation', () => {
  it('rejects a modified callback signature with 401', async () => {
    const { api } = setup();
    const event = { eventId: randomUUID(), paymentSessionId: sessionId, bookingId, status: 'succeeded', amount: 80_000, currency: 'VND', occurredAt: new Date().toISOString() };
    const signed = signedHeaders(event);
    signed.headers['X-Signature'] = '0'.repeat(64);
    const response = await api.post('/api/v1/internal/v1/payments/webhook').set(signed.headers).send(signed.rawBody);
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('INVALID_WEBHOOK_SIGNATURE');
  });

  it('rejects an old callback timestamp with 401', async () => {
    const { api } = setup();
    const event = { eventId: randomUUID() };
    const signed = signedHeaders(event, { timestamp: String(Math.floor(Date.now() / 1000) - 301) });
    const response = await api.post('/api/v1/internal/v1/payments/webhook').set(signed.headers).send(signed.rawBody);
    expect(response.status).toBe(401);
  });

  it('requires the event header to match the signed body', async () => {
    const { api } = setup();
    const event = { eventId: randomUUID() };
    const signed = signedHeaders(event, { eventId: randomUUID() });
    const response = await api.post('/api/v1/internal/v1/payments/webhook').set(signed.headers).send(signed.rawBody);
    expect(response.status).toBe(401);
  });

  it('validates webhook payload after its signature before reaching database processing', async () => {
    const { api } = setup();
    const event = { eventId: randomUUID() };
    const signed = signedHeaders(event);
    const response = await api.post('/api/v1/internal/v1/payments/webhook').set(signed.headers).send(signed.rawBody);
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('BAD_REQUEST');
  });

  it('confirms a matching payment, creates one signed ticket per seat, and queues notification', async () => {
    const { api, calls } = setup({
      payment_webhook_events: [{ firstValue: null }, {}],
      'core_payment_sessions as ps': [{ firstValue: { booking_id: bookingId, showtime_id: '7ea820de-4ddd-4b9a-b276-9114b202ee04' } }],
      core_payment_sessions: [{ firstValue: {
        id: sessionId, booking_id: bookingId, amount: 85_000, currency: 'VND', status: 'pending',
      } }, {}],
      bookings: [{ firstValue: {
        id: bookingId, status: 'pending_payment', expires_at: new Date(Date.now() + 120_000),
      } }, {}],
      booking_seats: [{ pluck: [seatId] }],
      tickets: [{ pluck: [] }, {}],
      notification_outbox: [{}],
    });
    const event = {
      eventId: randomUUID(), paymentSessionId: sessionId, bookingId,
      status: 'succeeded', amount: 85_000, currency: 'VND', occurredAt: new Date().toISOString(),
    };
    const signed = signedHeaders(event);

    const response = await api.post('/api/v1/internal/v1/payments/webhook').set(signed.headers).send(signed.rawBody);

    expect(response.status).toBe(204);
    expect(calls.find(({ table, query }) => table === 'bookings' && query.update.mock.calls.length)
      .query.update).toHaveBeenCalledWith({ status: 'confirmed' });
    const insertedTickets = calls.find(({ table, query }) => table === 'tickets' && query.insert.mock.calls.length)
      .query.insert.mock.calls[0][0];
    expect(insertedTickets).toHaveLength(1);
    expect(insertedTickets[0]).toMatchObject({ booking_id: bookingId, seat_id: seatId });
    expect(insertedTickets[0].qr_payload_hash).toEqual(createHash('sha256')
      .update(createTicketQrPayload(insertedTickets[0].id, ticketSecret)).digest());
    expect(calls.find(({ table, query }) => table === 'notification_outbox' && query.insert.mock.calls.length).query.insert).toHaveBeenCalledWith({
      event_id: expect.any(String), booking_id: bookingId, event_type: 'booking-confirmed',
    });
  });

  it('applies a failed payment to the session and restores an unexpired booking hold', async () => {
    const { api, calls } = setup({
      payment_webhook_events: [{ firstValue: null }, {}],
      'core_payment_sessions as ps': [{ firstValue: { booking_id: bookingId, showtime_id: '7ea820de-4ddd-4b9a-b276-9114b202ee04' } }],
      core_payment_sessions: [{ firstValue: {
        id: sessionId, booking_id: bookingId, amount: 85_000, currency: 'VND', status: 'pending',
      } }, {}],
      bookings: [{ firstValue: {
        id: bookingId, status: 'pending_payment', expires_at: new Date(Date.now() + 120_000),
      } }, {}],
    });
    const event = {
      eventId: randomUUID(), paymentSessionId: sessionId, bookingId,
      status: 'failed', amount: 85_000, currency: 'VND', occurredAt: new Date().toISOString(),
    };
    const signed = signedHeaders(event);

    const response = await api.post('/api/v1/internal/v1/payments/webhook').set(signed.headers).send(signed.rawBody);

    expect(response.status).toBe(204);
    expect(calls.find(({ table, query }) => table === 'core_payment_sessions' && query.update.mock.calls.length).query.update)
      .toHaveBeenCalledWith(expect.objectContaining({ status: 'failed', updated_at: expect.any(Date) }));
    expect(calls.find(({ table, query }) => table === 'bookings' && query.update.mock.calls.length).query.update)
      .toHaveBeenCalledWith({ status: 'held' });
  });

  it('expires a late successful payment and releases the held seats', async () => {
    const { api, calls } = setup({
      payment_webhook_events: [{ firstValue: null }, {}],
      'core_payment_sessions as ps': [{ firstValue: { booking_id: bookingId, showtime_id: '7ea820de-4ddd-4b9a-b276-9114b202ee04' } }],
      core_payment_sessions: [{ firstValue: {
        id: sessionId, booking_id: bookingId, amount: 85_000, currency: 'VND', status: 'pending',
      } }, {}],
      bookings: [{ firstValue: {
        id: bookingId, status: 'pending_payment', expires_at: new Date(Date.now() - 1_000),
      } }, {}],
      showtimes: [{ firstValue: { id: '7ea820de-4ddd-4b9a-b276-9114b202ee04', status: 'on_sale' } }],
      showtime_seats: [{}],
    });
    const event = {
      eventId: randomUUID(), paymentSessionId: sessionId, bookingId,
      status: 'succeeded', amount: 85_000, currency: 'VND', occurredAt: new Date().toISOString(),
    };
    const signed = signedHeaders(event);

    const response = await api.post('/api/v1/internal/v1/payments/webhook').set(signed.headers).send(signed.rawBody);

    expect(response.status).toBe(204);
    expect(calls.find(({ table, query }) => table === 'core_payment_sessions' && query.update.mock.calls.length).query.update)
      .toHaveBeenCalledWith(expect.objectContaining({ status: 'expired' }));
    expect(calls.find(({ table, query }) => table === 'bookings' && query.update.mock.calls.length).query.update)
      .toHaveBeenCalledWith({ status: 'expired' });
    expect(calls.find(({ table }) => table === 'showtime_seats').query.update)
      .toHaveBeenCalledWith({ booking_id: null });
  });

  it('does not revive a failed booking after its showtime was cancelled', async () => {
    const { api, calls } = setup({
      payment_webhook_events: [{ firstValue: null }, {}],
      'core_payment_sessions as ps': [{ firstValue: { booking_id: bookingId, showtime_id: '7ea820de-4ddd-4b9a-b276-9114b202ee04' } }],
      showtimes: [{ firstValue: { id: '7ea820de-4ddd-4b9a-b276-9114b202ee04', status: 'cancelled' } }],
      bookings: [{ firstValue: { id: bookingId, status: 'pending_payment', expires_at: new Date(Date.now() + 120_000) } }, {}],
      core_payment_sessions: [{ firstValue: { id: sessionId, booking_id: bookingId, amount: 85_000, currency: 'VND', status: 'pending' } }, {}],
      showtime_seats: [{}],
    });
    const event = {
      eventId: randomUUID(), paymentSessionId: sessionId, bookingId,
      status: 'failed', amount: 85_000, currency: 'VND', occurredAt: new Date().toISOString(),
    };
    const signed = signedHeaders(event);
    const response = await api.post('/api/v1/internal/v1/payments/webhook').set(signed.headers).send(signed.rawBody);
    expect(response.status).toBe(204);
    expect(calls.find(({ table, query }) => table === 'bookings' && query.update.mock.calls.length).query.update)
      .toHaveBeenCalledWith({ status: 'expired' });
    expect(calls.find(({ table }) => table === 'showtime_seats').query.update).toHaveBeenCalledWith({ booking_id: null });
    expect(calls.some(({ table }) => table === 'tickets')).toBe(false);
  });

  it('replays an identical event once and rejects a reused event ID with a different payload', async () => {
    const event = {
      eventId: randomUUID(), paymentSessionId: sessionId, bookingId,
      status: 'failed', amount: 85_000, currency: 'VND', occurredAt: new Date().toISOString(),
    };
    const signed = signedHeaders(event);
    const payloadHash = createHash('sha256').update(signed.rawBody).digest();
    const replay = setup({ payment_webhook_events: [{ firstValue: { payload_hash: payloadHash } }] });
    const replayResponse = await replay.api.post('/api/v1/internal/v1/payments/webhook')
      .set(signed.headers).send(signed.rawBody);
    expect(replayResponse.status).toBe(204);
    expect(replay.db).toHaveBeenCalledTimes(1);

    const conflict = setup({ payment_webhook_events: [{ firstValue: { payload_hash: Buffer.alloc(32) } }] });
    const conflictResponse = await conflict.api.post('/api/v1/internal/v1/payments/webhook')
      .set(signed.headers).send(signed.rawBody);
    expect(conflictResponse.status).toBe(409);
    expect(conflictResponse.body.error.code).toBe('EVENT_ID_CONFLICT');
    expect(conflict.db).toHaveBeenCalledTimes(1);
  });
  it('does not duplicate tickets or notifications when a terminal payment receives a new event ID', async () => {
    const event = {
      eventId: randomUUID(),
      paymentSessionId: sessionId,
      bookingId,
      status: 'succeeded',
      amount: 85_000,
      currency: 'VND',
      occurredAt: new Date().toISOString(),
    };

    const replay = setup({
      payment_webhook_events: [{ firstValue: null }, {}],
      'core_payment_sessions as ps': [{
        firstValue: {
          booking_id: bookingId,
          showtime_id: '7ea820de-4ddd-4b9a-b276-9114b202ee04',
        },
      }],
      showtimes: [{
        firstValue: {
          id: '7ea820de-4ddd-4b9a-b276-9114b202ee04',
          status: 'on_sale',
        },
      }],
      bookings: [{
        firstValue: {
          id: bookingId,
          status: 'confirmed',
          expires_at: new Date(Date.now() + 120_000),
        },
      }],
      core_payment_sessions: [{
        firstValue: {
          id: sessionId,
          booking_id: bookingId,
          amount: 85_000,
          currency: 'VND',
          status: 'succeeded',
        },
      }],
    });

    const signed = signedHeaders(event);

    const response = await replay.api
      .post('/api/v1/internal/v1/payments/webhook')
      .set(signed.headers)
      .send(signed.rawBody);

    expect(response.status).toBe(204);

    expect(replay.calls.some(({ table }) => table === 'tickets')).toBe(false);
    expect(replay.calls.some(({ table }) => table === 'notification_outbox')).toBe(false);

    expect(
      replay.calls.some(({ table, query }) =>
        table === 'core_payment_sessions' && query.update.mock.calls.length > 0,
      ),
    ).toBe(false);

    expect(
      replay.calls.find(({ table, query }) =>
        table === 'payment_webhook_events' && query.insert.mock.calls.length > 0,
      ).query.insert,
    ).toHaveBeenCalled();
  });

  it('rejects a new successful event after the payment has already failed', async () => {
    const event = {
      eventId: randomUUID(),
      paymentSessionId: sessionId,
      bookingId,
      status: 'succeeded',
      amount: 85_000,
      currency: 'VND',
      occurredAt: new Date().toISOString(),
    };

    const conflict = setup({
      payment_webhook_events: [{ firstValue: null }],
      'core_payment_sessions as ps': [{
        firstValue: {
          booking_id: bookingId,
          showtime_id: '7ea820de-4ddd-4b9a-b276-9114b202ee04',
        },
      }],
      showtimes: [{
        firstValue: {
          id: '7ea820de-4ddd-4b9a-b276-9114b202ee04',
          status: 'on_sale',
        },
      }],
      bookings: [{
        firstValue: {
          id: bookingId,
          status: 'held',
          expires_at: new Date(Date.now() + 120_000),
        },
      }],
      core_payment_sessions: [{
        firstValue: {
          id: sessionId,
          booking_id: bookingId,
          amount: 85_000,
          currency: 'VND',
          status: 'failed',
        },
      }],
    });

    const signed = signedHeaders(event);

    const response = await conflict.api
      .post('/api/v1/internal/v1/payments/webhook')
      .set(signed.headers)
      .send(signed.rawBody);

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('PAYMENT_STATE_CONFLICT');

    expect(conflict.calls.some(({ table }) => table === 'tickets')).toBe(false);
    expect(conflict.calls.some(({ table }) => table === 'notification_outbox')).toBe(false);
  });

  it.each([
    ['failed', -1_000],
    ['expired', 120_000],
  ])('releases seats or restores the hold for a %s event', async (status, offset) => {
    const { api, calls } = setup({
      payment_webhook_events: [{ firstValue: null }, {}],
      'core_payment_sessions as ps': [{ firstValue: { booking_id: bookingId, showtime_id: '7ea820de-4ddd-4b9a-b276-9114b202ee04' } }],
      core_payment_sessions: [{ firstValue: {
        id: sessionId, booking_id: bookingId, amount: 85_000, currency: 'VND', status: 'pending',
      } }, {}],
      bookings: [{ firstValue: {
        id: bookingId, status: 'pending_payment', expires_at: new Date(Date.now() + offset),
      } }, {}],
    });
    const signed = signedHeaders({
      eventId: randomUUID(), paymentSessionId: sessionId, bookingId,
      status, amount: 85_000, currency: 'VND', occurredAt: new Date().toISOString(),
    });

    const response = await api.post('/api/v1/internal/v1/payments/webhook').set(signed.headers).send(signed.rawBody);

    expect(response.status).toBe(204);
    expect(calls.find(({ table, query }) => table === 'bookings' && query.update.mock.calls.length).query.update)
      .toHaveBeenCalledWith({ status: offset < 0 ? 'expired' : 'held' });
  });
});
