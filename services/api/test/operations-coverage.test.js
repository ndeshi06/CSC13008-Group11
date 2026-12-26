import { createHash } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { issueAccessToken } from '../src/auth/security.js';
import { createTicketQrPayload } from '../src/management/ticket-security.js';

const jwtSecret = 'operations-coverage-test-secret-with-32-bytes';
const qrSecret = 'operations-coverage-qr-secret-with-32-bytes';
const cinemaId = '4a75c616-cc97-460a-a80d-cf503c4e629c';
const userId = '7ea820de-4ddd-4b9a-b276-9114b202ee01';
const resourceId = 'c664b842-a7ec-4f27-872e-a842cc16c658';
const showtimeId = '03c8a07e-f6d4-4c12-bba0-cfdf486eb429';

function makeQuery(config = {}, sharedCalls = {}, selectConfig = () => {}) {
  let wantsFirst = false;
  let inserted = [];
  let activeConfig = config;
  const query = {};
  const chainMethods = [
    'join', 'leftJoin', 'joinRaw', 'where', 'whereRaw', 'whereILike', 'whereNot', 'whereIn', 'whereNotIn',
    'whereNull', 'whereNotNull', 'groupBy', 'orderBy', 'limit', 'offset', 'select', 'distinct', 'count',
    'countDistinct', 'sum', 'forUpdate', 'forShare', 'skipLocked', 'modify', 'onConflict', 'ignore', 'merge',
  ];
  for (const method of chainMethods) {
    query[method] = vi.fn((...args) => {
      (sharedCalls[method] ??= []).push(args);
      if (method === 'where') activeConfig = selectConfig(args, activeConfig) ?? activeConfig;
      return query;
    });
  }
  query.clone = vi.fn(() => makeQuery(activeConfig, sharedCalls, selectConfig));
  query.first = vi.fn((...args) => {
    wantsFirst = true;
    (sharedCalls.first ??= []).push(args);
    return query;
  });
  query.insert = vi.fn((values) => {
    inserted = (Array.isArray(values) ? values : [values]);
    return query;
  });
  query.returning = vi.fn(() => Promise.resolve(activeConfig.returningRows ?? inserted));
  query.update = vi.fn(() => Promise.resolve(activeConfig.updateRows ?? activeConfig.updateCount ?? 1));
  query.delete = vi.fn(() => Promise.resolve(activeConfig.deleteCount ?? 1));
  query.pluck = vi.fn(() => Promise.resolve(activeConfig.pluck ?? []));
  query.then = (resolve, reject) => Promise.resolve(wantsFirst ? activeConfig.firstValue ?? null : activeConfig.rows ?? inserted)
    .then(resolve, reject);
  return query;
}

async function setup({ role = 'admin', assignedCinema = null, queries = {} } = {}) {
  const authUser = {
    id: userId, full_name: 'Operations User', email: 'operations@example.test', role,
    cinema_id: assignedCinema, email_verified_at: new Date(), is_active: true,
  };
  const queues = new Map(Object.entries(queries).map(([table, configs]) => [table, [...configs]]));
  const calls = [];
  const db = vi.fn((table) => {
    if (table === 'users') {
      const routeConfig = () => queues.get(table)?.shift() ?? {};
      const query = makeQuery({}, {}, (args, current) => {
        const condition = args[0];
        if (condition && typeof condition === 'object' && condition.id === userId && condition.is_active === true) {
          return { firstValue: authUser };
        }
        return Object.keys(current).length ? current : routeConfig();
      });
      calls.push({ table, query });
      return query;
    }
    const config = queues.get(table)?.shift() ?? {};
    const query = makeQuery(config);
    calls.push({ table, query });
    return query;
  });
  db.raw = vi.fn((sql) => sql);
  db.fn = { now: vi.fn(() => new Date()) };
  db.transaction = vi.fn((callback) => callback(db));
  const app = createApp({
    jwtSecret, ticketQrSecret: qrSecret, authService: {}, allowedOrigins: new Set(),
  });
  app.locals.db = db;
  const token = await issueAccessToken({ id: userId, role, cinemaId: assignedCinema }, { secret: jwtSecret });
  return { api: request(app), app, db, calls, token };
}

const auth = (token) => ({ Authorization: `Bearer ${token}` });

describe('admin and cinema operations route coverage', () => {
  it('runs paginated cinema CRUD and deactivates without deleting the row', async () => {
    const original = {
      id: resourceId, name: 'Cinema One', address: '1 Test Road', city: 'Hà Nội',
      phone: null, email: null, roomCount: 0, isActive: true,
    };
    const updated = { ...original, name: 'Cinema Updated' };
    const { api, token, calls } = await setup({ queries: {
      cinemas: [
        { firstValue: { total: '1' } }, { rows: [original] }, { returningRows: [original] },
        { firstValue: original }, { firstValue: { is_active: true } }, { updateRows: [updated] },
        { firstValue: { is_active: true } }, { updateRows: [{ ...updated, isActive: false }] },
      ],
    } });

    const list = await api.get('/api/v1/admin/cinemas?page=1&pageSize=10').set(auth(token));
    expect(list.status).toBe(200);
    expect(list.body).toEqual({ data: [original], pagination: { page: 1, pageSize: 10, total: 1 } });
    expect((await api.post('/api/v1/admin/cinemas').set(auth(token)).send({
      name: 'Cinema One', address: '1 Test Road', city: 'Hà Nội',
    })).status).toBe(201);
    expect((await api.get(`/api/v1/admin/cinemas/${resourceId}`).set(auth(token))).body).toEqual(original);
    const patch = await api.patch(`/api/v1/admin/cinemas/${resourceId}`).set(auth(token)).send({ name: updated.name });
    expect(patch.status).toBe(200);
    expect(patch.body.name).toBe('Cinema Updated');
    expect((await api.delete(`/api/v1/admin/cinemas/${resourceId}`).set(auth(token))).status).toBe(204);
    const queries = calls.filter(({ table }) => table === 'cinemas').map(({ query }) => query);
    expect(queries.at(-1).update).toHaveBeenCalledWith({ is_active: false }, expect.any(Array));
    expect(queries.every((query) => !query.delete.mock.calls.length)).toBe(true);
  });

  it('creates a movie with validated genres and returns the public movie DTO', async () => {
    const movie = {
      id: resourceId, title: 'A Test Film', slug: 'a-test-film', synopsis: 'Synopsis', duration_minutes: 100,
      age_rating: 'P', poster_url: 'https://example.test/poster.png', release_date: '2026-12-20', status: 'coming_soon',
    };
    const { api, token } = await setup({ queries: {
      genres: [{ firstValue: { total: '1' } }],
      movies: [{ returningRows: [movie] }],
      'movie_genres as mg': [{ pluck: ['Drama'] }],
    } });
    const response = await api.post('/api/v1/admin/movies').set(auth(token)).send({
      title: movie.title, slug: movie.slug, synopsis: movie.synopsis, durationMinutes: 100,
      ageRating: 'P', posterUrl: movie.poster_url, releaseDate: movie.release_date,
      status: 'coming_soon', genreIds: [resourceId],
    });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      id: resourceId, title: movie.title, durationMinutes: 100, releaseDate: movie.release_date, genres: ['Drama'],
    });
  });

  it('lists the remaining admin catalog resources through their public DTOs', async () => {
    const room = { id: resourceId, cinema_id: cinemaId, name: 'Screen A', supported_formats: ['2D'], is_active: true };
    const pricing = {
      id: showtimeId, cinema_id: cinemaId, name: 'Standard 2D', seat_type: 'standard', format: '2D', price: 85000, is_active: true,
    };
    const combo = {
      id: userId, cinema_id: cinemaId, name: 'Combo đôi', description: 'Bắp và nước', price: 95000,
      image_url: 'https://example.test/combo.png', is_active: true,
    };
    const { api, token } = await setup({ queries: {
      genres: [{ firstValue: { total: '1' } }, { rows: [{ id: showtimeId, name: 'Drama' }] }],
      rooms: [{ firstValue: { total: '1' } }, { rows: [room] }],
      pricing_rules: [{ firstValue: { total: '1' } }, { rows: [pricing] }],
      combos: [{ firstValue: { total: '1' } }, { rows: [combo] }],
    } });
    const genreResponse = await api.get('/api/v1/admin/genres').set(auth(token));
    const roomResponse = await api.get('/api/v1/admin/rooms').set(auth(token));
    const pricingResponse = await api.get('/api/v1/admin/pricing-rules').set(auth(token));
    const comboResponse = await api.get('/api/v1/admin/combos').set(auth(token));

    expect(genreResponse.body.data[0]).toEqual({ id: showtimeId, name: 'Drama' });
    expect(roomResponse.body.data[0]).toEqual({ id: resourceId, cinemaId, name: 'Screen A', supportedFormats: ['2D'], isActive: true });
    expect(pricingResponse.body.data[0]).toEqual({
      id: showtimeId, cinemaId, name: 'Standard 2D', seatType: 'standard', format: '2D', price: 85000, isActive: true,
    });
    expect(comboResponse.body.data[0]).toEqual({
      id: userId, cinemaId, name: 'Combo đôi', description: 'Bắp và nước', price: 95000,
      imageUrl: 'https://example.test/combo.png', isActive: true,
    });
    expect([genreResponse, roomResponse, pricingResponse, comboResponse].every(({ status }) => status === 200)).toBe(true);
  });

  it('lists admin movies with ordered genre names and returns 404 for a missing genre', async () => {
    const movie = {
      id: resourceId, title: 'A Test Film', slug: 'a-test-film', synopsis: 'Synopsis', duration_minutes: 100,
      age_rating: 'P', poster_url: null, release_date: new Date('2026-12-20T00:00:00Z'), status: 'coming_soon',
    };
    const { api, token } = await setup({ queries: {
      movies: [{ firstValue: { total: '1' } }, { rows: [movie] }],
      'movie_genres as mg': [{ pluck: ['Drama', 'Thriller'] }],
      genres: [{ firstValue: null }],
    } });
    const list = await api.get('/api/v1/admin/movies?page=1&pageSize=5').set(auth(token));
    const missingGenre = await api.get(`/api/v1/admin/genres/${showtimeId}`).set(auth(token));

    expect(list.status).toBe(200);
    expect(list.body.data[0]).toMatchObject({
      id: resourceId, title: movie.title, posterUrl: null, releaseDate: '2026-12-20', genres: ['Drama', 'Thriller'],
    });
    expect(missingGenre.status).toBe(404);
  });

  it('replaces a room seat layout only after checking that it is unused', async () => {
    const seatId = 'e529f57f-afc2-49a2-9952-9408d42f8a99';
    const seat = { id: seatId, row: 'A', number: 1, type: 'standard', pairId: null, isActive: true };
    const { api, token } = await setup({ queries: {
      rooms: [{ firstValue: { id: resourceId } }],
      'showtimes as st': [{ firstValue: null }],
      showtimes: [{ firstValue: null }],
      seats: [{}, {}],
    } });
    const response = await api.put(`/api/v1/admin/rooms/${resourceId}/seats`).set(auth(token))
      .send({ roomId: resourceId, seats: [seat] });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ roomId: resourceId, seats: [seat] });
  });

  it('prevents changing a room that already has scheduled showtimes', async () => {
    const { api, token } = await setup({ queries: {
      rooms: [{ firstValue: { id: resourceId, name: 'Screen A' } }],
      showtimes: [{ firstValue: { id: showtimeId } }],
    } });
    const response = await api.patch(`/api/v1/admin/rooms/${resourceId}`).set(auth(token)).send({ name: 'Screen B' });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('RESOURCE_IN_USE');
  });

  it('revokes a changed user access assignment and returns a private user DTO', async () => {
    const targetId = '4db0304d-b645-41ec-b9ec-28395e7cd543';
    const current = { id: targetId, role: 'customer', cinema_id: null, is_active: true };
    const updated = {
      ...current, full_name: 'Assigned Staff', email: 'staff@example.test', role: 'staff',
      cinema_id: cinemaId, email_verified_at: new Date(),
    };
    const { api, token } = await setup({ queries: {
      users: [{ firstValue: current }, { updateRows: [updated] }],
      refresh_sessions: [{}],
    } });
    const response = await api.patch(`/api/v1/admin/users/${targetId}/access`).set(auth(token)).send({
      role: 'staff', cinemaId, isActive: true,
    });

    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).toMatchObject({ id: targetId, role: 'staff', cinemaId, isActive: true });
  });

  it('prevents an administrator from removing their own administrator access', async () => {
    const { api, token } = await setup({ role: 'admin', queries: {
      users: [{ firstValue: {
        id: userId, full_name: 'Operations User', email: 'operations@example.test', role: 'admin',
        cinema_id: null, email_verified_at: new Date(), is_active: true,
      } }],
    } });
    const response = await api.patch(`/api/v1/admin/users/${userId}/access`).set(auth(token)).send({
      role: 'manager', cinemaId, isActive: true,
    });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('LAST_ADMIN');
  });

  it('lists cinema-scoped bookings for managers and includes check-in state', async () => {
    const booking = {
      id: resourceId, booking_code: 'ABCD1234', showtime_id: showtimeId, status: 'confirmed',
      seat_ids: ['seat-1'], total_amount: '90000', currency: 'VND', expires_at: null,
      created_at: new Date(), starts_at: new Date(Date.now() + 3 * 60 * 60_000), has_checkin: false,
      ends_at: new Date(Date.now() + 5 * 60 * 60_000), movie_title: 'A Test Film', cinema_name: 'Cinema One',
    };
    const { api, token, calls } = await setup({ role: 'manager', assignedCinema: cinemaId, queries: {
      'bookings as b': [{ firstValue: { total: '1' }, rows: [booking] }],
    } });
    const response = await api.get('/api/v1/management/bookings?page=1&pageSize=5').set(auth(token));

    expect(response.status).toBe(200);
    expect(response.body.data[0]).toMatchObject({
      id: resourceId, canCancel: true, seatIds: ['seat-1'],
      showtime: { id: showtimeId, movieTitle: 'A Test Film', cinemaName: 'Cinema One' },
    });
    expect(calls.find(({ table }) => table === 'bookings as b').query.where)
      .toHaveBeenCalledWith('r.cinema_id', cinemaId);
  });

  it('returns booking details only inside the manager cinema scope', async () => {
    const now = new Date('2026-12-20T12:00:00Z');
    const booking = {
      id: resourceId, booking_code: 'ABCD1234', showtime_id: showtimeId, status: 'confirmed',
      total_amount: '110000', currency: 'VND', expires_at: null, created_at: now,
      starts_at: new Date('2026-12-22T12:00:00Z'), ends_at: new Date('2026-12-22T14:00:00Z'),
      format: '2D', showtime_status: 'on_sale', cinema_id: cinemaId, room_id: 'e529f57f-afc2-49a2-9952-9408d42f8a99',
      room_name: 'Screen A', movie_title: 'A Test Film',
    };
    const seat = {
      id: '9eaf9506-7e89-41d2-a63b-872ad2359582', row_label: 'A', seat_number: 1,
      seat_type: 'standard', ticket_id: 'd61cf64e-34d9-4d8c-aab3-ef1f268ba230', checked_in_at: null,
    };
    const combo = { comboId: '69c54d45-0199-4fe7-a0c5-0ad786fa6891', name: 'Duo', quantity: 1, unitPrice: '20000' };
    const { api, token, calls } = await setup({ role: 'manager', assignedCinema: cinemaId, queries: {
      'bookings as b': [{ firstValue: booking }],
      'booking_seats as bs': [{ rows: [seat] }],
      'booking_combos as bc': [{ rows: [combo] }],
    } });
    const response = await api.get(`/api/v1/management/bookings/${resourceId}`).set(auth(token));

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      booking: { id: resourceId, bookingCode: 'ABCD1234', status: 'confirmed', seatIds: [seat.id], combos: [{ name: 'Duo', unitPrice: 20000 }] },
      showtime: { movieTitle: 'A Test Film', cinemaId, roomName: 'Screen A', format: '2D' },
      seats: [{ id: seat.id, label: 'A1', ticketId: seat.ticket_id, checkedInAt: null }],
    });
    expect(calls.find(({ table }) => table === 'bookings as b').query.where)
      .toHaveBeenCalledWith('r.cinema_id', cinemaId);

    const outside = await setup({ role: 'manager', assignedCinema: cinemaId, queries: {
      'bookings as b': [{ firstValue: null }],
    } });
    const hiddenBooking = await outside.api.get(`/api/v1/management/bookings/${resourceId}`).set(auth(outside.token));
    expect(hiddenBooking.status).toBe(404);
  });

  it('rejects malformed booking detail ids and blocks customers from management booking details', async () => {
    const { api, token } = await setup();
    expect((await api.get('/api/v1/management/bookings/not-a-uuid').set(auth(token))).status).toBe(400);
    const customer = await setup({ role: 'customer' });
    expect((await customer.api.get(`/api/v1/management/bookings/${resourceId}`).set(auth(customer.token))).status).toBe(403);
  });

  it('lets a scoped manager cancel a live pending booking and releases dependent state', async () => {
    const expiresAt = new Date(Date.now() + 5 * 60_000);
    const key = 'edee1b03-e7ca-423f-8a84-e12f468d3917';
    const { api, token, calls } = await setup({ role: 'manager', assignedCinema: cinemaId, queries: {
      'bookings as b': [{ firstValue: { id: resourceId, showtime_id: showtimeId } }],
      showtimes: [{ firstValue: { starts_at: new Date(Date.now() + 3 * 60 * 60_000) } }],
      bookings: [{ firstValue: {
        id: resourceId, booking_code: 'ABCD1234', showtime_id: showtimeId, status: 'pending_payment',
        total_amount: '90000', currency: 'VND', expires_at: expiresAt, created_at: new Date(),
      } }],
      booking_cancel_idempotency: [{ firstValue: null }, {}],
      showtime_seats: [{}],
      core_payment_sessions: [{}],
    } });
    const sendCancel = () => api.post(`/api/v1/management/bookings/${resourceId}/cancel`)
      .set(auth(token)).set('Idempotency-Key', key);
    const response = await sendCancel();

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ id: resourceId, status: 'cancelled', canCancel: false });
    expect(calls.find(({ table, query }) => table === 'bookings' && query.update.mock.calls.length).query.update)
      .toHaveBeenCalledWith({ status: 'cancelled' });
    expect(calls.find(({ table }) => table === 'showtime_seats').query.update)
      .toHaveBeenCalledWith({ booking_id: null });
    expect(calls.find(({ table }) => table === 'core_payment_sessions').query.update)
      .toHaveBeenCalledWith(expect.objectContaining({ status: 'expired' }));
  });

  it('returns 404 for out-of-scope cancellation and 409 when the confirmed ticket is checked in', async () => {
    const outside = await setup({ role: 'manager', assignedCinema: cinemaId, queries: {
      'bookings as b': [{ firstValue: null }],
    } });
    const outsideResult = await outside.api.post(`/api/v1/management/bookings/${resourceId}/cancel`)
      .set(auth(outside.token)).set('Idempotency-Key', 'edee1b03-e7ca-423f-8a84-e12f468d3917');
    expect(outsideResult.status).toBe(404);

    const deniedByPolicy = await setup({ queries: {
      'bookings as b': [{ firstValue: { id: resourceId, showtime_id: showtimeId } }],
      showtimes: [{ firstValue: { starts_at: new Date(Date.now() + 3 * 60 * 60_000) } }],
      bookings: [{ firstValue: {
        id: resourceId, booking_code: 'ABCD1234', showtime_id: showtimeId, status: 'confirmed',
        total_amount: '90000', currency: 'VND', expires_at: null, created_at: new Date(),
      } }],
      booking_cancel_idempotency: [{ firstValue: null }],
      tickets: [{ firstValue: { id: 'ticket-1' } }],
    } });
    const policyResult = await deniedByPolicy.api.post(`/api/v1/management/bookings/${resourceId}/cancel`)
      .set(auth(deniedByPolicy.token)).set('Idempotency-Key', 'edee1b03-e7ca-423f-8a84-e12f468d3917');
    expect(policyResult.status).toBe(409);
    expect(policyResult.body.error.code).toBe('CANCELLATION_NOT_ALLOWED');
  });

  it('allows admin cancellation of a confirmed booking more than an hour before showtime', async () => {
    const { api, token } = await setup({ queries: {
      'bookings as b': [{ firstValue: { id: resourceId, showtime_id: showtimeId } }],
      showtimes: [{ firstValue: { starts_at: new Date(Date.now() + 2 * 60 * 60_000) } }],
      bookings: [{ firstValue: {
        id: resourceId, booking_code: 'ABCD1234', showtime_id: showtimeId, status: 'confirmed',
        total_amount: '90000', currency: 'VND', expires_at: null, created_at: new Date(),
      } }],
      booking_cancel_idempotency: [{ firstValue: null }, {}],
      tickets: [{ firstValue: null }],
      showtime_seats: [{}],
      core_payment_sessions: [{}],
    } });
    const response = await api.post(`/api/v1/management/bookings/${resourceId}/cancel`)
      .set(auth(token)).set('Idempotency-Key', 'edee1b03-e7ca-423f-8a84-e12f468d3917');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ id: resourceId, status: 'cancelled' });
  });

  it('replays an existing management cancellation key without repeating mutations', async () => {
    const key = 'edee1b03-e7ca-423f-8a84-e12f468d3917';
    const requestHash = createHash('sha256').update(`cancel:${resourceId}`).digest();
    const { api, token, calls } = await setup({ queries: {
      'bookings as b': [{ firstValue: { id: resourceId, showtime_id: showtimeId } }],
      showtimes: [{ firstValue: { starts_at: new Date(Date.now() + 3 * 60 * 60_000) } }],
      bookings: [{ firstValue: {
        id: resourceId, booking_code: 'ABCD1234', showtime_id: showtimeId, status: 'cancelled',
        total_amount: '90000', currency: 'VND', expires_at: null, created_at: new Date(),
      } }],
      booking_cancel_idempotency: [{ firstValue: { request_hash: requestHash, booking_id: resourceId } }],
    } });
    const response = await api.post(`/api/v1/management/bookings/${resourceId}/cancel`)
      .set(auth(token)).set('Idempotency-Key', key);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ id: resourceId, status: 'cancelled' });
    expect(calls.find(({ table }) => table === 'bookings').query.update).not.toHaveBeenCalled();
  });

  it('lists confirmed attendees only within the assigned cinema', async () => {
    const attendee = {
      ticket_id: resourceId, booking_id: showtimeId, checked_in_at: null, booking_code: 'ABCD1234',
      customer_name: 'A Customer', customer_email: 'customer@example.test', account_name: null, account_email: null,
      row_label: 'A', seat_number: 1,
    };
    const { api, token, calls } = await setup({ role: 'staff', assignedCinema: cinemaId, queries: {
      'tickets as t': [{ firstValue: { total: '1' }, rows: [attendee] }],
    } });
    const response = await api.get(`/api/v1/staff/showtimes/${showtimeId}/attendees`).set(auth(token));

    expect(response.status).toBe(200);
    expect(response.body.data[0]).toMatchObject({
      ticketId: resourceId, customerName: 'A Customer', customerEmail: 'customer@example.test', seat: 'A1',
    });
    expect(calls.find(({ table }) => table === 'tickets as t').query.where)
      .toHaveBeenCalledWith('r.cinema_id', cinemaId);
  });

  it('checks in a signed ticket transactionally and records the staff user', async () => {
    const ticketId = resourceId;
    const current = {
      id: ticketId, booking_id: showtimeId, seat_id: 'e529f57f-afc2-49a2-9952-9408d42f8a99',
      checked_in_at: null, booking_status: 'confirmed', seat_row: 'A', seat_number: 1,
      showtime_status: 'on_sale', showtime_starts_at: new Date(Date.now() + 5 * 60_000),
    };
    const { api, token, db } = await setup({ role: 'staff', assignedCinema: cinemaId, queries: {
      'tickets as t': [{ firstValue: current }],
      checkin_idempotency_keys: [{ firstValue: null }, {}],
      tickets: [{}],
    } });
    const response = await api.post('/api/v1/staff/tickets/check-in').set(auth(token))
      .set('Idempotency-Key', '091e9f18-5970-4c8b-8a77-fec677ae5e1d')
      .send({ qrPayload: createTicketQrPayload(ticketId, qrSecret) });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ id: ticketId, seat: 'A1', qrPayload: expect.any(String) });
    expect(response.body.checkedInAt).toBeTruthy();
    expect(db.transaction).toHaveBeenCalledOnce();
  });

  it.each([
    ['too early', new Date(Date.now() + 31 * 60_000), 'on_sale'],
    ['too late', new Date(Date.now() - 16 * 60_000), 'started'],
  ])('rejects check-in when it is %s', async (_label, startsAt, showtimeStatus) => {
    const { api, token, calls } = await setup({ role: 'staff', assignedCinema: cinemaId, queries: {
      'tickets as t': [{ firstValue: {
        id: resourceId, booking_id: showtimeId, seat_id: 'e529f57f-afc2-49a2-9952-9408d42f8a99',
        checked_in_at: null, booking_status: 'confirmed', showtime_status: showtimeStatus,
        showtime_starts_at: startsAt, seat_row: 'A', seat_number: 1,
      } }],
      checkin_idempotency_keys: [{ firstValue: null }],
    } });
    const response = await api.post('/api/v1/staff/tickets/check-in').set(auth(token))
      .set('Idempotency-Key', '091e9f18-5970-4c8b-8a77-fec677ae5e1d')
      .send({ qrPayload: createTicketQrPayload(resourceId, qrSecret) });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('CHECKIN_WINDOW_CLOSED');
    expect(calls.some(({ table }) => table === 'tickets')).toBe(false);
  });

  it.each(['cancelled', 'completed', 'draft'])('rejects check-in for a %s showtime', async (showtimeStatus) => {
    const { api, token, calls } = await setup({ role: 'staff', assignedCinema: cinemaId, queries: {
      'tickets as t': [{ firstValue: {
        id: resourceId, booking_id: showtimeId, seat_id: 'e529f57f-afc2-49a2-9952-9408d42f8a99',
        checked_in_at: null, booking_status: 'confirmed', showtime_status: showtimeStatus,
        showtime_starts_at: new Date(), seat_row: 'A', seat_number: 1,
      } }],
      checkin_idempotency_keys: [{ firstValue: null }],
    } });
    const response = await api.post('/api/v1/staff/tickets/check-in').set(auth(token))
      .set('Idempotency-Key', '091e9f18-5970-4c8b-8a77-fec677ae5e1d')
      .send({ qrPayload: createTicketQrPayload(resourceId, qrSecret) });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('SHOWTIME_NOT_ACTIVE');
    expect(calls.some(({ table }) => table === 'tickets')).toBe(false);
  });

  it('summarizes scoped revenue, ticket count and occupancy using local calendar dates', async () => {
    const { api, token, calls } = await setup({ role: 'manager', assignedCinema: cinemaId, queries: {
      'showtimes as st': [{ firstValue: { total: '10' } }],
      'bookings as b': [{ firstValue: { total: '180000' } }],
      'booking_seats as bs': [{ firstValue: { total: '2' } }],
    } });
    const response = await api.get('/api/v1/reports/summary?from=2026-12-18&to=2026-12-18').set(auth(token));

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ revenue: 180000, ticketsSold: 2, occupancyRate: 0.2 });
    expect(calls.filter(({ table }) => table !== 'users').every(({ query }) =>
      query.where.mock.calls.some(([column]) => column === 'r.cinema_id'))).toBe(true);
  });

  it('lists scoped showtimes with a stable DTO and paginated totals', async () => {
    const row = {
      id: showtimeId, movie_id: resourceId, room_id: 'e529f57f-afc2-49a2-9952-9408d42f8a99',
      cinema_id: cinemaId, room_name: 'Screen A', starts_at: new Date('2027-01-16T17:00:00Z'),
      ends_at: new Date('2027-01-16T18:30:00Z'), format: '2D', status: 'on_sale', from_price: '85000',
      movie_title: 'A Test Film', cinema_name: 'Cinema One',
    };
    const { api, token, calls } = await setup({ role: 'manager', assignedCinema: cinemaId, queries: {
      'showtimes as st': [{ firstValue: { total: '1' }, rows: [row] }],
    } });
    const response = await api.get('/api/v1/management/showtimes?page=1&pageSize=10').set(auth(token));

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      data: [{
        id: showtimeId, movieId: resourceId, movieTitle: 'A Test Film', cinemaId, cinemaName: 'Cinema One', roomId: row.room_id, roomName: 'Screen A',
        startsAt: row.starts_at.toISOString(), endsAt: row.ends_at.toISOString(),
        format: '2D', status: 'on_sale', fromPrice: 85000,
      }],
      pagination: { page: 1, pageSize: 10, total: 1 },
    });
    expect(calls.find(({ table }) => table === 'showtimes as st').query.where)
      .toHaveBeenCalledWith('r.cinema_id', cinemaId);
  });

  it('lists rooms available to a manager only within their assigned cinema', async () => {
    const room = {
      id: resourceId, cinema_id: cinemaId, name: 'Screen A',
      supported_formats: ['2D'], is_active: true,
    };
    const { api, token, calls } = await setup({ role: 'manager', assignedCinema: cinemaId, queries: {
      'rooms as r': [{ firstValue: { total: '1' }, rows: [room] }],
    } });
    const response = await api.get('/api/v1/management/rooms?page=1&pageSize=10').set(auth(token));

    expect(response.status).toBe(200);
    expect(response.body.data[0]).toEqual({
      id: resourceId, cinemaId, name: 'Screen A', supportedFormats: ['2D'], isActive: true,
    });
    expect(calls.find(({ table }) => table === 'rooms as r').query.where)
      .toHaveBeenCalledWith('r.cinema_id', cinemaId);

    const outside = await api.get(`/api/v1/management/rooms?cinemaId=${userId}`).set(auth(token));
    expect(outside.status).toBe(404);
  });

  it('creates a future draft showtime after validating room and movie inputs', async () => {
    const start = new Date(Date.now() + 3 * 24 * 60 * 60_000);
    const showtime = {
      id: showtimeId, movie_id: resourceId, room_id: 'e529f57f-afc2-49a2-9952-9408d42f8a99',
      cinema_id: cinemaId, room_name: 'Screen A', starts_at: start,
      ends_at: new Date(start.getTime() + 90 * 60_000), format: '2D', status: 'draft', from_price: 85000,
    };
    const { api, token, calls } = await setup({ role: 'manager', assignedCinema: cinemaId, queries: {
      cinemas: [{ firstValue: { is_active: true } }],
      rooms: [{ firstValue: { is_active: true, supported_formats: ['2D'] } }],
      movies: [{ firstValue: { duration_minutes: 90, status: 'now_showing' } }],
      showtimes: [{ returningRows: [{ id: showtimeId }] }],
      'showtimes as st': [{ firstValue: showtime }],
    } });
    const response = await api.post('/api/v1/management/showtimes').set(auth(token)).send({
      movieId: resourceId, cinemaId, roomId: showtime.room_id, startsAt: start.toISOString(), format: '2D',
    });

    expect(response.status).toBe(201);
    expect(response.body.endsAt).toBe(showtime.ends_at.toISOString());
    expect(calls.find(({ table }) => table === 'showtimes').query.insert).toHaveBeenCalledWith(expect.objectContaining({
      movie_id: resourceId, room_id: showtime.room_id, starts_at: start, ends_at: showtime.ends_at, status: 'draft',
    }));
  });

  it('edits a draft showtime only when it has no active booking', async () => {
    const startsAt = new Date(Date.now() + 4 * 24 * 60 * 60_000);
    const current = {
      id: showtimeId, movie_id: resourceId, room_id: 'e529f57f-afc2-49a2-9952-9408d42f8a99',
      cinema_id: cinemaId, starts_at: new Date(Date.now() + 3 * 24 * 60 * 60_000), format: '2D', status: 'draft',
    };
    const view = {
      ...current, room_name: 'Screen A', starts_at: startsAt,
      ends_at: new Date(startsAt.getTime() + 100 * 60_000), from_price: 90000,
    };
    const { api, token } = await setup({ role: 'manager', assignedCinema: cinemaId, queries: {
      'showtimes as st': [{ firstValue: current }, { firstValue: view }],
      cinemas: [{ firstValue: { is_active: true } }],
      bookings: [{ firstValue: null }],
      rooms: [{ firstValue: { is_active: true, supported_formats: ['2D'] } }],
      movies: [{ firstValue: { duration_minutes: 100, status: 'now_showing' } }],
      showtimes: [{}],
    } });
    const response = await api.patch(`/api/v1/management/showtimes/${showtimeId}`).set(auth(token)).send({
      startsAt: startsAt.toISOString(),
    });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ status: 'draft', startsAt: startsAt.toISOString(), endsAt: view.ends_at.toISOString() });
  });

  it('opens sales only after every active seat type has an active price', async () => {
    const future = new Date(Date.now() + 3 * 24 * 60 * 60_000);
    const current = {
      id: showtimeId, movie_id: resourceId, room_id: 'e529f57f-afc2-49a2-9952-9408d42f8a99',
      cinema_id: cinemaId, starts_at: future, ends_at: new Date(future.getTime() + 90 * 60_000),
      format: '2D', status: 'draft', is_active: true,
    };
    const view = { ...current, room_name: 'Screen A', status: 'on_sale', from_price: 85000 };
    const { api, token, calls } = await setup({ role: 'manager', assignedCinema: cinemaId, queries: {
      'showtimes as st': [{ firstValue: current }, { firstValue: view }],
      cinemas: [{ firstValue: { is_active: true } }],
      seats: [{ pluck: ['standard', 'vip'] }],
      pricing_rules: [{ pluck: ['standard', 'vip'] }],
      showtimes: [{}],
    } });
    const response = await api.patch(`/api/v1/management/showtimes/${showtimeId}/status`)
      .set(auth(token)).send({ status: 'on_sale' });

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('on_sale');
    expect(calls.find(({ table }) => table === 'showtimes').query.update).toHaveBeenCalledWith({ status: 'on_sale' });
  });
});
