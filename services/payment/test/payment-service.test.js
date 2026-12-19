import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { paymentWebhookSchema } from '../../api/src/internal/payment-webhook.js';
import { expirePaymentSessions } from '../src/payment-service.js';

function expiredSessionDatabase() {
  const session = {
    id: randomUUID(),
    booking_id: randomUUID(),
    status: 'pending',
    amount: 125_000,
    currency: 'VND',
    expires_at: new Date(Date.now() - 60_000),
  };
  const outbox = [];
  const trx = (table) => {
    const query = {
      where() { return query; },
      whereIn() { return query; },
      forUpdate() { return query; },
      skipLocked() { return query; },
      select() { return Promise.resolve(table === 'payment_sessions' ? [session] : []); },
      update(values, returning) {
        Object.assign(session, values);
        return Promise.resolve(returning ? [{ ...session }] : 1);
      },
      insert(row) {
        outbox.push(row);
        return Promise.resolve([row]);
      },
    };
    return query;
  };
  return { db: { transaction: (callback) => callback(trx) }, outbox, session };
}

test('expirePaymentSessions enqueues a Core-compatible expired webhook event', async () => {
  const { db, outbox, session } = expiredSessionDatabase();

  assert.equal(await expirePaymentSessions(db), 1);
  assert.equal(session.status, 'expired');
  assert.equal(outbox.length, 1);
  assert.deepEqual(paymentWebhookSchema.parse(outbox[0].payload), outbox[0].payload);
  assert.equal(outbox[0].payload.status, 'expired');
  assert.equal(outbox[0].payload.paymentSessionId, session.id);
  assert.equal(outbox[0].payload.bookingId, session.booking_id);
});
