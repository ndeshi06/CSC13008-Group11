import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { callInternalService } from '../src/internal/service-client.js';

const { privateKey } = generateKeyPairSync('ed25519');
const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' });
const apiKey = 'payment-service-test-key-at-least-32-bytes';

const config = {
  baseUrl: 'http://payment:3001',
  path: '/internal/v1/payments',
  audience: 'payment',
  scope: 'payments:write',
  apiKey,
  privateKey: privatePem,
  idempotencyKey: 'payment-event-test-001',
  timeoutMs: 100,
  body: { bookingId: 'booking-001' },
};

function response(status, payload = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: vi.fn().mockResolvedValue(payload),
  };
}

describe('internal service client', () => {
  it('retries after HTTP 503 and succeeds when the service recovers', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(response(503))
      .mockResolvedValueOnce(response(200, { status: 'paid' }));

    const result = await callInternalService({ ...config, fetchImpl });

    expect(result).toEqual({ status: 'paid' });
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    const firstHeaders = fetchImpl.mock.calls[0][1].headers;
    const secondHeaders = fetchImpl.mock.calls[1][1].headers;

    expect(firstHeaders['Idempotency-Key']).toBe(config.idempotencyKey);
    expect(secondHeaders['Idempotency-Key']).toBe(config.idempotencyKey);
    expect(firstHeaders['Idempotency-Key']).toBe(secondHeaders['Idempotency-Key']);
  });

  it('retries after a timeout and succeeds when the service responds', async () => {
    const fetchImpl = vi.fn()
      .mockRejectedValueOnce(new DOMException('Request timed out', 'TimeoutError'))
      .mockResolvedValueOnce(response(200, { status: 'paid' }));

    const result = await callInternalService({ ...config, fetchImpl });

    expect(result).toEqual({ status: 'paid' });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('stops after three failed attempts', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(response(503));

    await expect(
      callInternalService({ ...config, fetchImpl }),
    ).rejects.toMatchObject({
      status: 503,
    });

    expect(fetchImpl).toHaveBeenCalledTimes(3);

    for (const [, options] of fetchImpl.mock.calls) {
      expect(options.headers['Idempotency-Key']).toBe(config.idempotencyKey);
    }
  });

  it('does not retry when the service returns HTTP 4xx', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      response(400, { error: 'Invalid request' }),
    );

    await expect(
      callInternalService({ ...config, fetchImpl }),
    ).rejects.toMatchObject({
      status: 400,
      payload: { error: 'Invalid request' },
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});