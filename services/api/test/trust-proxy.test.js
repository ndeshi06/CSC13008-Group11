import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';

const jwtSecret = 'test-secret-with-at-least-thirty-two-bytes';
const clientA = '203.0.113.10, 198.51.100.20, 192.0.2.30, 10.0.0.40';
const clientB = '203.0.113.11, 198.51.100.20, 192.0.2.30, 10.0.0.40';

function makeApi() {
  return request(createApp({
    authService: {},
    deliverAuthAction: vi.fn(),
    allowedOrigins: new Set(['http://localhost:5173']),
    jwtSecret,
  }));
}

describe('reverse proxy client IP handling', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('keeps Express trust proxy disabled when TRUST_PROXY_HOPS is unset', () => {
    vi.stubEnv('TRUST_PROXY_HOPS', '');
    const app = createApp({
      authService: {},
      deliverAuthAction: vi.fn(),
      allowedOrigins: new Set(['http://localhost:5173']),
      jwtSecret,
    });
    expect(app.get('trust proxy')).toBe(false);
  });

  it('ignores malformed or out-of-range TRUST_PROXY_HOPS values', () => {
    for (const value of ['4hops', '0', '-1', '11']) {
      vi.stubEnv('TRUST_PROXY_HOPS', value);
      const app = createApp({
        authService: {},
        deliverAuthAction: vi.fn(),
        allowedOrigins: new Set(['http://localhost:5173']),
        jwtSecret,
      });
      expect(app.get('trust proxy'), value).toBe(false);
    }
  });

  it('rate limits each forwarded client independently through trusted proxy hops', async () => {
    vi.stubEnv('TRUST_PROXY_HOPS', '4');
    const api = makeApi();

    for (let attempt = 0; attempt < 10; attempt += 1) {
      const response = await api.post('/api/v1/auth/login')
        .set('X-Forwarded-For', clientA)
        .send({});
      expect(response.status).toBe(422);
    }

    const limited = await api.post('/api/v1/auth/login')
      .set('X-Forwarded-For', clientA)
      .send({});
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');

    const otherClient = await api.post('/api/v1/auth/login')
      .set('X-Forwarded-For', clientB)
      .send({});
    expect(otherClient.status).toBe(422);
  });
});
