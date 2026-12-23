import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { issueAccessToken } from '../src/auth/security.js';
import { registerBookingRoutes } from '../src/booking/routes.js';

const jwtSecret = 'payment-cancel-test-secret-at-least-32-bytes';
const bookingId = '7ea820de-4ddd-4b9a-b276-9114b202ee01';
const userId = '7ea820de-4ddd-4b9a-b276-9114b202ee02';
const sessionId = '7ea820de-4ddd-4b9a-b276-9114b202ee03';

async function cancel({ status = 'pending', booking = { id: bookingId }, session, paymentClient = vi.fn().mockResolvedValue({}) } = {}) {
  const row = session === undefined
    ? { id: sessionId, booking_id: bookingId, status, amount: 85_000, currency: 'VND', expires_at: new Date(Date.now() + 60_000) }
    : session;
  const rows = { users: { id: userId }, bookings: booking, core_payment_sessions: row };
  const app = express();
  const api = express.Router();
  registerBookingRoutes(api, { jwtSecret, paymentClient });
  app.use(api);
  app.use((error, _req, res, _next) => res.status(error.status ?? 500).json({ code: error.code }));
  app.locals.db = (table) => {
    const query = { where: () => query, whereNotNull: () => query, first: async () => rows[table] };
    return query;
  };
  const token = await issueAccessToken({ id: userId, role: 'customer' }, { secret: jwtSecret });
  const response = await request(app)
    .post(`/bookings/${bookingId}/payment-sessions/${sessionId}/cancel`)
    .set('Authorization', `Bearer ${token}`);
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
});
