import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { issueAccessToken } from '../src/auth/security.js';

const origin = 'http://localhost:5173';
const jwtSecret = 'test-secret-with-at-least-thirty-two-bytes';
const refreshExpiresAt = new Date(Date.now() + 60_000);
const authSession = {
  session: {
    accessToken: 'in-memory-access-token',
    expiresIn: 900,
    user: {
      id: '7ea820de-4ddd-4b9a-b276-9114b202ee01',
      fullName: 'Demo User',
      email: 'demo@example.com',
      role: 'customer',
      emailVerified: true,
      cinemaId: null,
      isActive: true,
    },
  },
  refreshToken: 'refresh-token-value',
  refreshExpiresAt,
};

function setup(overrides = {}) {
  const authService = {
    register: vi.fn().mockResolvedValue({ action: null }),
    verifyEmail: vi.fn().mockResolvedValue({
      setupToken: 'password-setup-token', expiresAt: new Date('2026-12-18T10:30:00.000Z'),
    }),
    setPassword: vi.fn().mockResolvedValue(undefined),
    login: vi.fn().mockResolvedValue(authSession),
    refresh: vi.fn().mockResolvedValue(authSession),
    logout: vi.fn().mockResolvedValue(undefined),
    forgotPassword: vi.fn().mockResolvedValue({ action: null }),
    resetPassword: vi.fn().mockResolvedValue(undefined),
    changePassword: vi.fn().mockResolvedValue(undefined),
    revokeSessions: vi.fn().mockResolvedValue(undefined),
    ...overrides.authService,
  };
  const app = createApp({
    authService,
    deliverAuthAction: vi.fn().mockResolvedValue(undefined),
    allowedOrigins: new Set([origin]),
    jwtSecret,
    ...overrides,
  });
  return { api: request(app), app, authService };
}

describe('authentication HTTP routes', () => {
  afterEach(() => vi.restoreAllMocks());

  it('validates registration input before attempting email delivery', async () => {
    const { api } = setup({ deliverAuthAction: undefined });
    const response = await api.post('/api/v1/auth/register').send({ email: 'bad' });
    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('does not claim registration works when email delivery is not configured', async () => {
    const { api } = setup({ deliverAuthAction: undefined });
    const response = await api.post('/api/v1/auth/register').send({ email: 'demo@example.com' });
    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('SERVICE_UNAVAILABLE');
  });

  it('accepts only email during registration so no registrant can choose pending credentials', async () => {
    const { api, authService } = setup();
    const response = await api.post('/api/v1/auth/register').send({
      email: 'demo@example.com', fullName: 'Attacker', password: 'attacker-long-password',
    });
    expect(response.status).toBe(422);
    expect(authService.register).not.toHaveBeenCalled();
  });

  it('returns a one-time password setup token after email verification', async () => {
    const { api, authService } = setup();
    const response = await api.post('/api/v1/auth/verify-email').send({ token: 'email-token' });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      message: 'Email verified. Set a password to complete registration.',
      setupToken: 'password-setup-token',
      expiresAt: '2026-12-18T10:30:00.000Z',
    });
    expect(authService.verifyEmail).toHaveBeenCalledWith(undefined, 'email-token');
  });

  it('requires verified setup token and owner-selected credentials to set a password', async () => {
    const { api, authService } = setup();
    const response = await api.post('/api/v1/auth/set-password').send({
      token: 'setup-token', fullName: 'Email Owner', password: 'owner-selected-password',
    });
    expect(response.status).toBe(200);
    expect(authService.setPassword).toHaveBeenCalledWith(undefined, 'setup-token', {
      token: 'setup-token', fullName: 'Email Owner', password: 'owner-selected-password',
    });

    const invalid = await api.post('/api/v1/auth/set-password').send({
      token: 'setup-token', fullName: 'Email Owner', password: 'short', extra: true,
    });
    expect(invalid.status).toBe(422);
  });

  it('accepts a name for password recovery when completing account setup', async () => {
    const { api, authService } = setup();
    const response = await api.post('/api/v1/auth/reset-password').send({
      token: 'reset-token', fullName: 'Recovery Owner', password: 'owner-recovery-password',
    });
    expect(response.status).toBe(200);
    expect(authService.resetPassword).toHaveBeenCalledWith(
      undefined, 'reset-token', 'owner-recovery-password', 'Recovery Owner',
    );
  });

  it('returns the access token in JSON and sets refresh only as a protected cookie', async () => {
    const { api } = setup();
    const response = await api.post('/api/v1/auth/login')
      .send({ email: 'demo@example.com', password: 'correct-password' });
    expect(response.status).toBe(200);
    expect(response.body).toEqual(authSession.session);
    expect(response.headers['set-cookie'][0]).toContain('refreshToken=refresh-token-value');
    expect(response.headers['set-cookie'][0]).toContain('HttpOnly');
    expect(response.headers['set-cookie'][0]).toContain('SameSite=Strict');
    expect(response.headers['set-cookie'][0]).toContain('Path=/api/v1/auth');
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('allows credentialed CORS on login preflight and the login response only for configured origins', async () => {
    const { api } = setup();
    const preflight = await api.options('/api/v1/auth/login')
      .set('Origin', origin)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type');
    expect(preflight.status).toBe(204);
    expect(preflight.headers['access-control-allow-origin']).toBe(origin);
    expect(preflight.headers['access-control-allow-credentials']).toBe('true');

    const login = await api.post('/api/v1/auth/login').set('Origin', origin)
      .send({ email: 'demo@example.com', password: 'correct-password' });
    expect(login.status).toBe(200);
    expect(login.headers['access-control-allow-credentials']).toBe('true');

    const rejected = await api.post('/api/v1/auth/login').set('Origin', 'https://attacker.example')
      .send({ email: 'demo@example.com', password: 'correct-password' });
    expect(rejected.status).toBe(403);
    expect(rejected.headers['access-control-allow-credentials']).toBeUndefined();
  });

  it('requires a valid Origin before refreshing a cookie session', async () => {
    const { api, authService } = setup();
    const response = await api.post('/api/v1/auth/refresh').set('Cookie', 'refreshToken=old-token');
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('ORIGIN_NOT_ALLOWED');
    expect(authService.refresh).not.toHaveBeenCalled();
  });

  it('rejects an Origin outside the configured allowlist', async () => {
    const { api, authService } = setup();
    const response = await api.post('/api/v1/auth/logout')
      .set('Origin', 'https://attacker.example')
      .set('Cookie', 'refreshToken=old-token');
    expect(response.status).toBe(403);
    expect(authService.logout).not.toHaveBeenCalled();
  });

  it('rotates a refresh cookie for an allowed origin', async () => {
    const { api, authService } = setup();
    const response = await api.post('/api/v1/auth/refresh')
      .set('Origin', origin)
      .set('Cookie', 'refreshToken=old-token');
    expect(response.status).toBe(200);
    expect(authService.refresh).toHaveBeenCalledWith(undefined, 'old-token');
    expect(response.headers['set-cookie'][0]).toContain('refreshToken=refresh-token-value');
    expect(response.headers['access-control-allow-credentials']).toBe('true');
  });

  it('revokes the refresh family and clears the cookie on logout', async () => {
    const { api, authService } = setup();
    const response = await api.post('/api/v1/auth/logout')
      .set('Origin', origin)
      .set('Cookie', 'refreshToken=old-token');
    expect(response.status).toBe(204);
    expect(authService.logout).toHaveBeenCalledWith(undefined, 'old-token');
    expect(response.headers['set-cookie'][0]).toContain('refreshToken=;');
  });

  it('does not enable credentialed CORS for ordinary API endpoints', async () => {
    const { api } = setup();
    const response = await api.get('/api/v1/health').set('Origin', origin);
    expect(response.status).toBe(200);
    expect(response.headers['access-control-allow-origin']).toBe(origin);
    expect(response.headers['access-control-allow-credentials']).toBeUndefined();
  });

  it('rejects a disallowed Origin before a route can be processed', async () => {
    const { api } = setup();
    const response = await api.get('/api/v1/health').set('Origin', 'https://attacker.example');
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('ORIGIN_NOT_ALLOWED');
  });

  it('rate limits repeated sign-in attempts with 429', async () => {
    const { api } = setup();
    for (let attempt = 0; attempt < 10; attempt += 1) {
      expect((await api.post('/api/v1/auth/login').send({})).status).toBe(422);
    }
    const limited = await api.post('/api/v1/auth/login').send({});
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');
  });

  it('rate limits repeated forgot-password requests with 429', async () => {
    const { api } = setup();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect((await api.post('/api/v1/auth/forgot-password').send({})).status).toBe(422);
    }
    const limited = await api.post('/api/v1/auth/forgot-password').send({});
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');
  });

  it('returns 401 for profile access without a bearer token', async () => {
    const { api } = setup();
    const response = await api.get('/api/v1/me');
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('loads a current, verified account from the database for profile access', async () => {
    const { api, app } = setup();
    const userId = '7ea820de-4ddd-4b9a-b276-9114b202ee01';
    const row = {
      id: userId,
      full_name: 'Demo User',
      email: 'demo@example.com',
      role: 'manager',
      cinema_id: '4a75c616-cc97-460a-a80d-cf503c4e629c',
      email_verified_at: new Date(),
      is_active: true,
    };
    const query = {
      where: vi.fn().mockReturnThis(),
      whereNotNull: vi.fn().mockReturnThis(),
      first: vi.fn().mockResolvedValue(row),
    };
    app.locals.db = vi.fn().mockReturnValue(query);
    const token = await issueAccessToken({ id: userId, role: 'admin' }, { secret: jwtSecret });
    const response = await api.get('/api/v1/me').set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).toEqual({
      id: userId,
      fullName: 'Demo User',
      email: 'demo@example.com',
      role: 'manager',
      emailVerified: true,
      cinemaId: row.cinema_id,
      isActive: true,
    });
    expect(query.where).toHaveBeenCalledWith({ id: userId, is_active: true });
  });

  it('returns booking seats and combos and computes cancellation eligibility from current state', async () => {
    const { api, app } = setup();
    const userId = '7ea820de-4ddd-4b9a-b276-9114b202ee01';
    const userQuery = {
      where: vi.fn().mockReturnThis(),
      whereNotNull: vi.fn().mockReturnThis(),
      first: vi.fn().mockResolvedValue({ id: userId, is_active: true, email_verified_at: new Date() }),
    };
    const summaryQuery = {
      join: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      first: vi.fn().mockResolvedValue({
        all_count: 4,
        active_count: 2,
        used_count: 1,
        cancelled_count: 0,
        expired_count: 1,
      }),
    };
    const rows = [
      {
        id: 'booking-confirmed', booking_code: 'CINEMA123', showtime_id: 'showtime-1', status: 'confirmed',
        seat_ids: ['seat-1'], combos: [{ comboId: 'combo-1', name: 'Combo đôi', quantity: 2, unitPrice: '95000' }],
        total_amount: '250000', currency: 'VND', expires_at: null, created_at: new Date(),
        starts_at: new Date(Date.now() + 2 * 60 * 60_000), ticket_count: 1, checked_in_count: 0,
      },
      {
        id: 'booking-checked-in', booking_code: 'CINEMA124', showtime_id: 'showtime-2', status: 'confirmed',
        seat_ids: ['seat-2'], combos: [], total_amount: '95000', currency: 'VND', expires_at: null,
        created_at: new Date(), starts_at: new Date(Date.now() + 2 * 60 * 60_000), ticket_count: 1, checked_in_count: 1,
      },
      {
        id: 'booking-expired', booking_code: 'CINEMA125', showtime_id: 'showtime-3', status: 'held',
        seat_ids: [], combos: [], total_amount: '0', currency: 'VND', expires_at: new Date(Date.now() - 1),
        created_at: new Date(), starts_at: new Date(Date.now() + 2 * 60 * 60_000), ticket_count: 0, checked_in_count: 0,
      },
      {
        id: 'booking-soon', booking_code: 'CINEMA126', showtime_id: 'showtime-4', status: 'confirmed',
        seat_ids: ['seat-4'], combos: [], total_amount: '95000', currency: 'VND', expires_at: null,
        created_at: new Date(), starts_at: new Date(Date.now() + 30 * 60_000), ticket_count: 1, checked_in_count: 0,
      },
    ];
    const rowsQuery = {};
    for (const method of ['leftJoin', 'join', 'where', 'groupBy', 'orderBy', 'limit', 'offset', 'select']) {
      rowsQuery[method] = vi.fn(() => rowsQuery);
    }
    rowsQuery.then = (resolve, reject) => Promise.resolve(rows).then(resolve, reject);
    let bookingsCall = 0;
    const db = vi.fn((table) => {
      if (table === 'users') return userQuery;
      if (table === 'bookings as b') {
        bookingsCall += 1;
        return bookingsCall === 1 ? summaryQuery : rowsQuery;
      }
      return rowsQuery;
    });
    db.raw = vi.fn((sql) => sql);
    db.transaction = vi.fn((work, _opts) => work(db));
    app.locals.db = db;
    const token = await issueAccessToken({ id: userId, role: 'customer' }, { secret: jwtSecret });

    const response = await api.get('/api/v1/me/bookings?page=1&pageSize=4')
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body.data[0]).toMatchObject({
      id: 'booking-confirmed', seatIds: ['seat-1'],
      combos: [{ comboId: 'combo-1', name: 'Combo đôi', quantity: 2, unitPrice: 95000 }],
      total: 250000, canCancel: true,
    });
    expect(response.body.data.map(({ canCancel }) => canCancel)).toEqual([true, false, false, false]);
    expect(response.body.data.map(({ effectiveStatus }) => effectiveStatus)).toEqual([
      'confirmed',
      'confirmed',
      'expired',
      'confirmed',
    ]);
    expect(response.body.data.map(({ usageStatus }) => usageStatus)).toEqual([
      'unused',
      'used',
      'unused',
      'unused',
    ]);
    expect(response.body.pagination).toEqual({ page: 1, pageSize: 4, total: 4 });
  });

  it('keeps confirmed bookings with legacy hold expiresAt as confirmed and maps partial/full ticket usage & showtime details', async () => {
    const { api, app } = setup();
    const userId = '7ea820de-4ddd-4b9a-b276-9114b202ee01';
    const userQuery = {
      where: vi.fn().mockReturnThis(),
      whereNotNull: vi.fn().mockReturnThis(),
      first: vi.fn().mockResolvedValue({ id: userId, is_active: true, email_verified_at: new Date() }),
    };
    const summaryQuery = {
      join: vi.fn().mockReturnThis(),
      where: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      first: vi.fn().mockResolvedValue({
        all_count: 3,
        active_count: 1,
        used_count: 1,
        cancelled_count: 0,
        expired_count: 1,
      }),
    };
    const rows = [
      {
        id: 'booking-partial',
        booking_code: 'CNMPART1',
        showtime_id: 'showtime-10',
        status: 'confirmed',
        seat_ids: ['seat-1', 'seat-2', 'seat-3'],
        combos: [],
        total_amount: '240000',
        currency: 'VND',
        expires_at: new Date(Date.now() - 3_600_000),
        created_at: new Date('2026-12-20T10:00:00Z'),
        starts_at: new Date(Date.now() + 3 * 60 * 60_000),
        ends_at: new Date(Date.now() + 5 * 60 * 60_000),
        format: 'IMAX',
        movie_id: 'movie-10',
        movie_title: 'Đêm Điện Ảnh',
        poster_url: 'https://example.com/poster.jpg',
        age_rating: 'T13',
        cinema_id: 'cinema-10',
        cinema_name: 'Cinema Quận 1',
        cinema_city: 'TP.HCM',
        room_id: 'room-10',
        room_name: 'Phòng IMAX 1',
        ticket_count: 3,
        checked_in_count: 1,
      },
      {
        id: 'booking-used',
        booking_code: 'CNMUSED2',
        showtime_id: 'showtime-11',
        status: 'confirmed',
        seat_ids: ['seat-4', 'seat-5'],
        combos: [],
        total_amount: '160000',
        currency: 'VND',
        expires_at: null,
        created_at: new Date('2026-12-19T10:00:00Z'),
        starts_at: new Date(Date.now() - 3 * 60 * 60_000),
        ends_at: new Date(Date.now() - 1 * 60 * 60_000),
        format: '2D',
        movie_id: 'movie-11',
        movie_title: 'Chuyến Tàu Đêm',
        poster_url: null,
        age_rating: 'P',
        cinema_id: 'cinema-10',
        cinema_name: 'Cinema Quận 1',
        cinema_city: 'TP.HCM',
        room_id: 'room-11',
        room_name: 'Phòng 2',
        ticket_count: 2,
        checked_in_count: 2,
      },
    ];
    const rowsQuery = {};
    for (const method of ['leftJoin', 'join', 'where', 'groupBy', 'orderBy', 'limit', 'offset', 'select', 'first']) {
      rowsQuery[method] = vi.fn(() => rowsQuery);
    }
    let callIndex = 0;
    const db = vi.fn((table) => {
      if (table === 'users') return userQuery;
      if (table === 'bookings') return summaryQuery;
      if (table === 'bookings as b') {
        callIndex += 1;
        return callIndex === 1 ? summaryQuery : rowsQuery;
      }
      return rowsQuery;
    });
    rowsQuery.then = (resolve, reject) => Promise.resolve(rows).then(resolve, reject);
    db.raw = vi.fn((sql) => sql);
    db.transaction = vi.fn((work, _opts) => work(db));
    app.locals.db = db;
    const token = await issueAccessToken({ id: userId, role: 'customer' }, { secret: jwtSecret });

    for (const badQuery of [
      'category=unknown',
      'page=1abc',
      'page=1.5',
      'page=0',
      'pageSize=20junk',
      'category=active&category=used',
    ]) {
      const invalidReq = await api.get(`/api/v1/me/bookings?${badQuery}`)
        .set('Authorization', `Bearer ${token}`);
      expect(invalidReq.status).toBe(400);
      expect(invalidReq.body.error.code).toBe('BAD_REQUEST');
    }

    const response = await api.get('/api/v1/me/bookings?category=all&page=1&pageSize=10')
      .set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(200);
    expect(db.transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: 'repeatable read', readOnly: true },
    );
    expect(response.body.summary).toEqual({
      all: 3,
      active: 1,
      used: 1,
      cancelled: 0,
      expired: 1,
    });
    expect(response.body.pagination).toEqual({ page: 1, pageSize: 10, total: 3 });
    expect(response.body.data[0]).toMatchObject({
      id: 'booking-partial',
      status: 'confirmed',
      effectiveStatus: 'confirmed',
      usageStatus: 'partial',
      ticketCount: 3,
      checkedInCount: 1,
      canCancel: false,
      showtime: {
        movieTitle: 'Đêm Điện Ảnh',
        cinemaName: 'Cinema Quận 1',
        roomName: 'Phòng IMAX 1',
        format: 'IMAX',
      },
    });
    expect(response.body.data[1]).toMatchObject({
      id: 'booking-used',
      effectiveStatus: 'confirmed',
      usageStatus: 'used',
      ticketCount: 2,
      checkedInCount: 2,
      canCancel: false,
    });
  });

  it('changes password and revokes sessions on authenticated /me endpoints', async () => {
    const { api, app, authService } = setup();
    const userId = '7ea820de-4ddd-4b9a-b276-9114b202ee01';
    const userQuery = {
      where: vi.fn().mockReturnThis(),
      whereNotNull: vi.fn().mockReturnThis(),
      first: vi.fn().mockResolvedValue({
        id: userId,
        full_name: 'Demo User',
        email: 'demo@example.com',
        role: 'customer',
        cinema_id: null,
        email_verified_at: new Date(),
        is_active: true,
      }),
    };
    app.locals.db = vi.fn(() => userQuery);
    const token = await issueAccessToken({ id: userId, role: 'customer' }, { secret: jwtSecret });

    expect((await api.post('/api/v1/me/password').send({})).status).toBe(401);

    const invalid = await api.post('/api/v1/me/password')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: '' });
    expect(invalid.status).toBe(422);
    expect(authService.changePassword).not.toHaveBeenCalled();

    const changed = await api.post('/api/v1/me/password')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: 'old-password', newPassword: 'new-secure-password' });
    expect(changed.status).toBe(200);
    expect(authService.changePassword).toHaveBeenCalledWith(expect.any(Function), userId, {
      currentPassword: 'old-password',
      newPassword: 'new-secure-password',
    });
    expect(changed.headers['set-cookie']).toBeUndefined();

    const revoked = await api.post('/api/v1/me/sessions/revoke')
      .set('Authorization', `Bearer ${token}`);
    expect(revoked.status).toBe(204);
    expect(authService.revokeSessions).toHaveBeenCalledWith(expect.any(Function), userId);
    expect(revoked.headers['set-cookie']).toBeUndefined();
  });
});
