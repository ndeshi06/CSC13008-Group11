import { createHash, createHmac, randomUUID } from 'node:crypto';
import { SePayPgClient } from 'sepay-pg-node';
import { config } from './config.js';
import { ManagementError } from './shared-errors.js';

function hash(value) {
  return createHash('sha256').update(value).digest();
}

function expires(attempt, now = Date.now()) {
  return new Date(
    now + Math.min(6 * 60 * 60_000, 30_000 * (2 ** Math.max(0, attempt - 1)))
  );
}

function createInvoiceNumber(id) {
  return `DH${id.replaceAll('-', '').toUpperCase()}`;
}

function getSePayClient() {
  const { merchantId, secretKey, env } = config.sepay;

  if (!merchantId || !secretKey) {
    return null;
  }

  return new SePayPgClient({
    env,
    merchant_id: merchantId,
    secret_key: secretKey,
  });
}

export function resolveSePayRedirectUrl(
  bookingId,
  rawUrl = config.sepay.successUrl
) {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) {
    return undefined;
  }

  const encodedBookingId = encodeURIComponent(String(bookingId));

  if (trimmed.includes('{bookingId}')) {
    return trimmed.replaceAll('{bookingId}', encodedBookingId);
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.pathname === '/' && !parsed.search && !parsed.hash) {
      parsed.pathname = `/bookings/${encodedBookingId}/success`;
      return parsed.toString();
    }
    return trimmed;
  } catch {
    return trimmed;
  }
}

function withCheckoutResult(rawUrl, result) {
  if (!rawUrl) return rawUrl;
  const url = new URL(rawUrl);
  url.searchParams.set('checkout', result);
  return url.toString();
}

export function getCheckoutData(row, options = {}) {
  const client = options.client ?? getSePayClient();

  if (
    !client ||
    !row.sepay_order_invoice_number ||
    Number(row.amount) <= 0 ||
    row.currency !== 'VND'
  ) {
    return {
      checkoutUrl: null,
      checkoutFields: null,
    };
  }

  const returnUrl = resolveSePayRedirectUrl(
    row.booking_id,
    options.successUrl ?? config.sepay.successUrl
  );

  const fields = client.checkout.initOneTimePaymentFields({
    operation: 'PURCHASE',
    payment_method: 'BANK_TRANSFER',
    order_invoice_number: row.sepay_order_invoice_number,
    order_amount: Number(row.amount),
    currency: 'VND',
    order_description: `Cinema booking ${row.booking_id}`,
    success_url: withCheckoutResult(returnUrl, 'success'),
    error_url: withCheckoutResult(returnUrl, 'error'),
    cancel_url: withCheckoutResult(returnUrl, 'cancelled'),
  });

  // Preserve the exact field order generated and signed by the SePay SDK.
  // JSONB preserves array order, unlike object key order.
  const checkoutFields = Object.entries(fields).map(([name, value]) => ({
    name,
    value: String(value),
  }));

  return {
    checkoutUrl: client.checkout.initCheckoutUrl(),
    checkoutFields,
  };
}

function dto(row) {
  const checkout =
    row.status === 'pending'
      ? getCheckoutData(row)
      : { checkoutUrl: null, checkoutFields: null };

  return {
    id: row.id,
    bookingId: row.booking_id,
    status: row.status,
    amount: Number(row.amount),
    currency: row.currency,
    expiresAt: row.expires_at.toISOString(),
    checkoutUrl: checkout.checkoutUrl,
    checkoutFields: checkout.checkoutFields,
  };
}

async function ensureSePayCheckout(trx, row) {
  if (row.sepay_order_invoice_number) {
    return row;
  }

  const invoice = createInvoiceNumber(row.id);

  const [updated] = await trx('payment_sessions')
    .where({ id: row.id })
    .update({ sepay_order_invoice_number: invoice })
    .returning('*');

  return updated;
}

async function makeEvent(trx, session, status, now = new Date()) {
  const eventId = randomUUID();

  const payload = {
    eventId,
    paymentSessionId: session.id,
    bookingId: session.booking_id,
    status,
    amount: Number(session.amount),
    currency: session.currency,
    occurredAt: now.toISOString(),
  };

  await trx('payment_webhook_outbox').insert({
    event_id: eventId,
    payment_session_id: session.id,
    payload,
  });
}

export async function createPaymentSession(db, input, key) {
  const keyHash = hash(key.toLowerCase());
  const requestHash = hash(JSON.stringify(input));

  return db.transaction(async (trx) => {
    await trx.raw(
      'select pg_advisory_xact_lock(hashtextextended(?, 0))',
      [key.toLowerCase()]
    );

    const old = await trx('payment_idempotency_keys')
      .where({ key_hash: keyHash })
      .forUpdate()
      .first();

    if (old) {
      if (
        old.operation !== 'create' ||
        !old.request_hash.equals(requestHash)
      ) {
        throw new ManagementError(
          409,
          'IDEMPOTENCY_CONFLICT',
          'Idempotency-Key was used for a different request.'
        );
      }

      let row = await trx('payment_sessions')
        .where({ id: old.payment_session_id })
        .first();

      row = await ensureSePayCheckout(trx, row);

      return dto(row);
    }

    const existing = await trx('payment_sessions')
      .where({ id: input.id })
      .forUpdate()
      .first();

    let row = existing;

    if (row) {
      if (
        row.booking_id !== input.bookingId ||
        Number(row.amount) !== input.amount ||
        row.currency !== input.currency ||
        row.expires_at.toISOString() !==
          new Date(input.expiresAt).toISOString()
      ) {
        throw new ManagementError(
          409,
          'IDEMPOTENCY_CONFLICT',
          'Payment session ID has different details.'
        );
      }
    } else {
      const [created] = await trx('payment_sessions')
        .insert({
          id: input.id,
          booking_id: input.bookingId,
          status: 'pending',
          amount: input.amount,
          currency: input.currency,
          expires_at: input.expiresAt,
          sepay_order_invoice_number: createInvoiceNumber(input.id),
        })
        .returning('*');

      row = created;
    }

    row = await ensureSePayCheckout(trx, row);

    await trx('payment_idempotency_keys').insert({
      key_hash: keyHash,
      request_hash: requestHash,
      payment_session_id: row.id,
      operation: 'create',
      expires_at: new Date(Date.now() + 24 * 60 * 60_000),
    });

    return dto(row);
  });
}

export function createWebhookWorker({
  db,
  fetchImpl = fetch,
  env = process.env,
}) {
  let running = false;

  return async function deliverOne() {
    if (!db || running) return false;

    running = true;

    try {
      const row = await db.transaction(async (trx) => {
        const event = await trx('payment_webhook_outbox')
          .whereIn('status', ['queued', 'failed'])
          .where('available_at', '<=', new Date())
          .orderBy('created_at')
          .forUpdate()
          .skipLocked()
          .first();

        if (!event) return null;

        const attemptCount = event.attempt_count + 1;

        await trx('payment_webhook_outbox')
          .where({ event_id: event.event_id })
          .update({
            status: 'failed',
            attempt_count: attemptCount,
            available_at: expires(attemptCount),
          });

        return { ...event, attempt_count: attemptCount };
      });

      if (!row) return false;

      const secret = env.PAYMENT_WEBHOOK_SECRET;
      const baseUrl = env.CORE_API_INTERNAL_URL ?? 'http://core-api:3000';

      if (
        !secret ||
        Buffer.byteLength(secret) < 32 ||
        (!env.PAYMENT_CORE_WEBHOOK_URL && !baseUrl)
      ) {
        return true;
      }

      const rawBody = JSON.stringify(row.payload);
      const timestamp = String(Math.floor(Date.now() / 1000));
      const signature = createHmac('sha256', secret)
        .update(`${timestamp}.${rawBody}`)
        .digest('hex');

      try {
        const response = await fetchImpl(
          env.PAYMENT_CORE_WEBHOOK_URL ??
            `${baseUrl}/api/v1/internal/v1/payments/webhook`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Event-Id': row.event_id,
              'X-Timestamp': timestamp,
              'X-Signature': signature,
            },
            body: rawBody,
            signal: AbortSignal.timeout(5_000),
          }
        );

        if (response.ok || response.status === 204) {
          await db('payment_webhook_outbox')
            .where({ event_id: row.event_id })
            .update({
              status: 'sent',
              sent_at: new Date(),
            });
        }
      } catch {
        // Retry from the durable outbox.
      }

      return true;
    } finally {
      running = false;
    }
  };
}

export async function expirePaymentSessions(db) {
  const sessions = await db.transaction(async (trx) => {
    const now = new Date();

    const rows = await trx('payment_sessions')
      .where({ status: 'pending' })
      .where('expires_at', '<=', now)
      .forUpdate()
      .skipLocked()
      .select('*');

    const result = [];

    for (const session of rows) {
      const [updated] = await trx('payment_sessions')
        .where({ id: session.id })
        .update(
          {
            status: 'expired',
            updated_at: now,
          },
          ['*']
        );

      await makeEvent(trx, updated, 'expired', now);
      result.push(session.id);
    }

    return result;
  });

  return sessions.length;
}

function withTimeout(promise, ms = 2_000) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('SePay request timed out.')), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

async function cancelSePayOrder(client, invoice) {
  if (!client || !invoice) return false;

  try {
    await withTimeout(client.order.cancel(invoice));
    return true;
  } catch {
    try {
      const response = await withTimeout(client.order.all({ q: invoice }));
      return Boolean(response?.data?.data?.some((order) =>
        order.order_invoice_number === invoice && order.order_status === 'CANCELLED'));
    } catch {
      return false;
    }
  }
}

export async function cancelPaymentSession(db, id, { client = getSePayClient() } = {}) {
  return db.transaction(async (trx) => {
    const session = await trx('payment_sessions').where({ id }).forUpdate().first();

    if (!session) {
      throw new ManagementError(404, 'PAYMENT_SESSION_NOT_FOUND', 'Payment session not found.');
    }

    if (session.status !== 'pending') return dto(session);

    if (!await cancelSePayOrder(client, session.sepay_order_invoice_number)) {
      throw new ManagementError(409, 'PAYMENT_CANCEL_REJECTED', 'SePay did not confirm the cancellation.');
    }

    const now = new Date();
    const [updated] = await trx('payment_sessions')
      .where({ id: session.id })
      .update({ status: 'failed', updated_at: now })
      .returning('*');

    await makeEvent(trx, updated, 'failed', now);

    return dto(updated);
  });
}

function safeIpnLogValue(value) {
  if (typeof value !== 'string') {
    return null;
  }

  return value.replace(/[\r\n\t]/g, '').slice(0, 100);
}

function logSePayIpn(result, reason, invoiceNumber, transactionId) {
  console.info(JSON.stringify({
    timestamp: new Date().toISOString(),
    service: 'payment',
    event: 'sepay_ipn',
    result,
    reason,
    invoiceNumber: safeIpnLogValue(invoiceNumber),
    transactionId: safeIpnLogValue(transactionId),
  }));
}

export async function processSePayIpn(db, payload) {
  const order = payload?.order;
  const transaction = payload?.transaction;

  const invoice = order?.order_invoice_number;
  const transactionId = transaction?.transaction_id || transaction?.id;

  const logRejected = (status, code, message) => {
    logSePayIpn('rejected', code, invoice, transactionId);
    return new ManagementError(status, code, message);
  };

  if (payload?.notification_type !== 'ORDER_PAID') {
    logSePayIpn('ignored', 'UNSUPPORTED_NOTIFICATION', invoice, transactionId);
    return { ignored: true };
  }

  if (
    order?.order_status !== 'CAPTURED' ||
    transaction?.transaction_status !== 'APPROVED' ||
    transaction?.transaction_type !== 'PAYMENT' ||
    order?.order_currency !== 'VND' ||
    transaction?.transaction_currency !== 'VND'
  ) {
    throw logRejected(
      422,
      'INVALID_SEPAY_PAYMENT',
      'SePay payment notification is invalid.'
    );
  }

  const amount = Number(order.order_amount);
  const transactionAmount = Number(transaction.transaction_amount);

  if (
    typeof invoice !== 'string' ||
    !invoice ||
    typeof transactionId !== 'string' ||
    !transactionId ||
    !Number.isSafeInteger(amount) ||
    amount <= 0 ||
    amount !== transactionAmount
  ) {
    throw logRejected(
      422,
      'INVALID_SEPAY_PAYMENT',
      'SePay payment details do not match.'
    );
  }

  try {
    return await db.transaction(async (trx) => {
      const session = await trx('payment_sessions')
        .where({ sepay_order_invoice_number: invoice })
        .forUpdate()
        .first();

      if (!session) {
        throw logRejected(
          404,
          'PAYMENT_SESSION_NOT_FOUND',
          'Payment session not found.'
        );
      }

      if (Number(session.amount) !== amount) {
        throw logRejected(
          422,
          'PAYMENT_AMOUNT_MISMATCH',
          'Payment amount does not match.'
        );
      }

      const existing = await trx('payment_sessions')
        .where({ sepay_transaction_id: transactionId })
        .first();

      if (existing) {
        if (existing.id !== session.id) {
          throw logRejected(
            409,
            'SEPAY_TRANSACTION_CONFLICT',
            'Transaction is already assigned to another payment.'
          );
        }

        logSePayIpn('duplicate', 'TRANSACTION_ALREADY_PROCESSED', invoice, transactionId);
        return { duplicate: true };
      }

      if (session.status !== 'pending') {
        throw logRejected(
          409,
          'PAYMENT_SESSION_FINAL',
          'Payment session is already final.'
        );
      }

      const now = new Date();

      if (session.expires_at <= now) {
        throw logRejected(
          409,
          'PAYMENT_SESSION_EXPIRED',
          'Payment session has expired.'
        );
      }

      const [updated] = await trx('payment_sessions')
        .where({ id: session.id })
        .update({
          status: 'succeeded',
          sepay_transaction_id: transactionId,
          updated_at: now,
        })
        .returning('*');

      await makeEvent(trx, updated, 'succeeded', now);

      logSePayIpn('success', 'PAYMENT_PROCESSED', invoice, transactionId);
      return { received: true };
    });
  } catch (error) {
    if (!(error instanceof ManagementError)) {
      logSePayIpn('failed', 'INTERNAL_ERROR', invoice, transactionId);
    }

    throw error;
  }
}