import { createHmac } from 'node:crypto';
import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { issueAccessToken } from '../src/auth/security.js';
import { registerBookingRoutes } from '../src/booking/routes.js';

const jwtSecret = 'payment-cancel-test-secret-at-least-32-bytes';
const bookingId = '7ea820de-4ddd-4b9a-b276-9114b202ee01';
const userId = '7ea820de-4ddd-4b9a-b276-9114b202ee02';
const sessionId = '7ea820de-4ddd-4b9a-b276-9114b202ee03';
const paymentReturnSecret = 'payment-return-test-secret-at-least-32-bytes';

async function cancel({ status = 'pending', booking = { id: bookingId }, session, paymentClient = vi.fn().mockResolvedValue({}), paymentReturn = false, signature } = {}) {
  const row = session === undefined
    ? { id: sessionId, booking_id: bookingId, status, amount: 85_000, currency: 'VND', expires_at: new Date(Date.now() + 60_000) }
    : session;
  const rows = { users: { id: userId }, bookings: booking, core_payment_sessions: row };
  const app = express();
  const api = express.Router();
  registerBookingRoutes(api, { jwtSecret, paymentClient, paymentReturnSecret });
  app.use(express.json());
  app.use(api);
  app.use((error, _req, res, _next) => res.status(error.status ?? 500).json({ code: error.code }));
  app.locals.db = (table) => {
    const query = { where: () => query, whereNotNull: () => query, first: async () => rows[table] };
    return query;
  };
  const token = await issueAccessToken({ id: userId, role: 'customer' }, { secret: jwtSecret });
  const endpoint = paymentReturn ? 'cancel-return' : 'cancel';
  const requestBuilder = request(app)
    .post(`/bookings/${bookingId}/payment-sessions/${sessionId}/${endpoint}`);
  if (!paymentReturn) requestBuilder.set('Authorization', `Bearer ${token}`);
  const expiresAt = String(Math.floor(Date.now() / 1000) + 60);
  const response = paymentReturn
    ? await requestBuilder.send({
      expiresAt,
      signature: signature ?? createHmac('sha256', paymentReturnSecret)
        .update(`sepay-cancel-return:v1\n${bookingId}\n${sessionId}\n${expiresAt}`)
        .digest('hex'),
    })
    : await requestBuilder;
  return { response, paymentClient };
}

describe('payment session cancellation', () => {
  it('asks the payment service to cancel a pending session', async () => {
    const { response, paymentClient } = await cancel();
    expect(response.status).toBe(200);
    expect(paymentClient).toHaveBeenCalledWith(expect.objectContaining({
      path: `/internal/v1/payment-sessions/${sessionId}/cancel`, method: 'POST', scope: 'payments:write',
    }));
  });

  it.each(['succeeded', 'failed', 'expired'])('leaves a %s session untouched', async (status) => {
    const { response, paymentClient } = await cancel({ status });
    expect(response.body.status).toBe(status);
    expect(paymentClient).not.toHaveBeenCalled();
  });

  it('returns 404 for a booking the customer does not own', async () => {
    const { response, paymentClient } = await cancel({ booking: null });
    expect(response.status).toBe(404);
    expect(paymentClient).not.toHaveBeenCalled();
  });

  it('returns 404 for an unknown session', async () => {
    const { response } = await cancel({ session: null });
    expect(response.status).toBe(404);
  });

  it('passes through a rejected cancellation', async () => {
    const error = Object.assign(new Error('rejected'), { status: 409, payload: { error: { code: 'PAYMENT_CANCEL_REJECTED' } } });
    const { response } = await cancel({ paymentClient: vi.fn().mockRejectedValue(error) });
    expect(response.status).toBe(409);
    expect(response.body.code).toBe('PAYMENT_CANCEL_REJECTED');
  });

  it('reconciles a cancelled SePay return with a valid short-lived capability', async () => {
    const { response, paymentClient } = await cancel({ paymentReturn: true });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ accepted: true });
    expect(paymentClient).toHaveBeenCalledWith(expect.objectContaining({
      path: `/internal/v1/payment-sessions/${sessionId}/cancel`, method: 'POST', scope: 'payments:write',
    }));
  });

  it('rejects an invalid return capability without calling Payment Service', async () => {
    const { response, paymentClient } = await cancel({
      paymentReturn: true,
      signature: '0'.repeat(64),
    });
    expect(response.status).toBe(401);
    expect(response.body.code).toBe('INVALID_PAYMENT_RETURN');
    expect(paymentClient).not.toHaveBeenCalled();
  });

  it('rejects an expired return capability without calling Payment Service', async () => {
    const app = express();
    const api = express.Router();
    const paymentClient = vi.fn().mockResolvedValue({});
    registerBookingRoutes(api, { jwtSecret, paymentClient, paymentReturnSecret });
    app.use(express.json());
    app.use(api);
    app.use((error, _req, res, _next) => res.status(error.status ?? 500).json({ code: error.code }));
    app.locals.db = () => ({ where: () => ({ first: async () => ({ id: sessionId, booking_id: bookingId, status: 'pending' }) }) });

    const expiresAt = String(Math.floor(Date.now() / 1000) - 1);
    const signature = createHmac('sha256', paymentReturnSecret)
      .update(`sepay-cancel-return:v1\n${bookingId}\n${sessionId}\n${expiresAt}`)
      .digest('hex');
    const response = await request(app)
      .post(`/bookings/${bookingId}/payment-sessions/${sessionId}/cancel-return`)
      .send({ expiresAt, signature });

    expect(response.status).toBe(401);
    expect(paymentClient).not.toHaveBeenCalled();
  });
});
