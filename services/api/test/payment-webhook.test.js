import { createHmac, randomUUID } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';

const secret = 'payment-webhook-test-secret-with-32-bytes';
const bookingId = '7ea820de-4ddd-4b9a-b276-9114b202ee01';
const sessionId = '7ea820de-4ddd-4b9a-b276-9114b202ee02';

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

function setup() {
  return request(createApp({ authService: {}, paymentWebhookSecret: secret, allowedOrigins: new Set() }));
}

describe('payment webhook validation', () => {
  it('rejects a modified callback signature with 401', async () => {
    const api = setup();
    const event = { eventId: randomUUID(), paymentSessionId: sessionId, bookingId, status: 'succeeded', amount: 80_000, currency: 'VND', occurredAt: new Date().toISOString() };
    const signed = signedHeaders(event);
    signed.headers['X-Signature'] = '0'.repeat(64);
    const response = await api.post('/api/v1/internal/v1/payments/webhook').set(signed.headers).send(signed.rawBody);
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('INVALID_WEBHOOK_SIGNATURE');
  });

  it('rejects an old callback timestamp with 401', async () => {
    const api = setup();
    const event = { eventId: randomUUID() };
    const signed = signedHeaders(event, { timestamp: String(Math.floor(Date.now() / 1000) - 301) });
    const response = await api.post('/api/v1/internal/v1/payments/webhook').set(signed.headers).send(signed.rawBody);
    expect(response.status).toBe(401);
  });

  it('requires the event header to match the signed body', async () => {
    const api = setup();
    const event = { eventId: randomUUID() };
    const signed = signedHeaders(event, { eventId: randomUUID() });
    const response = await api.post('/api/v1/internal/v1/payments/webhook').set(signed.headers).send(signed.rawBody);
    expect(response.status).toBe(401);
  });

  it('validates webhook payload after its signature before reaching database processing', async () => {
    const api = setup();
    const event = { eventId: randomUUID() };
    const signed = signedHeaders(event);
    const response = await api.post('/api/v1/internal/v1/payments/webhook').set(signed.headers).send(signed.rawBody);
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('BAD_REQUEST');
  });
});
