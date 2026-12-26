import { createHash, createHmac } from 'node:crypto';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { hashOpaqueToken, issueAccessToken } from '../src/auth/security.js';
import { callInternalService } from '../src/internal/service-client.js';

vi.mock('../src/internal/service-client.js', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, callInternalService: vi.fn() };
});

const jwtSecret = 'booking-management-test-secret-with-32-bytes';
const ticketQrSecret = 'booking-ticket-qr-test-secret-with-32-bytes';
const paymentReturnSecret = 'booking-payment-return-secret-with-32-bytes';
const userId = '10000000-0000-4000-8000-000000000001';
const bookingId = '20000000-0000-4000-8000-000000000001';
const showtimeId = '30000000-0000-4000-8000-000000000001';
const paymentSessionId = '40000000-0000-4000-8000-000000000001';
const ticketId = '50000000-0000-4000-8000-000000000001';
const idempotencyKey = '60000000-0000-4000-8000-000000000001';
const comboId = '70000000-0000-4000-8000-000000000001';

function defaultBooking(overrides = {}) {
  return {
    id: bookingId,
    booking_code: 'ABC12345',
    showtime_id: showtimeId,
    user_id: userId,
    guest_token_hash: null,
    expires_at: new Date(Date.now() + 10 * 60_000),
    created_at: new Date(Date.now() - 60_000),
    status: 'held',
    total_amount: '150000',
    currency: 'VND',
    customer_name: 'Test Customer',
    customer_email: 'customer@example.com',
    customer_phone: '0901234567',
    ...overrides,
  };
}

function defaultUser(overrides = {}) {
  return {
    id: userId,
    is_active: true,
    email_verified_at: new Date(),
    full_name: 'Test Customer',
    email: 'customer@example.com',
    role: 'customer',
    cinema_id: null,
    ...overrides,
  };
}

function makeDb(overrides = {}) {
  const state = { ...overrides.state, mutations: {} };
  const calls = [];
  const defaults = {
    users: { first: defaultUser() },
    bookings: { first: defaultBooking() },
    'booking_combos as bc': { rows: [] },
    showtimes: { first: { starts_at: new Date(Date.now() + 3 * 60 * 60_000) } },
    'showtimes as st': { first: {
      id: showtimeId, starts_at: new Date(Date.now() + 3 * 60 * 60_000), ends_at: new Date(Date.now() + 5 * 60 * 60_000),
      format: '2D', movie_id: '90000000-0000-4000-8000-000000000001', movie_title: 'Chuyến tàu đêm',
      cinema_id: '80000000-0000-4000-8000-000000000001', cinema_name: 'CINEMA Quận 1', city: 'TP.HCM',
      room_id: 'a0000000-0000-4000-8000-000000000001', room_name: 'Phòng 1',
    } },
    tickets: { first: null, rows: [], countFirst: { total: 0 } },
    'tickets as t': { rows: [] },
    booking_lookup_tokens: { first: null },
    core_payment_sessions: { first: null },
    payment_creation_keys: { first: null },
    booking_cancel_idempotency: { first: null },
    combos: { rows: [] },
    booking_combos: { rows: [] },
    booking_seats: { first: { total: 150000 }, pluck: [] },
  };

  function buildQuery(table) {
    const queryState = {
      table,
      clauses: [],
      selected: [],
      terminal: 'rows',
      inserted: null,
      updated: null,
    };

    const config = { ...(defaults[table] ?? {}), ...(overrides[table] ?? {}) };

    const valueFor = (method) => {
      let value = config[method];

      if (method === 'first' && queryState.counted && config.countFirst !== undefined) {
        value = config.countFirst;
      }

      if (typeof value === 'function') {
        return value(queryState, state);
      }

      return value ?? (method === 'rows' || method === 'pluck' ? [] : null);
    };

    const query = {
      join: vi.fn((...args) => {
        queryState.clauses.push(['join', ...args]);
        return query;
      }),

      leftJoin: vi.fn((...args) => {
        queryState.clauses.push(['leftJoin', ...args]);
        return query;
      }),

      where: vi.fn((...args) => {
        queryState.clauses.push(['where', ...args]);
        return query;
      }),

      whereNot: vi.fn((...args) => {
        queryState.clauses.push(['whereNot', ...args]);
        return query;
      }),

      whereIn: vi.fn((...args) => {
        queryState.clauses.push(['whereIn', ...args]);
        return query;
      }),

      whereNotIn: vi.fn((...args) => {
        queryState.clauses.push(['whereNotIn', ...args]);
        return query;
      }),

      whereNull: vi.fn((...args) => {
        queryState.clauses.push(['whereNull', ...args]);
        return query;
      }),

      whereNotNull: vi.fn((...args) => {
        queryState.clauses.push(['whereNotNull', ...args]);
        return query;
      }),

      orderBy: vi.fn((...args) => {
        queryState.clauses.push(['orderBy', ...args]);
        return query;
      }),

      limit: vi.fn((...args) => {
        queryState.clauses.push(['limit', ...args]);
        return query;
      }),

      offset: vi.fn((...args) => {
        queryState.clauses.push(['offset', ...args]);
        return query;
      }),

      select: vi.fn((...args) => {
        queryState.selected.push(...args);
        return query;
      }),

      forUpdate: vi.fn(() => query),
      modify: vi.fn(() => query),
      clone: vi.fn(() => query),

      count: vi.fn(() => {
        queryState.counted = true;
        return query;
      }),

      countDistinct: vi.fn(() => {
        queryState.counted = true;
        return query;
      }),

      sum: vi.fn(() => query),

      first: vi.fn(async (...args) => {
        queryState.selected.push(...args);
        return valueFor('first');
      }),

      pluck: vi.fn(async () => valueFor('pluck')),

      insert: vi.fn((data) => {
        queryState.inserted = data;
        queryState.terminal = 'insert';
        calls.push({ table, operation: 'insert', data });
        return query;
      }),

      update: vi.fn((data) => {
        queryState.updated = data;
        queryState.terminal = 'update';
        calls.push({ table, operation: 'update', data });

        if (table === 'bookings') {
          state.mutations.bookingUpdated = {
            ...state.mutations.bookingUpdated,
            ...data,
          };

          if (data?.status === 'cancelled') {
            state.mutations.bookingCancelled = true;
          }
        }

        if (table === 'core_payment_sessions') {
          state.mutations.paymentSessionUpdated = {
            ...state.mutations.paymentSessionUpdated,
            ...data,
          };
        }

        if (typeof config.onUpdate === 'function') {
          config.onUpdate(data, queryState, state);
        }

        return query;
      }),

      delete: vi.fn(() => {
        queryState.terminal = 'delete';
        calls.push({ table, operation: 'delete' });
        return query;
      }),

      returning: vi.fn(() => {
        queryState.terminal = 'returning';
        return query;
      }),

      onConflict: vi.fn(() => query),
      ignore: vi.fn(() => query),

      then(resolve, reject) {
        const method = queryState.terminal;
        return Promise.resolve(valueFor(method)).then(resolve, reject);
      },
    };

    return query;
  }

  const db = (table) => buildQuery(table);

  db.transaction = async (callback) => callback(db);
  db.raw = vi.fn(async () => ({ rows: [] }));
  db.calls = calls;

  return db;
}

async function setup({
  booking,
  user,
  db: dbOverrides = {},
  paymentClient = vi.fn().mockResolvedValue(null),
  authenticated = true,
} = {}) {
  const currentUser = user ?? defaultUser();

  callInternalService.mockReset();
  callInternalService.mockImplementation(paymentClient);

  const handlers = {
    users: { first: currentUser },

    bookings: {
      first: (_query, state) => defaultBooking({
        ...(booking ?? {}),
        ...state.mutations.bookingUpdated,
        ...(state.mutations.bookingCancelled ? { status: 'cancelled' } : {}),
      }),
    },

    ...dbOverrides,
  };

  const db = makeDb(handlers);

  const app = createApp({
    jwtSecret,
    ticketQrSecret,
    paymentWebhookSecret: paymentReturnSecret,
  });

  app.locals.db = db;

  const api = request(app);

  const token = authenticated
    ? await issueAccessToken(
      { id: userId, role: currentUser.role },
      { secret: jwtSecret },
    )
    : null;

  return { api, db, token, paymentClient };
}

function auth(apiCall, token) {
  return token
    ? apiCall.set('Authorization', `Bearer ${token}`)
    : apiCall;
}

function expectError(response, status, code) {
  expect(response.status).toBe(status);
  expect(response.body.error.code).toBe(code);
  expect(response.body.requestId).toBeTruthy();
}

function signedReturnProof(
  id = bookingId,
  sessionId = paymentSessionId,
  expiresAt = String(Math.floor(Date.now() / 1000) + 60),
) {
  const signature = createHmac('sha256', paymentReturnSecret)
    .update(
      `sepay-cancel-return:v1\n${id.toLowerCase()}\n${sessionId.toLowerCase()}\n${expiresAt}`,
    )
    .digest('hex');

  return { expiresAt, signature };
}

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('booking management routes', () => {
  it('requires a UUID booking id and a bearer token before reading a booking', async () => {
    const { api } = await setup({ authenticated: false });

    expectError(
      await api.get('/api/v1/bookings/not-a-uuid'),
      400,
      'BAD_REQUEST',
    );

    expectError(
      await api.get(`/api/v1/bookings/${bookingId}`),
      401,
      'UNAUTHENTICATED',
    );

    expectError(
      await api.get(`/api/v1/bookings/${bookingId}`)
        .set('Authorization', 'Bearer invalid.jwt.token'),
      401,
      'UNAUTHENTICATED',
    );
  });

  it('rejects a valid JWT when its account is unavailable', async () => {
    const { api, token } = await setup({
      db: { users: { first: null } },
    });

    expectError(
      await auth(api.get(`/api/v1/bookings/${bookingId}`), token),
      401,
      'UNAUTHENTICATED',
    );
  });

  it('returns booking details and disables cancellation when the hold is expired', async () => {
    const booking = defaultBooking({
      expires_at: new Date(Date.now() - 1_000),
    });

    const { api, token } = await setup({ booking });

    const response = await auth(
      api.get(`/api/v1/bookings/${bookingId}`),
      token,
    );

    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');

    expect(response.body).toMatchObject({
      id: bookingId,
      bookingCode: 'ABC12345',
      status: 'held',
      seatIds: [],
      combos: [],
      total: 150000,
      currency: 'VND',
      canCancel: false,
    });
  });

  it('marks eligible confirmed bookings cancellable and converts combo prices to numbers', async () => {
    const { api, token } = await setup({
      booking: defaultBooking({ status: 'confirmed' }),

      db: {
        booking_seats: { pluck: ['seat-01'] },

        'booking_combos as bc': {
          rows: [
            {
              comboId,
              name: 'Combo A',
              quantity: 2,
              unitPrice: '25000',
            },
          ],
        },
      },
    });

    const response = await auth(
      api.get(`/api/v1/bookings/${bookingId}`),
      token,
    );

    expect(response.status).toBe(200);
    expect(response.body.canCancel).toBe(true);
    expect(response.body.seatIds).toEqual(['seat-01']);

    expect(response.body.combos).toEqual([
      {
        comboId,
        name: 'Combo A',
        quantity: 2,
        unitPrice: 25000,
      },
    ]);
  });

  it('allows a guest access token to read its own unexpired booking', async () => {
    const guestToken = 'guest-access-capability';

    const booking = defaultBooking({
      user_id: null,
      guest_token_hash: hashOpaqueToken(guestToken),
    });

    const { api } = await setup({
      booking,
      authenticated: false,
    });

    const response = await api.get(`/api/v1/bookings/${bookingId}`)
      .set('Authorization', `Bearer ${guestToken}`);

    expect(response.status).toBe(200);
    expect(response.body.id).toBe(bookingId);
    expect(response.body.showtime).toMatchObject({ id: showtimeId, movieTitle: 'Chuyến tàu đêm', roomName: 'Phòng 1' });
  });

  it('does not expose a registered-user booking to a guest token', async () => {
    const { api } = await setup({ authenticated: false });

    const response = await api.get(`/api/v1/bookings/${bookingId}`)
      .set('Authorization', 'Bearer not-a-jwt-token');

    expectError(response, 404, 'NOT_FOUND');
  });

  it('limits lookup tokens to reading, listing tickets, and cancelling the matched guest booking', async () => {
    const lookupToken = 'lookup-access-capability';

    const booking = defaultBooking({
      user_id: null,
      guest_token_hash: null,
    });

    const { api } = await setup({
      booking,
      authenticated: false,
      db: {
        booking_lookup_tokens: {
          first: { booking_id: bookingId },
        },
      },
    });

    const allowed = await api.get(`/api/v1/bookings/${bookingId}`)
      .set('Authorization', `Bearer ${lookupToken}`);

    expect(allowed.status).toBe(200);

    const blocked = await api.get(
      `/api/v1/bookings/${bookingId}/payment-sessions/${paymentSessionId}`,
    ).set('Authorization', `Bearer ${lookupToken}`);

    expectError(blocked, 403, 'FORBIDDEN');
  });

  it('validates checkout data and refuses to edit a booking that is no longer held', async () => {
    const { api, token } = await setup({
      booking: defaultBooking({ status: 'pending_payment' }),
    });

    const invalid = await auth(
      api.patch(`/api/v1/bookings/${bookingId}`),
      token,
    ).send({
      combos: [],
      contact: {},
    });

    expectError(invalid, 422, 'VALIDATION_ERROR');

    const validBody = {
      combos: [],
      contact: {
        fullName: 'Test Customer',
        email: 'CUSTOMER@example.com',
        phone: '0901234567',
      },
    };

    const notEditable = await auth(
      api.patch(`/api/v1/bookings/${bookingId}`),
      token,
    ).send(validBody);

    expectError(notEditable, 409, 'BOOKING_NOT_EDITABLE');
  });

  it('rejects unavailable combos before changing booking checkout details', async () => {
    const { api, token } = await setup({
      db: {
        'showtimes as st': {
          first: {
            cinema_id: '80000000-0000-4000-8000-000000000001',
          },
        },
        combos: { rows: [] },
      },
    });

    const response = await auth(
      api.patch(`/api/v1/bookings/${bookingId}`),
      token,
    ).send({
      combos: [{ comboId, quantity: 1 }],
      contact: {
        fullName: 'Test Customer',
        email: 'customer@example.com',
        phone: '0901234567',
      },
    });

    expectError(response, 422, 'VALIDATION_ERROR');

    expect(response.body.error.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'combos' }),
      ]),
    );
  });

  it('updates checkout contact details and recalculates the booking total', async () => {
    const booking = defaultBooking();

    const { api, token, db } = await setup({
      booking,
      db: {
        combos: {
          rows: [{ id: comboId, price: 5000 }],
        },
      },
    });

    const response = await auth(
      api.patch(`/api/v1/bookings/${bookingId}`),
      token,
    ).send({
      combos: [{ comboId, quantity: 2 }],
      contact: {
        fullName: 'Updated Customer',
        email: 'UPDATED@example.com',
        phone: '+84901234567',
      },
    });

    expect(response.status).toBe(200);
    expect(response.body.total).toBe(160000);

    expect(db.calls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          table: 'booking_combos',
          operation: 'delete',
        }),

        expect.objectContaining({
          table: 'booking_combos',
          operation: 'insert',
        }),

        expect.objectContaining({
          table: 'bookings',
          operation: 'update',
          data: expect.objectContaining({
            customer_name: 'Updated Customer',
            customer_email: 'updated@example.com',
            customer_phone: '+84901234567',
          }),
        }),
      ]),
    );
  });

  it('validates the payment creation idempotency key and checks booking eligibility', async () => {
    const base = await setup();

    expectError(
      await auth(
        base.api.post(`/api/v1/bookings/${bookingId}/payment-sessions`),
        base.token,
      ).send({}),
      400,
      'BAD_REQUEST',
    );

    const expired = await setup({
      booking: defaultBooking({
        expires_at: new Date(Date.now() - 1_000),
      }),
    });

    expectError(
      await auth(
        expired.api.post(`/api/v1/bookings/${bookingId}/payment-sessions`),
        expired.token,
      )
        .set('Idempotency-Key', idempotencyKey)
        .send({}),
      409,
      'HOLD_EXPIRED',
    );

    const missingContact = await setup({
      booking: defaultBooking({
        customer_name: null,
        customer_email: null,
      }),
    });

    expectError(
      await auth(
        missingContact.api.post(`/api/v1/bookings/${bookingId}/payment-sessions`),
        missingContact.token,
      )
        .set('Idempotency-Key', idempotencyKey)
        .send({}),
      409,
      'CONTACT_REQUIRED',
    );

    const activeSession = await setup({
      db: {
        core_payment_sessions: {
          first: {
            id: paymentSessionId,
            status: 'pending',
          },
        },
      },
    });

    expectError(
      await auth(
        activeSession.api.post(`/api/v1/bookings/${bookingId}/payment-sessions`),
        activeSession.token,
      )
        .set('Idempotency-Key', idempotencyKey)
        .send({}),
      409,
      'PAYMENT_ALREADY_PENDING',
    );
  });

  it('rejects reuse of a payment creation key for a different request', async () => {
    const { api, token } = await setup({
      db: {
        payment_creation_keys: {
          first: {
            request_hash: createHash('sha256')
              .update('different request')
              .digest(),
            booking_id: bookingId,
          },
        },
      },
    });

    expectError(
      await auth(
        api.post(`/api/v1/bookings/${bookingId}/payment-sessions`),
        token,
      )
        .set('Idempotency-Key', idempotencyKey)
        .send({}),
      409,
      'IDEMPOTENCY_CONFLICT',
    );
  });

  it('creates a payment session and returns the checkout details from the payment service', async () => {
    const paymentClient = vi.fn().mockResolvedValue({
      checkoutUrl: 'https://payments.example/checkout/session',
      checkoutFields: {
        method: 'POST',
        fields: { amount: '150000' },
      },
    });

    const { api, token } = await setup({
      paymentClient,
      db: {
        core_payment_sessions: {
          first: (query, state) => {
            const isActiveLookup = query.clauses.some(
              (clause) => clause[0] === 'where'
                && clause[1]?.status === 'pending',
            );

            if (isActiveLookup) return null;

            return state.mutations.createdPaymentSession
              ? {
                ...state.mutations.createdPaymentSession,
                ...state.mutations.paymentSessionUpdated,
              }
              : null;
          },

          returning: (query, state) => {
            const session = {
              ...query.inserted,
              checkout_url: null,
              checkout_fields: null,
            };

            state.mutations.createdPaymentSession = session;
            return [session];
          },
        },
      },
    });

    const response = await auth(
      api.post(`/api/v1/bookings/${bookingId}/payment-sessions`),
      token,
    )
      .set('Idempotency-Key', idempotencyKey)
      .send({});

    expect(response.status).toBe(201);

    expect(response.body).toMatchObject({
      bookingId,
      status: 'pending',
      amount: 150000,
      checkoutUrl: 'https://payments.example/checkout/session',
    });

    expect(paymentClient).toHaveBeenCalledWith(
      expect.objectContaining({
        path: '/internal/v1/payment-sessions',
        method: 'POST',
        idempotencyKey,
        body: expect.objectContaining({
          bookingId,
          amount: 150000,
          currency: 'VND',
        }),
      }),
    );
  });

  it('replays a matching payment creation idempotency key with HTTP 200', async () => {
    const paymentSession = {
      id: paymentSessionId,
      booking_id: bookingId,
      status: 'pending',
      amount: '150000',
      currency: 'VND',
      expires_at: new Date(Date.now() + 5 * 60_000),
      checkout_url: null,
      checkout_fields: null,
    };

    const oldKey = {
      request_hash: createHash('sha256')
        .update(`${bookingId}:150000`)
        .digest(),
      booking_id: bookingId,
      payment_session_id: paymentSessionId,
    };

    const keyHash = createHash('sha256')
      .update(idempotencyKey)
      .digest();

    oldKey.key_hash = keyHash;

    const { api, token, paymentClient } = await setup({
      db: {
        payment_creation_keys: { first: oldKey },
        core_payment_sessions: { first: paymentSession },
      },
    });

    const response = await auth(
      api.post(`/api/v1/bookings/${bookingId}/payment-sessions`),
      token,
    )
      .set('Idempotency-Key', idempotencyKey)
      .send({});

    expect(response.status).toBe(200);
    expect(response.body.id).toBe(paymentSessionId);
    expect(paymentClient).toHaveBeenCalledTimes(1);
  });

  it('validates payment-session IDs and returns not found for an unknown session', async () => {
    const { api, token } = await setup();

    expectError(
      await auth(
        api.get(`/api/v1/bookings/${bookingId}/payment-sessions/nope`),
        token,
      ),
      400,
      'BAD_REQUEST',
    );

    expectError(
      await auth(
        api.get(`/api/v1/bookings/${bookingId}/payment-sessions/${paymentSessionId}`),
        token,
      ),
      404,
      'NOT_FOUND',
    );
  });

  it('cancels a pending payment session through the payment service', async () => {
    const paymentSession = {
      id: paymentSessionId,
      booking_id: bookingId,
      status: 'pending',
      amount: '150000',
      currency: 'VND',
      expires_at: new Date(Date.now() + 5 * 60_000),
    };

    const paymentClient = vi.fn().mockResolvedValue({});

    const { api, token } = await setup({
      paymentClient,
      db: {
        core_payment_sessions: {
          first: paymentSession,
        },
      },
    });

    const response = await auth(
      api.post(
        `/api/v1/bookings/${bookingId}/payment-sessions/${paymentSessionId}/cancel`,
      ),
      token,
    ).send({});

    expect(response.status).toBe(200);

    expect(response.body).toMatchObject({
      id: paymentSessionId,
      status: 'pending',
      amount: 150000,
    });

    expect(paymentClient).toHaveBeenCalledWith(
      expect.objectContaining({
        path: `/internal/v1/payment-sessions/${paymentSessionId}/cancel`,
        method: 'POST',
        audience: 'payment',
        scope: 'payments:write',
      }),
    );
  });

  it('does not call the payment service when a payment session is no longer pending', async () => {
    const paymentSession = {
      id: paymentSessionId,
      booking_id: bookingId,
      status: 'expired',
      amount: 150000,
      currency: 'VND',
      expires_at: new Date(),
    };

    const paymentClient = vi.fn();

    const { api, token } = await setup({
      paymentClient,
      db: {
        core_payment_sessions: {
          first: paymentSession,
        },
      },
    });

    const response = await auth(
      api.post(
        `/api/v1/bookings/${bookingId}/payment-sessions/${paymentSessionId}/cancel`,
      ),
      token,
    ).send({});

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('expired');
    expect(paymentClient).not.toHaveBeenCalled();
  });

  it('maps payment-service client errors to their HTTP status and maps server failures to 503', async () => {
    const paymentSession = {
      id: paymentSessionId,
      booking_id: bookingId,
      status: 'pending',
      amount: 150000,
      currency: 'VND',
      expires_at: new Date(Date.now() + 60_000),
    };

    const clientError = Object.assign(
      new Error('Payment rejected'),
      {
        status: 409,
        payload: {
          error: {
            code: 'PAYMENT_STATE_CONFLICT',
            message: 'Cannot cancel.',
          },
        },
      },
    );

    const client = await setup({
      paymentClient: vi.fn().mockRejectedValue(clientError),
      db: {
        core_payment_sessions: {
          first: paymentSession,
        },
      },
    });

    expectError(
      await auth(
        client.api.post(
          `/api/v1/bookings/${bookingId}/payment-sessions/${paymentSessionId}/cancel`,
        ),
        client.token,
      ).send({}),
      409,
      'PAYMENT_STATE_CONFLICT',
    );

    const unavailable = await setup({
      paymentClient: vi.fn().mockRejectedValue(new Error('network down')),
      db: {
        core_payment_sessions: {
          first: paymentSession,
        },
      },
    });

    expectError(
      await auth(
        unavailable.api.post(
          `/api/v1/bookings/${bookingId}/payment-sessions/${paymentSessionId}/cancel`,
        ),
        unavailable.token,
      ).send({}),
      503,
      'SERVICE_UNAVAILABLE',
    );
  });

  it('rejects malformed and incorrectly signed payment return proofs', async () => {
    const { api } = await setup({ authenticated: false });

    expectError(
      await api.post(
        `/api/v1/bookings/${bookingId}/payment-sessions/${paymentSessionId}/cancel-return`,
      ).send({}),
      400,
      'BAD_REQUEST',
    );

    expectError(
      await api.post(
        `/api/v1/bookings/${bookingId}/payment-sessions/${paymentSessionId}/cancel-return`,
      ).send({
        expiresAt: String(Math.floor(Date.now() / 1000) + 60),
        signature: '0'.repeat(64),
      }),
      401,
      'INVALID_PAYMENT_RETURN',
    );

    expectError(
      await api.post(
        `/api/v1/bookings/${bookingId}/payment-sessions/${paymentSessionId}/cancel-return`,
      ).send({
        ...signedReturnProof(),
        expiresAt: String(Math.floor(Date.now() / 1000) - 60),
      }),
      401,
      'INVALID_PAYMENT_RETURN',
    );
  });

  it('accepts a valid payment return proof and cancels the pending payment session', async () => {
    const paymentSession = {
      id: paymentSessionId,
      booking_id: bookingId,
      status: 'pending',
      amount: 150000,
      currency: 'VND',
      expires_at: new Date(Date.now() + 60_000),
    };

    const paymentClient = vi.fn().mockResolvedValue({});

    const { api, db } = await setup({
      authenticated: false,
      paymentClient,
      db: {
        core_payment_sessions: {
          first: paymentSession,
        },
      },
    });

    const response = await api.post(
      `/api/v1/bookings/${bookingId}/payment-sessions/${paymentSessionId}/cancel-return`,
    ).send(signedReturnProof());

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ accepted: true });
    expect(paymentClient).toHaveBeenCalledTimes(1);
    expect(db.calls).toHaveLength(0);
  });

  it('rejects ticket access until the booking is confirmed and validates pagination', async () => {
    const { api, token } = await setup();

    expectError(
      await auth(api.get(`/api/v1/bookings/${bookingId}/tickets`), token),
      409,
      'BOOKING_NOT_CONFIRMED',
    );

    const confirmed = await setup({
      booking: defaultBooking({ status: 'confirmed' }),
    });

    expectError(
      await auth(
        confirmed.api.get(`/api/v1/bookings/${bookingId}/tickets?page=0`),
        confirmed.token,
      ),
      400,
      'BAD_REQUEST',
    );

    expectError(
      await auth(
        confirmed.api.get(`/api/v1/bookings/${bookingId}/tickets?pageSize=101`),
        confirmed.token,
      ),
      400,
      'BAD_REQUEST',
    );
  });

  it('returns paginated tickets with signed QR payloads', async () => {
    const ticket = {
      id: ticketId,
      booking_id: bookingId,
      seat_id: '90000000-0000-4000-8000-000000000001',
      checked_in_at: null,
      row_label: 'B',
      seat_number: 7,
    };

    const checkedInTicket = {
      ...ticket,
      id: '50000000-0000-4000-8000-000000000002',
      seat_id: '90000000-0000-4000-8000-000000000002',
      checked_in_at: new Date('2026-12-24T10:00:00.000Z'),
      row_label: 'C',
      seat_number: 3,
    };

    const { api, token } = await setup({
      booking: defaultBooking({ status: 'confirmed' }),
      db: {
        tickets: {
          first: { total: 2 },
          rows: [ticket, checkedInTicket],
          countFirst: { total: 2 },
        },
        'tickets as t': {
          rows: [ticket, checkedInTicket],
        },
      },
    });

    const response = await auth(
      api.get(`/api/v1/bookings/${bookingId}/tickets?page=1&pageSize=10`),
      token,
    );

    expect(response.status).toBe(200);
    expect(response.body.pagination).toEqual({
      page: 1,
      pageSize: 10,
      total: 2,
    });

    expect(response.body.data[0]).toMatchObject({
      id: ticketId,
      seat: 'B7',
      checkedInAt: null,
    });

    expect(response.body.data[0].qrPayload).toMatch(
      new RegExp(`^${ticketId}\\.`),
    );

    expect(response.body.data[1].checkedInAt)
      .toBe('2026-12-24T10:00:00.000Z');
  });

  it('rejects guest lookup for authenticated customers and operational users', async () => {
    const customer = await setup();

    expectError(
      await auth(
        customer.api.post('/api/v1/bookings/lookup'),
        customer.token,
      ).send({}),
      403,
      'FORBIDDEN',
    );

    const operator = await setup({
      user: defaultUser({ role: 'staff' }),
    });

    const operatorResponse = await auth(
      operator.api.post('/api/v1/bookings/lookup'),
      operator.token,
    ).send({});

    expectError(operatorResponse, 403, 'FORBIDDEN');
  });

  it('validates guest lookup input and hides missing or unconfirmed bookings', async () => {
    const { api } = await setup({
      authenticated: false,
      db: {
        bookings: { first: null },
      },
    });

    expectError(
      await api.post('/api/v1/bookings/lookup').send({
        bookingCode: 'x',
        email: 'bad',
      }),
      422,
      'VALIDATION_ERROR',
    );

    expectError(
      await api.post('/api/v1/bookings/lookup').send({
        bookingCode: 'ABC12345',
        email: 'customer@example.com',
      }),
      404,
      'NOT_FOUND',
    );

    const unconfirmed = await setup({
      authenticated: false,
      booking: defaultBooking({
        user_id: null,
        status: 'held',
      }),
    });

    expectError(
      await unconfirmed.api.post('/api/v1/bookings/lookup').send({
        bookingCode: 'ABC12345',
        email: 'customer@example.com',
      }),
      404,
      'NOT_FOUND',
    );
  });

  it('creates a short-lived lookup capability and masks the guest email', async () => {
    const booking = defaultBooking({
      user_id: null,
      status: 'confirmed',
      customer_email: 'guest.person@example.com',
    });

    const { api, db } = await setup({
      authenticated: false,
      booking,
    });

    const response = await api.post('/api/v1/bookings/lookup').send({
      bookingCode: ' abc12345 ',
      email: 'GUEST.PERSON@example.com',
    });

    expect(response.status).toBe(200);
    expect(response.body.maskedEmail).toBe('g********@example.com');
    expect(response.body.lookupToken).toEqual(expect.any(String));
    expect(response.body.booking.id).toBe(bookingId);

    expect(db.calls).toContainEqual(
      expect.objectContaining({
        table: 'booking_lookup_tokens',
        operation: 'insert',
      }),
    );
  });

  it('validates cancellation idempotency keys and blocks unsupported booking states', async () => {
    const { api, token } = await setup({
      booking: defaultBooking({ status: 'expired' }),
    });

    expectError(
      await auth(api.post(`/api/v1/bookings/${bookingId}/cancel`), token).send({}),
      400,
      'BAD_REQUEST',
    );

    expectError(
      await auth(api.post(`/api/v1/bookings/${bookingId}/cancel`), token)
        .set('Idempotency-Key', idempotencyKey)
        .send({}),
      409,
      'CANCELLATION_NOT_ALLOWED',
    );
  });

  it('blocks cancellation of confirmed bookings that are too close to showtime or checked in', async () => {
    const nearStart = await setup({
      booking: defaultBooking({ status: 'confirmed' }),
      db: {
        showtimes: {
          first: {
            starts_at: new Date(Date.now() + 30 * 60_000),
          },
        },
      },
    });

    expectError(
      await auth(
        nearStart.api.post(`/api/v1/bookings/${bookingId}/cancel`),
        nearStart.token,
      )
        .set('Idempotency-Key', idempotencyKey)
        .send({}),
      409,
      'CANCELLATION_NOT_ALLOWED',
    );

    const checkedIn = await setup({
      booking: defaultBooking({ status: 'confirmed' }),
      db: {
        tickets: {
          first: { id: ticketId },
        },
      },
    });

    expectError(
      await auth(
        checkedIn.api.post(`/api/v1/bookings/${bookingId}/cancel`),
        checkedIn.token,
      )
        .set('Idempotency-Key', idempotencyKey)
        .send({}),
      409,
      'CANCELLATION_NOT_ALLOWED',
    );
  });

  it('rejects reuse of a cancellation idempotency key for a different request', async () => {
    const { api, token } = await setup({
      db: {
        booking_cancel_idempotency: {
          first: {
            request_hash: createHash('sha256')
              .update('different cancellation')
              .digest(),
            booking_id: bookingId,
          },
        },
      },
    });

    expectError(
      await auth(api.post(`/api/v1/bookings/${bookingId}/cancel`), token)
        .set('Idempotency-Key', idempotencyKey)
        .send({}),
      409,
      'IDEMPOTENCY_CONFLICT',
    );
  });

  it('records a new idempotency key when the booking was already cancelled', async () => {
    const { api, token, db } = await setup({
      booking: defaultBooking({ status: 'cancelled' }),
    });

    const response = await auth(
      api.post(`/api/v1/bookings/${bookingId}/cancel`),
      token,
    )
      .set('Idempotency-Key', idempotencyKey)
      .send({});

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('cancelled');

    expect(db.calls).toContainEqual(
      expect.objectContaining({
        table: 'booking_cancel_idempotency',
        operation: 'insert',
      }),
    );
  });

  it('replays an existing cancellation idempotency key without repeating cancellation writes', async () => {
    const oldKey = {
      request_hash: createHash('sha256')
        .update(`cancel:${bookingId}`)
        .digest(),
      booking_id: bookingId,
    };

    const keyHash = createHash('sha256')
      .update(idempotencyKey)
      .digest();

    oldKey.key_hash = keyHash;

    const { api, token } = await setup({
      booking: defaultBooking({ status: 'cancelled' }),
      db: {
        booking_cancel_idempotency: {
          first: oldKey,
        },
      },
    });

    const response = await auth(
      api.post(`/api/v1/bookings/${bookingId}/cancel`),
      token,
    )
      .set('Idempotency-Key', idempotencyKey)
      .send({});

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('cancelled');
  });

  it('does not cancel a booking that was paid while the customer was releasing the hold', async () => {
    const { api, token, db } = await setup({ booking: defaultBooking({ status: 'confirmed' }) });

    expectError(
      await auth(api.post(`/api/v1/bookings/${bookingId}/cancel`), token)
        .set('Idempotency-Key', idempotencyKey)
        .send({ onlyHold: true }),
      409,
      'BOOKING_ALREADY_CONFIRMED',
    );
    expect(db.calls).not.toContainEqual(
      expect.objectContaining({ table: 'bookings', operation: 'update' }),
    );
    expectError(
      await auth(api.post(`/api/v1/bookings/${bookingId}/cancel`), token)
        .set('Idempotency-Key', idempotencyKey)
        .send({ onlyHold: 'yes' }),
      400,
      'BAD_REQUEST',
    );
  });

  it('cancels a held booking, releases seats and expires pending payment sessions', async () => {
    const { api, token, db } = await setup({
      db: {
        bookings: {
          first: (_query, state) => state.mutations.bookingCancelled
            ? defaultBooking({ status: 'cancelled' })
            : defaultBooking(),
        },
      },
    });

    const response = await auth(
      api.post(`/api/v1/bookings/${bookingId}/cancel`),
      token,
    )
      .set('Idempotency-Key', idempotencyKey)
      .send({});

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('cancelled');

    expect(db.calls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          table: 'bookings',
          operation: 'update',
          data: expect.objectContaining({ status: 'cancelled' }),
        }),

        expect.objectContaining({
          table: 'showtime_seats',
          operation: 'update',
          data: { booking_id: null },
        }),

        expect.objectContaining({
          table: 'core_payment_sessions',
          operation: 'update',
          data: expect.objectContaining({ status: 'expired' }),
        }),
      ]),
    );
    expect(db.calls.some(({ table }) => table === 'notification_outbox')).toBe(false);
  });
});
