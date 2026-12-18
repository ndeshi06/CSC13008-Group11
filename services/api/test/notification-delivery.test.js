import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createAuthActionDelivery } from '../src/internal/notification-outbox.js';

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
});
