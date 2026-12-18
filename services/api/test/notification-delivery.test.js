import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createAuthActionDelivery, createNotificationOutboxWorker } from '../src/internal/notification-outbox.js';

describe('auth notification delivery', () => {
  it('sends a deduplicated template event with a configured same-origin action link', async () => {
    const { privateKey } = generateKeyPairSync('ed25519');
    let sent;
    const fetchImpl = vi.fn(async (url, init) => {
      sent = { url: String(url), ...init, body: JSON.parse(init.body) };
      return { ok: true, status: 202, json: async () => ({ id: 'notification-id', status: 'queued' }) };
    });
    const deliver = createAuthActionDelivery({ env: {
      PUBLIC_APP_URL: 'https://cinema.example.test/base', NOTIFICATION_SERVICE_URL: 'http://notification:3002',
      NOTIFICATION_SERVICE_API_KEY: 'n'.repeat(32), CORE_SERVICE_PRIVATE_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    }, fetchImpl });
    await deliver({
      template: 'verify-email', token: 'opaque-action-token', expiresAt: new Date('2026-12-20T12:00:00Z'),
      user: { email: 'customer@example.test' },
    });
    expect(sent.url).toBe('http://notification:3002/internal/v1/notifications');
    expect(sent.headers['X-API-Key']).toBe('n'.repeat(32));
    expect(sent.headers['Idempotency-Key']).toBe(sent.body.eventId);
    expect(sent.body.recipientEmail).toBe('customer@example.test');
    expect(new URL(sent.body.data.actionUrl).origin).toBe('https://cinema.example.test');
    expect(new URL(sent.body.data.actionUrl).searchParams.get('token')).toBe('opaque-action-token');
  });

  it('keeps a failed booking notification queued with a later retry time', async () => {
    const { privateKey } = generateKeyPairSync('ed25519');
    const outboxItem = {
      event_id: 'outbox-event-1', booking_id: 'booking-1', attempt_count: 0,
    };
    const outboxUpdates = [];
    let outboxReads = 0;
    const booking = { booking_code: 'CINEMA123', customer_email: 'customer@example.test' };
    const ticket = { id: '7ea820de-4ddd-4b9a-b276-9114b202ee04', seat_id: 'seat-1' };
    const seat = { id: 'seat-1', row_label: 'A', seat_number: 3 };
    const db = vi.fn((table) => {
      const query = {};
      for (const method of ['where', 'whereIn', 'whereNot', 'orderBy', 'forUpdate', 'skipLocked', 'select']) {
        query[method] = vi.fn(() => query);
      }
      query.first = vi.fn(() => query);
      query.update = vi.fn((values) => {
        if (table === 'notification_outbox') outboxUpdates.push(values);
        return Promise.resolve(1);
      });
      query.then = (resolve, reject) => {
        let result = [];
        if (table === 'notification_outbox' && outboxReads++ === 0) result = outboxItem;
        if (table === 'bookings') result = booking;
        if (table === 'tickets') result = [ticket];
        if (table === 'seats') result = [seat];
        return Promise.resolve(result).then(resolve, reject);
      };
      return query;
    });
    db.transaction = vi.fn((callback) => callback(db));
    const fetchImpl = vi.fn(async () => ({ ok: false, status: 503, json: async () => ({ error: 'temporarily unavailable' }) }));
    const worker = createNotificationOutboxWorker({
      db, fetchImpl, ticketQrSecret: 'notification-worker-ticket-secret-at-least-32-bytes', env: {
        NOTIFICATION_SERVICE_URL: 'http://notification:3002', NOTIFICATION_SERVICE_API_KEY: 'n'.repeat(32),
        CORE_SERVICE_PRIVATE_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }),
      },
    });

    await expect(worker()).resolves.toBe(true);

    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(outboxUpdates).toHaveLength(1);
    expect(outboxUpdates[0]).toMatchObject({ status: 'failed', attempt_count: 1, last_attempt_at: expect.any(Date) });
    expect(outboxUpdates[0].available_at.getTime()).toBeGreaterThan(Date.now());
  });
});
