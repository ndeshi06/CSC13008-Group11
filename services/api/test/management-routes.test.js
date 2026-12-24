import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { issueAccessToken } from '../src/auth/security.js';

const jwtSecret = 'management-test-secret-with-32-bytes';
const cinemaId = '4a75c616-cc97-460a-a80d-cf503c4e629c';
const otherCinemaId = '00000000-0000-4000-8000-000000000002';

function makeQuery({ first = null } = {}) {
  const query = {
    join: vi.fn().mockReturnThis(),
    leftJoin: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    whereNot: vi.fn().mockReturnThis(),
    whereIn: vi.fn().mockReturnThis(),
    whereNotIn: vi.fn().mockReturnThis(),
    whereNull: vi.fn().mockReturnThis(),
    whereNotNull: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    offset: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    forUpdate: vi.fn().mockReturnThis(),
    modify: vi.fn().mockReturnThis(),
    clone: vi.fn(() => query),
    count: vi.fn(() => query),
    countDistinct: vi.fn(() => query),
    first: vi.fn().mockResolvedValue(first),
  };
  return query;
}

async function setup({ role = 'customer', assignedCinema = null } = {}) {
  const userId = '7ea820de-4ddd-4b9a-b276-9114b202ee01';
  const app = createApp({
    jwtSecret,
    authService: {},
    allowedOrigins: new Set(['http://localhost:5173']),
  });
  const userQuery = makeQuery({ first: {
    id: userId,
    full_name: 'Test User',
    email: 'test@example.test',
    role,
    cinema_id: assignedCinema,
    email_verified_at: new Date(),
    is_active: true,
  } });
  const dataQuery = makeQuery();
  app.locals.db = vi.fn((table) => table === 'users' ? userQuery : dataQuery);
  app.locals.db.raw = vi.fn(() => 'sql-expression');
  const token = await issueAccessToken({ id: userId, role, cinemaId: assignedCinema }, { secret: jwtSecret });
  return { api: request(app), app, token, userQuery, dataQuery };
}

function expectError(response, status, code) {
  expect(response.status).toBe(status);
  expect(response.body.error.code).toBe(code);
  expect(response.body.requestId).toBeTruthy();
}

describe('server-side management authorization and validation', () => {
  it.each(['guest', 'customer', 'staff', 'manager'])('denies all cinema management endpoints to %s', async (role) => {
    const guest = role === 'guest';
    const assignedCinema = ['manager', 'staff'].includes(role) ? cinemaId : null;
    const { api, token, app } = await setup({ role: guest ? 'customer' : role, assignedCinema });
    const path = '/api/v1/admin/cinemas';
    const detail = `${path}/${cinemaId}`;
    for (const req of [api.get(path), api.post(path), api.get(detail), api.patch(detail), api.delete(detail)]) {
      if (!guest) req.set('Authorization', `Bearer ${token}`);
      expectError(await req, guest ? 401 : 403, guest ? 'UNAUTHENTICATED' : 'FORBIDDEN');
    }
    expect(app.locals.db).not.toHaveBeenCalledWith('cinemas');
  });

  it('validates admin pagination on the server', async () => {
    const { api, token } = await setup({ role: 'admin' });
    expectError(await api.get('/api/v1/admin/cinemas?page=0').set('Authorization', `Bearer ${token}`), 400, 'BAD_REQUEST');
  });

  it('rejects malformed admin input with 422 field details', async () => {
    const { api, token } = await setup({ role: 'admin' });
    const response = await api.post('/api/v1/admin/cinemas')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: '', address: '', city: '' });
    expectError(response, 422, 'VALIDATION_ERROR');
    expect(response.body.error.details).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'name' }),
      expect.objectContaining({ field: 'address' }),
      expect.objectContaining({ field: 'city' }),
    ]));
  });

  it('validates cinema contacts, status and read-only fields before writing', async () => {
    const { api, token, app } = await setup({ role: 'admin' });
    const path = '/api/v1/admin/cinemas';
    const auth = { Authorization: `Bearer ${token}` };
    const response = await api.post(path).set(auth).send({
      name: 'Test', city: 'Hà Nội', address: '1 Road', phone: 'invalid', email: 'no-at',
    });
    expectError(response, 422, 'VALIDATION_ERROR');
    expect(response.body.error.details.map(({ field }) => field)).toEqual(['phone', 'email']);
    for (const body of [{}, { name: '   ' }, { phone: '1234' }, { email: '' }, { isActive: 'false' }, { roomCount: 1 }]) {
      expectError(await api.patch(`${path}/${cinemaId}`).set(auth).send(body), 422, 'VALIDATION_ERROR');
    }
    expectError(await api.delete(`${path}/bad-id`).set(auth), 400, 'BAD_REQUEST');
    expect(app.locals.db).not.toHaveBeenCalledWith('cinemas');
  });

  it('hides a requested cinema outside a manager assignment with 404', async () => {
    const { api, token, app } = await setup({ role: 'manager', assignedCinema: cinemaId });
    expectError(await api.get(`/api/v1/management/showtimes?cinemaId=${otherCinemaId}`)
      .set('Authorization', `Bearer ${token}`), 404, 'NOT_FOUND');
    expect(app.locals.db).toHaveBeenCalledWith('showtimes as st');
  });

  it('returns 404 when a manager tries to create a showtime for another cinema', async () => {
    const { api, token, app } = await setup({ role: 'manager', assignedCinema: cinemaId });
    expectError(await api.post('/api/v1/management/showtimes')
      .set('Authorization', `Bearer ${token}`)
      .send({
        movieId: otherCinemaId,
        cinemaId: otherCinemaId,
        roomId: otherCinemaId,
        startsAt: '2027-01-01T12:00:00Z',
        format: '2D',
      }), 404, 'NOT_FOUND');
    expect(app.locals.db).not.toHaveBeenCalledWith('rooms');
  });

  it('returns 404 for a showtime outside the manager scope', async () => {
    const { api, token } = await setup({ role: 'manager', assignedCinema: cinemaId });
    const response = await api.get('/api/v1/management/showtimes/00000000-0000-4000-8000-000000000010')
      .set('Authorization', `Bearer ${token}`);
    expectError(response, 404, 'NOT_FOUND');
  });

  it('does not let a customer use staff attendance routes', async () => {
    const { api, token } = await setup({ role: 'customer' });
    expectError(await api.get('/api/v1/staff/showtimes/00000000-0000-4000-8000-000000000010/attendees')
      .set('Authorization', `Bearer ${token}`), 403, 'FORBIDDEN');
  });

  it('validates report date range syntax before querying data', async () => {
    const { api, token } = await setup({ role: 'manager', assignedCinema: cinemaId });
    expectError(await api.get('/api/v1/reports/summary?from=tomorrow&to=2026-12-18')
      .set('Authorization', `Bearer ${token}`), 400, 'BAD_REQUEST');
  });

  it('returns 404 for a report filter outside a manager cinema assignment', async () => {
    const { api, token } = await setup({ role: 'manager', assignedCinema: cinemaId });
    expectError(await api.get(`/api/v1/reports/summary?from=2026-12-18&to=2026-12-18&cinemaId=${otherCinemaId}`)
      .set('Authorization', `Bearer ${token}`), 404, 'NOT_FOUND');
  });

  it('rate limits authenticated ticket check-in attempts with 429', async () => {
    const { api, token } = await setup({ role: 'staff', assignedCinema: cinemaId });
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const response = await api.post('/api/v1/staff/tickets/check-in')
        .set('Authorization', `Bearer ${token}`)
        .send({});
      expect(response.status).toBe(422);
    }
    const limited = await api.post('/api/v1/staff/tickets/check-in')
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expectError(limited, 429, 'RATE_LIMITED');
  });
});
