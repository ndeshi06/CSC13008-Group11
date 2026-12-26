import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { optionalAuthenticate } from '../auth/middleware.js';
import { verifyAccessToken, hashOpaqueToken, createOpaqueToken } from '../auth/security.js';
import { ManagementError } from '../management/errors.js';
import { createTicketQrPayload } from '../management/ticket-security.js';
import { callInternalService, paymentServiceConfig } from '../internal/service-client.js';
import { isUuid } from '../query-validation.js';
import { readShowtimeSummary } from './booking-repository.js';

const checkoutSchema = z.object({
  combos: z.array(z.object({ comboId: z.string().uuid(), quantity: z.number().int().min(1).max(20) }).strict()).max(20),
  contact: z.object({
    fullName: z.string().trim().min(2).max(100),
    email: z.string().trim().email().max(254),
    phone: z.string().regex(/^\+?[0-9]{9,15}$/),
  }).strict(),
}).strict();
const lookupSchema = z.object({ bookingCode: z.string().trim().min(8).max(32), email: z.string().trim().email().max(254) }).strict();
const paymentReturnSchema = z.object({
  expiresAt: z.string().regex(/^\d{10}$/),
  signature: z.string().regex(/^[0-9a-f]{64}$/i),
}).strict();

function fail(status, code, message, details) {
  throw new ManagementError(status, code, message, details);
}

function tokenFrom(req) {
  return req.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1] ?? null;
}

async function ownedBooking(db, req, bookingId, jwtSecret) {
  if (!isUuid(bookingId)) fail(400, 'BAD_REQUEST', 'bookingId must be a UUID.');
  const token = tokenFrom(req);
  if (!token) fail(401, 'UNAUTHENTICATED', 'A booking access token is required.');
  try {
    const claims = await verifyAccessToken(token, { secret: jwtSecret });
    const user = await db('users').where({ id: claims.sub, is_active: true })
      .whereNotNull('email_verified_at').first('id');
    if (!user) fail(401, 'UNAUTHENTICATED', 'A valid access token is required.');
    const row = await db('bookings').where({ id: bookingId.toLowerCase(), user_id: user.id }).first('*');
    if (!row) fail(404, 'NOT_FOUND', 'Booking not found.');
    return row;
  } catch (error) {
    if (error instanceof ManagementError) throw error;
  }
  if (token.includes('.')) fail(401, 'UNAUTHENTICATED', 'A valid access token is required.');
  const row = await db('bookings').where({ id: bookingId.toLowerCase() }).first('*');
  if (!row) fail(404, 'NOT_FOUND', 'Booking not found.');
  if (row.user_id) fail(404, 'NOT_FOUND', 'Booking not found.');
  const tokenHash = hashOpaqueToken(token);
  if (row.guest_token_hash?.equals(tokenHash) && row.expires_at > new Date()) return row;
  const lookup = await db('booking_lookup_tokens').where({ token_hash: tokenHash, booking_id: row.id })
    .where('expires_at', '>', new Date()).first('booking_id');
  if (!lookup) fail(404, 'NOT_FOUND', 'Booking not found.');
  const allowed = (req.method === 'GET' && (req.path === `/${row.id}` || req.path === `/${row.id}/tickets`)) ||
    (req.method === 'POST' && req.path === `/${row.id}/cancel`);
  if (!allowed) fail(403, 'FORBIDDEN', 'Lookup tokens only allow reading or cancelling the matched booking.');
  return row;
}

async function bookingDto(db, booking) {
  const [seatIds, combos, showtime] = await Promise.all([
    db('booking_seats').where({ booking_id: booking.id }).orderBy('seat_id').pluck('seat_id'),
    db('booking_combos as bc').join('combos as c', 'c.id', 'bc.combo_id').where({ booking_id: booking.id })
      .select('bc.combo_id as comboId', 'c.name', 'bc.quantity', 'bc.unit_price as unitPrice'),
    readShowtimeSummary(db, booking.showtime_id),
  ]);
  const hasCheckin = await db('tickets').where({ booking_id: booking.id }).whereNotNull('checked_in_at').first('id');
  return {
    id: booking.id, bookingCode: booking.booking_code, showtimeId: booking.showtime_id,
    status: booking.status, seatIds,
    combos: combos.map((row) => ({ comboId: row.comboId, name: row.name, quantity: row.quantity, unitPrice: Number(row.unitPrice) })),
    total: Number(booking.total_amount), currency: booking.currency,
    expiresAt: booking.expires_at?.toISOString() ?? null,
    canCancel: (['held', 'pending_payment'].includes(booking.status) && booking.expires_at > new Date()) || (booking.status === 'confirmed' && !hasCheckin && Date.parse(showtime.startsAt) > Date.now() + 60 * 60_000),
    createdAt: booking.created_at.toISOString(),
    showtime,
  };
}

function dtoPayment(row) {
  return {
    id: row.id,
    bookingId: row.booking_id,
    status: row.status,
    amount: Number(row.amount),
    currency: row.currency,
    expiresAt: row.expires_at.toISOString(),
    checkoutUrl: row.checkout_url ?? null,
    checkoutFields: row.checkout_fields ?? null,
  };
}

function hasValidPaymentReturnProof({
  bookingId,
  paymentSessionId,
  expiresAt,
  signature,
  secret,
}) {
  const expiry = Number(expiresAt);
  if (
    !secret ||
    Buffer.byteLength(secret) < 32 ||
    !Number.isSafeInteger(expiry) ||
    expiry * 1000 < Date.now()
  ) {
    return false;
  }

  const expected = createHmac('sha256', secret)
    .update(
      `sepay-cancel-return:v1\n${bookingId.toLowerCase()}\n${paymentSessionId.toLowerCase()}\n${expiresAt}`
    )
    .digest();
  const provided = Buffer.from(signature, 'hex');

  return provided.length === expected.length && timingSafeEqual(provided, expected);
}

function bodyDetails(error) {
  return error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message }));
}

async function paymentCall(input, dependencies) {
  try {
    return await dependencies.paymentClient(input);
  } catch (error) {
    if (error.status && error.status < 500) {
      fail(error.status, error.payload?.error?.code ?? 'PAYMENT_REQUEST_FAILED', error.payload?.error?.message ?? 'Payment request failed.');
    }
    fail(503, 'SERVICE_UNAVAILABLE', 'Payment service is temporarily unavailable.');
  }
}

export function registerBookingRoutes(api, {
  jwtSecret = process.env.JWT_SECRET,
  ticketQrSecret = process.env.TICKET_QR_SECRET,
  paymentReturnSecret = process.env.PAYMENT_WEBHOOK_SECRET,
  paymentClient = (input) => callInternalService({ ...paymentServiceConfig(), ...input }),
} = {}) {
  const router = Router();
  router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  router.get('/:bookingId', async (req, res) => {
    const booking = await ownedBooking(req.app.locals.db, req, req.params.bookingId, jwtSecret);
    return res.json(await bookingDto(req.app.locals.db, booking));
  });
  router.patch('/:bookingId', async (req, res) => {
    const db = req.app.locals.db;
    const booking = await ownedBooking(db, req, req.params.bookingId, jwtSecret);
    const parsed = checkoutSchema.safeParse(req.body);
    if (!parsed.success) fail(422, 'VALIDATION_ERROR', 'Invalid checkout details.', bodyDetails(parsed.error));
    const input = parsed.data;
    const updated = await db.transaction(async (trx) => {
      const current = await trx('bookings').where({ id: booking.id }).forUpdate().first();
      if (current.status !== 'held' || current.expires_at <= new Date()) fail(409, 'BOOKING_NOT_EDITABLE', 'Booking is no longer editable.');
      const showtime = await trx('showtimes as st').join('rooms as r', 'r.id', 'st.room_id')
        .where('st.id', current.showtime_id).first('r.cinema_id');
      const comboIds = input.combos.map(({ comboId }) => comboId);
      const records = comboIds.length ? await trx('combos').where({ cinema_id: showtime.cinema_id, is_active: true }).whereIn('id', comboIds) : [];
      if (records.length !== new Set(comboIds).size) fail(422, 'VALIDATION_ERROR', 'One or more combos are unavailable.', [{ field: 'combos', message: 'Combo is unavailable for this cinema.' }]);
      const byId = new Map(records.map((row) => [row.id, row]));
      await trx('booking_combos').where({ booking_id: current.id }).delete();
      if (input.combos.length) await trx('booking_combos').insert(input.combos.map((entry) => ({
        booking_id: current.id, combo_id: entry.comboId, quantity: entry.quantity, unit_price: byId.get(entry.comboId).price,
      })));
      const seatTotal = await trx('booking_seats').where({ booking_id: current.id }).sum({ total: 'unit_price' }).first();
      const comboTotal = input.combos.reduce((sum, entry) => sum + byId.get(entry.comboId).price * entry.quantity, 0);
      await trx('bookings').where({ id: current.id }).update({
        total_amount: Number(seatTotal.total) + comboTotal,
        customer_name: input.contact.fullName,
        customer_email: input.contact.email.toLowerCase(),
        customer_phone: input.contact.phone,
      });
      return trx('bookings').where({ id: current.id }).first();
    });
    return res.json(await bookingDto(db, updated));
  });

  router.post('/:bookingId/payment-sessions', async (req, res) => {
    const db = req.app.locals.db;
    const booking = await ownedBooking(db, req, req.params.bookingId, jwtSecret);
    const idempotencyKey = req.get('idempotency-key');
    if (!isUuid(idempotencyKey)) fail(400, 'BAD_REQUEST', 'Idempotency-Key must be a UUID.');
    const keyHash = createHash('sha256').update(idempotencyKey.toLowerCase()).digest();
    const requestHash = createHash('sha256').update(`${booking.id}:${booking.total_amount}`).digest();
    const prepared = await db.transaction(async (trx) => {
      await trx.raw('select pg_advisory_xact_lock(hashtextextended(?, 0))', [idempotencyKey.toLowerCase()]);
      const current = await trx('bookings').where({ id: booking.id }).forUpdate().first();
      const oldKey = await trx('payment_creation_keys').where({ key_hash: keyHash }).forUpdate().first();
      if (oldKey) {
        if (!oldKey.request_hash.equals(requestHash) || oldKey.booking_id !== current.id) fail(409, 'IDEMPOTENCY_CONFLICT', 'Idempotency-Key was used for a different request.');
        return { session: await trx('core_payment_sessions').where({ id: oldKey.payment_session_id }).first(), replay: true };
      }
      if (!['held', 'pending_payment'].includes(current.status) || current.expires_at <= new Date()) fail(409, 'HOLD_EXPIRED', 'Booking hold has expired.');
      if (!current.customer_email || !current.customer_name) fail(409, 'CONTACT_REQUIRED', 'Add contact details before payment.');
      const active = await trx('core_payment_sessions').where({ booking_id: current.id, status: 'pending' }).first();
      if (active) fail(409, 'PAYMENT_ALREADY_PENDING', 'A payment session is already active.');
      const id = randomUUID();
      const now = new Date();
      const [session] = await trx('core_payment_sessions').insert({
        id, booking_id: current.id, status: 'pending', amount: current.total_amount, currency: 'VND',
        expires_at: current.expires_at, created_at: now, updated_at: now,
      }).returning('*');
      await trx('payment_creation_keys').insert({
        key_hash: keyHash, request_hash: requestHash, booking_id: current.id,
        payment_session_id: id, expires_at: new Date(now.getTime() + 24 * 60 * 60_000),
      });
      await trx('bookings').where({ id: current.id }).update({ status: 'pending_payment' });
      return { session, replay: false };
    });
    const paymentResult = await paymentCall({
      path: '/internal/v1/payment-sessions',
      method: 'POST',
      idempotencyKey,
      body: {
        id: prepared.session.id,
        bookingId: booking.id,
        amount: Number(prepared.session.amount),
        currency: 'VND',
        expiresAt: prepared.session.expires_at.toISOString(),
      },
      audience: 'payment',
      scope: 'payments:write',
      apiKey: process.env.PAYMENT_SERVICE_API_KEY,
      privateKey: process.env.CORE_SERVICE_PRIVATE_KEY,
    }, { paymentClient });

    if (paymentResult) {
      await db('core_payment_sessions')
        .where({ id: prepared.session.id })
        .update({
          checkout_url: paymentResult.checkoutUrl ?? null,
          checkout_fields: paymentResult.checkoutFields == null
            ? null
            : JSON.stringify(paymentResult.checkoutFields),
          updated_at: new Date(),
        });
    }

    const updatedSession = await db('core_payment_sessions')
      .where({ id: prepared.session.id })
      .first();

    return res
      .status(prepared.replay ? 200 : 201)
      .json(dtoPayment(updatedSession));
  });

  router.get('/:bookingId/payment-sessions/:paymentSessionId', async (req, res) => {
    const db = req.app.locals.db;
    const booking = await ownedBooking(db, req, req.params.bookingId, jwtSecret);
    if (!isUuid(req.params.paymentSessionId)) fail(400, 'BAD_REQUEST', 'paymentSessionId must be a UUID.');
    const session = await db('core_payment_sessions').where({ id: req.params.paymentSessionId.toLowerCase(), booking_id: booking.id }).first();
    if (!session) fail(404, 'NOT_FOUND', 'Payment session not found.');
    return res.json(dtoPayment(session));
  });

  router.post('/:bookingId/payment-sessions/:paymentSessionId/cancel', async (req, res) => {
    const db = req.app.locals.db;
    const booking = await ownedBooking(db, req, req.params.bookingId, jwtSecret);
    if (!isUuid(req.params.paymentSessionId)) fail(400, 'BAD_REQUEST', 'paymentSessionId must be a UUID.');
    const session = await db('core_payment_sessions').where({ id: req.params.paymentSessionId.toLowerCase(), booking_id: booking.id }).first();
    if (!session) fail(404, 'NOT_FOUND', 'Payment session not found.');
    if (session.status === 'pending') {
      await paymentCall({
        path: `/internal/v1/payment-sessions/${session.id}/cancel`,
        method: 'POST',
        audience: 'payment',
        scope: 'payments:write',
        apiKey: process.env.PAYMENT_SERVICE_API_KEY,
        privateKey: process.env.CORE_SERVICE_PRIVATE_KEY,
      }, { paymentClient });
    }
    return res.json(dtoPayment(session));
  });

  // The signed SePay return capability lets the redirect tab reconcile a
  // cancelled order even when BroadcastChannel cannot reach the booking tab.
  router.post('/:bookingId/payment-sessions/:paymentSessionId/cancel-return', rateLimit({
    windowMs: 60_000,
    limit: 10,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
  }), async (req, res) => {
    const { bookingId, paymentSessionId } = req.params;
    if (!isUuid(bookingId) || !isUuid(paymentSessionId)) {
      fail(400, 'BAD_REQUEST', 'Booking and payment session IDs must be UUIDs.');
    }

    const parsed = paymentReturnSchema.safeParse(req.body);
    if (!parsed.success) fail(400, 'BAD_REQUEST', 'Payment return proof is invalid.');

    const proof = parsed.data;
    if (!hasValidPaymentReturnProof({
      bookingId,
      paymentSessionId,
      expiresAt: proof.expiresAt,
      signature: proof.signature,
      secret: paymentReturnSecret,
    })) {
      fail(401, 'INVALID_PAYMENT_RETURN', 'Payment return proof is invalid or expired.');
    }

    const db = req.app.locals.db;
    const session = await db('core_payment_sessions')
      .where({ id: paymentSessionId.toLowerCase(), booking_id: bookingId.toLowerCase() })
      .first();
    if (!session) fail(404, 'NOT_FOUND', 'Payment session not found.');

    if (session.status === 'pending') {
      await paymentCall({
        path: `/internal/v1/payment-sessions/${session.id}/cancel`,
        method: 'POST',
        audience: 'payment',
        scope: 'payments:write',
        apiKey: process.env.PAYMENT_SERVICE_API_KEY,
        privateKey: process.env.CORE_SERVICE_PRIVATE_KEY,
      }, { paymentClient });
    }

    return res.json({ accepted: true });
  });

  router.get('/:bookingId/tickets', async (req, res) => {
    const db = req.app.locals.db;
    const booking = await ownedBooking(db, req, req.params.bookingId, jwtSecret);
    if (booking.status !== 'confirmed') fail(409, 'BOOKING_NOT_CONFIRMED', 'Tickets are available after payment confirmation.');
    const page = Number(req.query.page ?? 1); const pageSize = Number(req.query.pageSize ?? 20);
    if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100) fail(400, 'BAD_REQUEST', 'Invalid pagination query.');
    const total = await db('tickets').where({ booking_id: booking.id }).count({ total: '*' }).first();
    const rows = await db('tickets as t').join('seats as s', 's.id', 't.seat_id').where('t.booking_id', booking.id)
      .orderBy('s.row_label').orderBy('s.seat_number').limit(pageSize).offset((page - 1) * pageSize)
      .select('t.id', 't.booking_id', 't.seat_id', 't.checked_in_at', 's.row_label', 's.seat_number');
    const data = rows.map((ticket) => ({
      id: ticket.id, bookingId: ticket.booking_id, seatId: ticket.seat_id,
      seat: `${ticket.row_label}${ticket.seat_number}`, qrPayload: createTicketQrPayload(ticket.id, ticketQrSecret),
      checkedInAt: ticket.checked_in_at?.toISOString() ?? null,
    }));
    return res.json({ data, pagination: { page, pageSize, total: Number(total.total) } });
  });

  router.post('/lookup', rateLimit({
    windowMs: 60_000,
    limit: 10,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => res.status(429).json({
      error: { code: 'RATE_LIMITED', message: 'Too many booking lookup attempts.' },
      requestId: res.locals.requestId,
    }),
  }), optionalAuthenticate({ secret: jwtSecret }), async (req, res) => {
    if (req.user) {
      if (req.user.role === 'customer') {
        fail(403, 'FORBIDDEN', 'Customer accounts must use personal booking history instead of guest lookup.');
      }
      fail(403, 'FORBIDDEN', 'Authenticated operational accounts must use workspace booking tools instead of guest lookup.');
    }
    const parsed = lookupSchema.safeParse(req.body);
    if (!parsed.success) fail(422, 'VALIDATION_ERROR', 'Invalid lookup request.', bodyDetails(parsed.error));
    const booking = await req.app.locals.db('bookings').where({ booking_code: parsed.data.bookingCode.toUpperCase(), customer_email: parsed.data.email.toLowerCase() })
      .whereNull('user_id').first();
    if (!booking || booking.status !== 'confirmed') fail(404, 'NOT_FOUND', 'Booking not found.');
    const lookupToken = createOpaqueToken();
    const now = new Date();
    await req.app.locals.db('booking_lookup_tokens').insert({
      token_hash: hashOpaqueToken(lookupToken), booking_id: booking.id, created_at: now,
      expires_at: new Date(now.getTime() + 10 * 60_000),
    });
    const [local, domain] = booking.customer_email.split('@');
    const maskedEmail = `${local.slice(0, 1)}${'*'.repeat(Math.min(8, Math.max(2, local.length - 1)))}@${domain}`;
    return res.json({ booking: await bookingDto(req.app.locals.db, booking), maskedEmail, lookupToken });
  });

  router.post('/:bookingId/cancel', async (req, res) => {
    const db = req.app.locals.db;
    const booking = await ownedBooking(db, req, req.params.bookingId, jwtSecret);
    const idempotencyKey = req.get('idempotency-key');
    if (!isUuid(idempotencyKey)) fail(400, 'BAD_REQUEST', 'Idempotency-Key must be a UUID.');
    const keyHash = createHash('sha256').update(idempotencyKey.toLowerCase()).digest();
    const onlyHold = req.body?.onlyHold ?? false;
    if (typeof onlyHold !== 'boolean') fail(400, 'BAD_REQUEST', 'onlyHold must be a boolean.');
    const requestHash = createHash('sha256').update(`cancel:${booking.id}${onlyHold ? ':only-hold' : ''}`).digest();
    const updated = await db.transaction(async (trx) => {
      await trx.raw('select pg_advisory_xact_lock(hashtextextended(?, 0))', [idempotencyKey.toLowerCase()]);
      const current = await trx('bookings').where({ id: booking.id }).forUpdate().first();
      const oldKey = await trx('booking_cancel_idempotency').where({ key_hash: keyHash }).forUpdate().first();
      if (oldKey) {
        if (!oldKey.request_hash.equals(requestHash) || oldKey.booking_id !== booking.id) fail(409, 'IDEMPOTENCY_CONFLICT', 'Idempotency-Key was used for a different booking.');
        return current;
      }
      if (current.status === 'cancelled') {
        await trx('booking_cancel_idempotency').insert({ key_hash: keyHash, request_hash: requestHash, booking_id: current.id, expires_at: new Date(Date.now() + 24 * 60 * 60_000) });
        return current;
      }
      if (['held', 'pending_payment'].includes(current.status)) {
        // Hold cancellation is immediate. A racing successful payment callback will see cancelled and cannot issue tickets.
      } else if (current.status === 'confirmed') {
        // The caller meant to release a hold, but payment was confirmed first: keep the paid tickets.
        if (onlyHold) fail(409, 'BOOKING_ALREADY_CONFIRMED', 'Booking is already paid and confirmed.');
        const showtime = await trx('showtimes').where({ id: current.showtime_id }).first('starts_at');
        const checkedIn = await trx('tickets').where({ booking_id: current.id }).whereNotNull('checked_in_at').first('id');
        if (checkedIn || showtime.starts_at <= new Date(Date.now() + 60 * 60_000)) fail(409, 'CANCELLATION_NOT_ALLOWED', 'Booking can no longer be cancelled.');
      } else fail(409, 'CANCELLATION_NOT_ALLOWED', 'Booking can no longer be cancelled.');
      await trx('bookings').where({ id: current.id }).update({ status: 'cancelled' });

      // Releasing a temporary hold (for example to pick other seats) is not worth an email,
      // and a guest hold has no address yet, so its event could never be delivered.
      if (current.status !== 'held' && current.customer_email) {
        await trx('notification_outbox').insert({
          event_id: randomUUID(),
          booking_id: current.id,
          event_type: 'booking-cancelled',
        }).onConflict(['booking_id', 'event_type']).ignore();
      }

      await trx('showtime_seats').where({ booking_id: current.id }).update({ booking_id: null });
      await trx('core_payment_sessions').where({ booking_id: current.id, status: 'pending' }).update({ status: 'expired', updated_at: new Date() });
      await trx('booking_cancel_idempotency').insert({ key_hash: keyHash, request_hash: requestHash, booking_id: current.id, expires_at: new Date(Date.now() + 24 * 60 * 60_000) });
      return trx('bookings').where({ id: current.id }).first();
    });
    return res.json(await bookingDto(db, updated));
  });
  api.use('/bookings', router);
}
