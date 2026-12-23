import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { SePayPgClient } from 'sepay-pg-node';
import { paymentWebhookSchema } from '../../api/src/internal/payment-webhook.js';
import { resolveSePaySuccessUrl } from '../src/config.js';
import {
  cancelPaymentSession,
  createPaymentReturnSignature,
  expirePaymentSessions,
  getCheckoutData,
  processSePayIpn,
  resolveSePayRedirectUrl,
} from '../src/payment-service.js';

test('SePay returns to the public app URL unless an override is provided', () => {
  const publicAppUrl = 'http://127.0.0.1:5174';
  assert.equal(
    resolveSePaySuccessUrl({ PUBLIC_APP_URL: publicAppUrl, SEPAY_SUCCESS_URL: '' }),
    `${publicAppUrl}/`
  );
  assert.equal(
    resolveSePaySuccessUrl({
      PUBLIC_APP_URL: publicAppUrl,
      SEPAY_SUCCESS_URL: `${publicAppUrl}/checkout/return`,
    }),
    `${publicAppUrl}/checkout/return`
  );
});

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

function sepayPayload(overrides = {}) {
  return {
    notification_type: 'ORDER_PAID',
    order: {
      order_invoice_number: 'INV-TEST-001',
      order_status: 'CAPTURED',
      order_amount: 125000,
      order_currency: 'VND',
      ...overrides.order,
    },
    transaction: {
      transaction_id: 'TX-TEST-001',
      transaction_status: 'APPROVED',
      transaction_type: 'PAYMENT',
      transaction_amount: 125000,
      transaction_currency: 'VND',
      ...overrides.transaction,
    },
  };
}

function ipnDatabase({
  sessions,
  initialOutbox = [],
} = {}) {
  const rows = sessions ?? [{
    id: randomUUID(),
    booking_id: randomUUID(),
    status: 'pending',
    amount: 125000,
    currency: 'VND',
    expires_at: new Date(Date.now() + 60_000),
    sepay_order_invoice_number: 'INV-TEST-001',
    sepay_transaction_id: null,
  }];

  const outbox = [...initialOutbox];

  const trx = (table) => {
    const filters = [];
    let updateValues = null;

    const query = {
      where(condition, operator, value) {
        if (typeof condition === 'object') {
          for (const [key, expected] of Object.entries(condition)) {
            filters.push((row) => row[key] === expected);
          }
        } else {
          filters.push((row) => {
            if (operator === '<=') return row[condition] <= value;
            return row[condition] === operator;
          });
        }
        return query;
      },

      forUpdate() {
        return query;
      },

      first() {
        return Promise.resolve(
          (table === 'payment_sessions' ? rows : outbox)
            .find((row) => filters.every((filter) => filter(row))) ?? undefined
        );
      },

      update(values) {
        updateValues = values;
        return query;
      },

      returning() {
        const target = table === 'payment_sessions' ? rows : outbox;
        const matched = target.filter((row) =>
          filters.every((filter) => filter(row))
        );

        for (const row of matched) {
          Object.assign(row, updateValues);
        }

        return Promise.resolve(matched.map((row) => ({ ...row })));
      },

      insert(row) {
        outbox.push(row);
        return Promise.resolve([row]);
      },
    };

    return query;
  };

  return {
    db: Object.assign((table) => trx(table), {
      transaction: (callback) => callback(trx),
    }),
    sessions: rows,
    outbox,
  };
}

test('processSePayIpn rejects unsupported order status', async () => {
  const { db } = ipnDatabase();

  await assert.rejects(
    processSePayIpn(db, sepayPayload({
      order: { order_status: 'PENDING' },
    })),
    { code: 'INVALID_SEPAY_PAYMENT' }
  );
});

test('processSePayIpn rejects unsupported transaction status', async () => {
  const { db } = ipnDatabase();

  await assert.rejects(
    processSePayIpn(db, sepayPayload({
      transaction: { transaction_status: 'PENDING' },
    })),
    { code: 'INVALID_SEPAY_PAYMENT' }
  );
});

test('processSePayIpn rejects mismatched transaction amount', async () => {
  const { db } = ipnDatabase();

  await assert.rejects(
    processSePayIpn(db, sepayPayload({
      transaction: { transaction_amount: 100000 },
    })),
    { code: 'INVALID_SEPAY_PAYMENT' }
  );
});

test('processSePayIpn rejects payment session amount mismatch', async () => {
  const { db } = ipnDatabase({
    sessions: [{
      id: randomUUID(),
      booking_id: randomUUID(),
      status: 'pending',
      amount: 100000,
      currency: 'VND',
      expires_at: new Date(Date.now() + 60_000),
      sepay_order_invoice_number: 'INV-TEST-001',
      sepay_transaction_id: null,
    }],
  });

  await assert.rejects(
    processSePayIpn(db, sepayPayload()),
    { code: 'PAYMENT_AMOUNT_MISMATCH' }
  );
});

test('processSePayIpn recognizes duplicate transaction for same session', async () => {
  const session = {
    id: randomUUID(),
    booking_id: randomUUID(),
    status: 'succeeded',
    amount: 125000,
    currency: 'VND',
    expires_at: new Date(Date.now() + 60_000),
    sepay_order_invoice_number: 'INV-TEST-001',
    sepay_transaction_id: 'TX-TEST-001',
  };

  const { db, outbox } = ipnDatabase({ sessions: [session] });

  const result = await processSePayIpn(db, sepayPayload());

  assert.deepEqual(result, { duplicate: true });
  assert.equal(outbox.length, 0);
});

test('processSePayIpn rejects transaction assigned to another session', async () => {
  const sessions = [
    {
      id: randomUUID(),
      booking_id: randomUUID(),
      status: 'pending',
      amount: 125000,
      currency: 'VND',
      expires_at: new Date(Date.now() + 60_000),
      sepay_order_invoice_number: 'INV-TEST-001',
      sepay_transaction_id: null,
    },
    {
      id: randomUUID(),
      booking_id: randomUUID(),
      status: 'succeeded',
      amount: 125000,
      currency: 'VND',
      expires_at: new Date(Date.now() + 60_000),
      sepay_order_invoice_number: 'INV-TEST-002',
      sepay_transaction_id: 'TX-TEST-001',
    },
  ];

  const { db } = ipnDatabase({ sessions });

  await assert.rejects(
    processSePayIpn(db, sepayPayload()),
    { code: 'SEPAY_TRANSACTION_CONFLICT' }
  );
});

test('processSePayIpn rejects expired payment session', async () => {
  const { db } = ipnDatabase({
    sessions: [{
      id: randomUUID(),
      booking_id: randomUUID(),
      status: 'pending',
      amount: 125000,
      currency: 'VND',
      expires_at: new Date(Date.now() - 60_000),
      sepay_order_invoice_number: 'INV-TEST-001',
      sepay_transaction_id: null,
    }],
  });

  await assert.rejects(
    processSePayIpn(db, sepayPayload()),
    { code: 'PAYMENT_SESSION_EXPIRED' }
  );
});

test('processSePayIpn updates session and enqueues Core-compatible webhook', async () => {
  const { db, sessions, outbox } = ipnDatabase();

  const result = await processSePayIpn(db, sepayPayload());

  assert.deepEqual(result, { received: true });
  assert.equal(sessions[0].status, 'succeeded');
  assert.equal(sessions[0].sepay_transaction_id, 'TX-TEST-001');

  assert.equal(outbox.length, 1);
  assert.deepEqual(
    paymentWebhookSchema.parse(outbox[0].payload),
    outbox[0].payload
  );

  assert.equal(outbox[0].payload.status, 'succeeded');
  assert.equal(outbox[0].payload.paymentSessionId, sessions[0].id);
  assert.equal(outbox[0].payload.bookingId, sessions[0].booking_id);
});

test('resolveSePayRedirectUrl maps root origins and templates to the booking result route', () => {
  const bookingId = '7ea820de-4ddd-4b9a-b276-9114b202ee01';

  assert.equal(
    resolveSePayRedirectUrl(bookingId, 'http://localhost:8080'),
    `http://localhost:8080/bookings/${bookingId}/success`
  );
  assert.equal(
    resolveSePayRedirectUrl(bookingId, 'http://localhost:5173/'),
    `http://localhost:5173/bookings/${bookingId}/success`
  );
  assert.equal(
    resolveSePayRedirectUrl(bookingId, 'https://cinema.example.com/orders/{bookingId}/done'),
    `https://cinema.example.com/orders/${bookingId}/done`
  );
  assert.equal(
    resolveSePayRedirectUrl(bookingId, 'https://cinema.example.com/custom-return'),
    'https://cinema.example.com/custom-return'
  );
});

test('getCheckoutData signs booking-scoped success_url, error_url, and cancel_url', () => {
  const bookingId = randomUUID();
  const paymentSessionId = randomUUID();
  const returnSecret = 'payment-return-test-secret-at-least-32-bytes';
  const client = new SePayPgClient({
    env: 'sandbox',
    merchant_id: 'SP-TEST-MERCHANT',
    secret_key: 'test-secret-key-for-signature',
  });

  const checkout = getCheckoutData(
    {
      id: paymentSessionId,
      booking_id: bookingId,
      amount: 125000,
      currency: 'VND',
      sepay_order_invoice_number: 'INV-TEST-URL-001',
    },
    {
      client,
      returnSecret,
      successUrl: 'http://localhost:8080/',
    }
  );

  const expectedUrl = `http://localhost:8080/bookings/${bookingId}/success`;
  const fieldsByName = Object.fromEntries(
    checkout.checkoutFields.map(({ name, value }) => [name, value])
  );

  assert.equal(checkout.checkoutUrl, 'https://pay-sandbox.sepay.vn/v1/checkout/init');
  const cancelUrl = new URL(fieldsByName.cancel_url);
  const returnExpiresAt = cancelUrl.searchParams.get('paymentReturnExpiresAt');
  const returnSignature = cancelUrl.searchParams.get('paymentReturnSignature');
  assert.equal(cancelUrl.origin + cancelUrl.pathname, expectedUrl);
  assert.equal(cancelUrl.searchParams.get('checkout'), 'cancelled');
  assert.equal(cancelUrl.searchParams.get('paymentSessionId'), paymentSessionId);
  assert.equal(
    returnSignature,
    createPaymentReturnSignature({
      bookingId,
      paymentSessionId,
      expiresAt: returnExpiresAt,
      secret: returnSecret,
    })
  );

  for (const result of ['success', 'error']) {
    const url = new URL(fieldsByName[`${result}_url`]);
    assert.equal(url.searchParams.get('checkout'), result);
    assert.equal(url.searchParams.get('paymentSessionId'), paymentSessionId);
    assert.equal(url.searchParams.has('paymentReturnSignature'), false);
  }
  assert.ok(fieldsByName.signature && fieldsByName.signature.length > 10);
});

function cancelDatabase(status = 'pending') {
  const state = ipnDatabase();
  Object.assign(state.sessions[0], {
    status,
    sepay_order_invoice_number: 'INV-TEST-001',
  });
  state.session = state.sessions[0];
  return state;
}

function orderClient({ cancels, status }) {
  return {
    order: {
      cancel: async () => { if (!cancels) throw new Error('rejected'); },
      all: async () => ({ data: { data: [{ order_invoice_number: 'INV-TEST-001', order_status: status }] } }),
    },
  };
}

test('cancel marks the session failed only when SePay confirms it', async () => {
  for (const client of [orderClient({ cancels: true }), orderClient({ cancels: false, status: 'CANCELLED' })]) {
    const { db, outbox, session } = cancelDatabase();
    await cancelPaymentSession(db, session.id, { client });
    assert.equal(session.status, 'failed');
    assert.equal(outbox.length, 1);
    assert.deepEqual(paymentWebhookSchema.parse(outbox[0].payload), outbox[0].payload);
  }

  const { db, outbox, session } = cancelDatabase();
  await assert.rejects(
    cancelPaymentSession(db, session.id, { client: orderClient({ cancels: false, status: 'CAPTURED' }) }),
    { code: 'PAYMENT_CANCEL_REJECTED' },
  );
  assert.equal(session.status, 'pending');
  assert.equal(outbox.length, 0);
});

test('cancel never overwrites a succeeded session', async () => {
  const { db, outbox, session } = cancelDatabase('succeeded');
  const result = await cancelPaymentSession(db, session.id, { client: orderClient({ cancels: true }) });
  assert.equal(result.status, 'succeeded');
  assert.equal(outbox.length, 0);
});

test('a successful IPN commits while SePay cancellation is still in flight', async () => {
  const state = cancelDatabase();
  const session = state.sessions[0];
  const transaction = state.db.transaction;
  let transactionCount = 0;
  state.db.transaction = (callback) => {
    transactionCount += 1;
    return transaction(callback);
  };

  let markCancelStarted;
  const cancelStarted = new Promise((resolve) => { markCancelStarted = resolve; });
  let confirmCancel;
  const cancelConfirmation = new Promise((resolve) => { confirmCancel = resolve; });
  const cancellation = cancelPaymentSession(state.db, session.id, {
    client: {
      order: {
        cancel: () => {
          markCancelStarted();
          return cancelConfirmation;
        },
        all: async () => ({ data: { data: [] } }),
      },
    },
  });

  await cancelStarted;
  assert.equal(transactionCount, 0, 'cancel should not open a transaction before the SePay response');

  await processSePayIpn(state.db, sepayPayload());
  assert.equal(session.status, 'succeeded');
  assert.equal(state.outbox.length, 1);

  confirmCancel();
  const result = await cancellation;
  assert.equal(result.status, 'succeeded');
  assert.equal(session.status, 'succeeded');
  assert.equal(state.outbox.length, 1, 'cancel must not enqueue a failed event over success');
});
