import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { issueAccessToken } from '../src/auth/security.js';

const jwtSecret = 'booking-ownership-test-secret-at-least-32-bytes';
const bookingId = '7ea820de-4ddd-4b9a-b276-9114b202ee01';
const userId = '7ea820de-4ddd-4b9a-b276-9114b202ee02';

function query(first) {
  const builder = {
    where: vi.fn().mockReturnThis(), whereNotNull: vi.fn().mockReturnThis(),
    whereNot: vi.fn().mockReturnThis(), first: vi.fn().mockResolvedValue(first),
  };
  return builder;
}

async function setup({ booking = null } = {}) {
  const app = createApp({ jwtSecret, authService: {}, allowedOrigins: new Set() });
  const accountQuery = query({ id: userId });
  const bookingQuery = query(booking);
  app.locals.db = vi.fn((table) => table === 'users' ? accountQuery : bookingQuery);
  const token = await issueAccessToken({ id: userId, role: 'customer' }, { secret: jwtSecret });
  return { api: request(app), app, token, accountQuery, bookingQuery };
}

describe('booking resource ownership', () => {
  it('returns 404 when another customer changes a booking ID', async () => {
    const { api, token, bookingQuery } = await setup();
    const response = await api.get(`/api/v1/bookings/${bookingId}`).set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
    expect(bookingQuery.where).toHaveBeenCalledWith({ id: bookingId, user_id: userId });
  });

  it('rejects expired or malformed JWTs instead of treating them as guest tokens', async () => {
    const { api, app } = await setup();
    const response = await api.get(`/api/v1/bookings/${bookingId}`).set('Authorization', 'Bearer expired.jwt.token');
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHENTICATED');
    expect(app.locals.db).not.toHaveBeenCalled();
  });

  it('returns 400 for an invalid booking resource identifier', async () => {
    const { api } = await setup();
    const response = await api.get('/api/v1/bookings/not-a-uuid');
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('BAD_REQUEST');
  });

  it('hides missing guest bookings with 404', async () => {
    const { api } = await setup();
    const response = await api.get(`/api/v1/bookings/${bookingId}`).set('Authorization', 'Bearer opaque-guest-token');
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });
});
