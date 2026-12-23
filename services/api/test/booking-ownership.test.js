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

  it('prevents another customer from reading tickets or cancelling a booking they do not own', async () => {
    const { api, token } = await setup();
    const tickets = await api.get(`/api/v1/bookings/${bookingId}/tickets`).set('Authorization', `Bearer ${token}`);
    expect(tickets.status).toBe(404);
    expect(tickets.body.error.code).toBe('NOT_FOUND');

    const cancel = await api.post(`/api/v1/bookings/${bookingId}/cancel`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', '7ea820de-4ddd-4b9a-b276-9114b202ee99');
    expect(cancel.status).toBe(404);
    expect(cancel.body.error.code).toBe('NOT_FOUND');
  });

  it('rejects authenticated customer and staff tokens on guest /bookings/lookup while returning 401 for bad tokens', async () => {
    const app = createApp({ jwtSecret, authService: {}, allowedOrigins: new Set() });
    const customerRow = {
      id: userId,
      full_name: 'Customer One',
      email: 'customer1@example.com',
      role: 'customer',
      cinema_id: null,
      email_verified_at: new Date(),
      is_active: true,
    };
    let activeUserRow = customerRow;
    app.locals.db = vi.fn(() => ({
      where: vi.fn().mockReturnThis(),
      whereNotNull: vi.fn().mockReturnThis(),
      whereNull: vi.fn().mockReturnThis(),
      first: vi.fn().mockImplementation(async () => activeUserRow),
    }));
    const api = request(app);

    const badAuth = await api.post('/api/v1/bookings/lookup')
      .set('Authorization', 'Bearer invalid.jwt.token')
      .send({ bookingCode: 'CNMGUEST1', email: 'guest@example.com' });
    expect(badAuth.status).toBe(401);
    expect(badAuth.body.error.code).toBe('UNAUTHENTICATED');

    const customerToken = await issueAccessToken({ id: userId, role: 'customer' }, { secret: jwtSecret });
    const customerLookup = await api.post('/api/v1/bookings/lookup')
      .set('Authorization', `Bearer ${customerToken}`)
      .send({ bookingCode: 'CNMGUEST1', email: 'guest@example.com' });
    expect(customerLookup.status).toBe(403);
    expect(customerLookup.body.error.code).toBe('FORBIDDEN');

    activeUserRow = { ...customerRow, role: 'manager', cinema_id: '7ea820de-4ddd-4b9a-b276-9114b202ee55' };
    const managerToken = await issueAccessToken({ id: userId, role: 'manager' }, { secret: jwtSecret });
    const managerLookup = await api.post('/api/v1/bookings/lookup')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ bookingCode: 'CNMGUEST1', email: 'guest@example.com' });
    expect(managerLookup.status).toBe(403);
    expect(managerLookup.body.error.code).toBe('FORBIDDEN');
  });
});
