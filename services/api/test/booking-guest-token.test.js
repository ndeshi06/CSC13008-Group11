import { createHash, createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { guestCredentials } from '../src/booking/guest-token.js';

describe('guestCredentials', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('throws when the guest token secret is missing', () => {
    vi.stubEnv('GUEST_TOKEN_SECRET', '');

    expect(() => guestCredentials('booking-123')).toThrow(
      expect.objectContaining({
        code: 'SERVICE_UNAVAILABLE',
      }),
    );
  });

  it('throws when the guest token secret is shorter than 32 bytes', () => {
    vi.stubEnv('GUEST_TOKEN_SECRET', 'short-secret');

    expect(() => guestCredentials('booking-123')).toThrow(
      expect.objectContaining({
        code: 'SERVICE_UNAVAILABLE',
      }),
    );
  });

  it('generates a deterministic token and SHA-256 hash', () => {
    const secret = 'a'.repeat(32);
    const bookingId = 'booking-123';

    vi.stubEnv('GUEST_TOKEN_SECRET', secret);

    const result = guestCredentials(bookingId);

    const expectedToken = createHmac('sha256', secret)
      .update(bookingId)
      .digest('base64url');

    const expectedHash = createHash('sha256')
      .update(expectedToken)
      .digest();

    expect(result.token).toBe(expectedToken);
    expect(result.hash).toEqual(expectedHash);
    expect(guestCredentials(bookingId)).toEqual(result);
  });
});
