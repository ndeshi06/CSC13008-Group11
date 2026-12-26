import { createHash, randomUUID  } from 'node:crypto';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { authorize, scopeToCinema } from '../auth/authorization.js';
import { authenticate } from '../auth/middleware.js';
import { isUuid } from '../query-validation.js';
import { checkInInput, parsePageQuery, zodDetails } from './schemas.js';
import { ManagementError, mapDatabaseError } from './errors.js';
import { verifyTicketQrPayload } from './ticket-security.js';

const bookingStatuses = new Set(['held', 'pending_payment', 'confirmed', 'cancelled', 'expired']);
const checkInEarlyWindowMs = 30 * 60_000;
const checkInLateWindowMs = 15 * 60_000;
function fail(res, status, code, message, details) {
  return res.status(status).json({ error: { code, message, details }, requestId: res.locals.requestId });
}

function parseQueryUuid(value, field) {
  if (value === undefined) return undefined;
  if (!isUuid(value)) throw new ManagementError(400, 'BAD_REQUEST', `${field} must be a UUID.`);
  return value.toLowerCase();
}

function paging(req, res) {
  const parsed = parsePageQuery({ page: req.query.page, pageSize: req.query.pageSize });
  if (!parsed.success) {
    fail(res, 400, 'BAD_REQUEST', 'Invalid pagination query.', zodDetails(parsed.error));
    return null;
  }
  return parsed.data;
}

function bookingDto(row) {
  const now = Date.now();
  const activeHold = ['held', 'pending_payment'].includes(row.status) && row.expires_at && row.expires_at > new Date(now);
  const cancellableConfirmation = row.status === 'confirmed' && !row.has_checkin && row.starts_at > new Date(now + 60 * 60_000);
  return {
    id: row.id,
    bookingCode: row.booking_code,
    showtimeId: row.showtime_id,
    status: row.status,
    seatIds: row.seat_ids ?? [],
    combos: [],
    total: Number(row.total_amount),
    currency: row.currency,
    expiresAt: row.expires_at?.toISOString() ?? null,
    canCancel: Boolean(activeHold || cancellableConfirmation),
    createdAt: row.created_at.toISOString(),
  };
}

function bookingShowtimeDto(row) {
  return {
    id: row.showtime_id,
    movieId: row.movie_id,
    movieTitle: row.movie_title,
    cinemaId: row.cinema_id,
    cinemaName: row.cinema_name,
    city: row.city,
    roomId: row.room_id,
    roomName: row.room_name,
    startsAt: row.starts_at.toISOString(),
    endsAt: row.ends_at.toISOString(),
    format: row.format,
  };
}

function bookingQuery(db, user, cinemaId) {
  const query = db('bookings as b')
    .join('showtimes as st', 'st.id', 'b.showtime_id')
    .join('rooms as r', 'r.id', 'st.room_id');
  return scopeToCinema(query, user, { column: 'r.cinema_id', requestedCinemaId: cinemaId });
}

function parseLocalDay(value, field) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new ManagementError(400, 'BAD_REQUEST', `${field} must be YYYY-MM-DD.`);
  }
  const calendarDate = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(calendarDate.valueOf()) || calendarDate.toISOString().slice(0, 10) !== value) {
    throw new ManagementError(400, 'BAD_REQUEST', `${field} is not a valid date.`);
  }
  return new Date(`${value}T00:00:00+07:00`);
}

function addLocalDay(date) {
  return new Date(date.getTime() + 24 * 60 * 60_000);
}

function applyReportScope(query, user, { cinemaId, movieId }) {
  let scoped = scopeToCinema(query, user, { column: 'r.cinema_id', requestedCinemaId: cinemaId });
  if (movieId) scoped = scoped.where('st.movie_id', movieId);
  return scoped;
}

function mapDb(error) {
  return mapDatabaseError(error);
}

export function registerOperationsRoutes(api, {
  jwtSecret = process.env.JWT_SECRET,
  ticketQrSecret = process.env.TICKET_QR_SECRET,
} = {}) {
  const managerAccess = [authenticate({ secret: jwtSecret }), authorize('admin', 'manager')];
  const staffAccess = [authenticate({ secret: jwtSecret }), authorize('admin', 'manager', 'staff')];

  const rooms = Router();
  rooms.use(...managerAccess);
  rooms.get('/', async (req, res) => {
    const page = paging(req, res);
    if (!page) return;
    const cinemaId = parseQueryUuid(req.query.cinemaId, 'cinemaId');
    const db = req.app.locals.db;
    const query = db('rooms as r').join('cinemas as c', 'c.id', 'r.cinema_id');
    const scoped = scopeToCinema(query, req.user, { column: 'r.cinema_id', requestedCinemaId: cinemaId });
    const total = await scoped.clone().count({ total: 'r.id' }).first();
    const rows = await scoped.clone().select(
      'r.id', 'r.cinema_id', 'r.name', 'r.supported_formats', 'r.is_active',
    ).orderBy('c.name').orderBy('r.name').orderBy('r.id')
      .limit(page.pageSize).offset((page.page - 1) * page.pageSize);
    return res.json({
      data: rows.map((row) => ({
        id: row.id,
        cinemaId: row.cinema_id,
        name: row.name,
        supportedFormats: row.supported_formats,
        isActive: row.is_active,
      })),
      pagination: { ...page, total: Number(total.total) },
    });
  });
  api.use('/management/rooms', rooms);

  const managementBookings = Router();
  managementBookings.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  managementBookings.use(...managerAccess);
  managementBookings.get('/', async (req, res) => {
    const page = paging(req, res);
    if (!page) return;
    const cinemaId = parseQueryUuid(req.query.cinemaId, 'cinemaId');
    const showtimeId = parseQueryUuid(req.query.showtimeId, 'showtimeId');
    const status = req.query.status;
    if (status !== undefined && !bookingStatuses.has(status)) return fail(res, 400, 'BAD_REQUEST', 'Invalid booking status filter.');
    const db = req.app.locals.db;
    let query = bookingQuery(db, req.user, cinemaId);
    if (showtimeId) query = query.where('b.showtime_id', showtimeId);
    if (status) query = query.where('b.status', status);
    const total = await query.clone().countDistinct({ total: 'b.id' }).first();
    const rows = await query.clone().leftJoin('booking_seats as bs', 'bs.booking_id', 'b.id')
      .leftJoin('tickets as t', 't.booking_id', 'b.id')
      .join('movies as m', 'm.id', 'st.movie_id')
      .join('cinemas as c', 'c.id', 'r.cinema_id')
      .groupBy('b.id', 'st.id', 'r.id', 'm.id', 'c.id')
      .orderBy('b.created_at', 'desc').orderBy('b.id')
      .limit(page.pageSize).offset((page.page - 1) * page.pageSize)
      .select(
        'b.id', 'b.booking_code', 'b.showtime_id', 'b.status', 'b.total_amount',
        'b.currency', 'b.expires_at', 'b.created_at', 'st.starts_at', 'st.ends_at', 'st.format',
        'm.id as movie_id', 'm.title as movie_title', 'c.id as cinema_id', 'c.name as cinema_name',
        'c.city', 'r.id as room_id', 'r.name as room_name',
        db.raw("coalesce(json_agg(distinct bs.seat_id) filter (where bs.seat_id is not null), '[]') as seat_ids"),
        db.raw('bool_or(t.checked_in_at is not null) as has_checkin'),
      );
    return res.json({ data: rows.map((row) => ({ ...bookingDto(row), showtime: bookingShowtimeDto(row) })), pagination: { ...page, total: Number(total.total) } });
  });
  managementBookings.get('/:bookingId', async (req, res) => {
    if (!isUuid(req.params.bookingId)) return fail(res, 400, 'BAD_REQUEST', 'bookingId must be a UUID.');
    const db = req.app.locals.db;
    const row = await bookingQuery(db, req.user)
      .join('movies as m', 'm.id', 'st.movie_id')
      .where('b.id', req.params.bookingId.toLowerCase())
      .select(
        'b.id', 'b.booking_code', 'b.showtime_id', 'b.status', 'b.total_amount',
        'b.currency', 'b.expires_at', 'b.created_at', 'st.starts_at', 'st.ends_at',
        'st.format', 'st.status as showtime_status', 'r.cinema_id', 'r.id as room_id',
        'r.name as room_name', 'm.title as movie_title',
      ).first();
    if (!row) throw new ManagementError(404, 'NOT_FOUND', 'Booking not found.');

    const seats = await db('booking_seats as bs')
      .join('seats as s', 's.id', 'bs.seat_id')
      .leftJoin('tickets as t', function joinBookingTicket() {
        this.on('t.booking_id', '=', 'bs.booking_id').andOn('t.seat_id', '=', 'bs.seat_id');
      })
      .where('bs.booking_id', row.id)
      .select(
        's.id', 's.row_label', 's.seat_number', 's.seat_type', 't.id as ticket_id', 't.checked_in_at',
      )
      .orderBy('s.row_label').orderBy('s.seat_number');
    const combos = await db('booking_combos as bc')
      .join('combos as c', 'c.id', 'bc.combo_id')
      .where('bc.booking_id', row.id)
      .select('bc.combo_id as comboId', 'c.name', 'bc.quantity', 'bc.unit_price as unitPrice')
      .orderBy('c.name');
    row.seat_ids = seats.map((seat) => seat.id);
    row.has_checkin = seats.some((seat) => seat.checked_in_at);

    return res.json({
      booking: {
        ...bookingDto(row),
        combos: combos.map((combo) => ({ ...combo, unitPrice: Number(combo.unitPrice) })),
      },
      showtime: {
        movieTitle: row.movie_title,
        cinemaId: row.cinema_id,
        roomId: row.room_id,
        roomName: row.room_name,
        startsAt: row.starts_at.toISOString(),
        endsAt: row.ends_at.toISOString(),
        format: row.format,
        status: row.showtime_status,
      },
      seats: seats.map((seat) => ({
        id: seat.id,
        label: `${seat.row_label}${seat.seat_number}`,
        type: seat.seat_type,
        ticketId: seat.ticket_id,
        checkedInAt: seat.checked_in_at?.toISOString() ?? null,
      })),
    });
  });
  managementBookings.post('/:bookingId/cancel', async (req, res) => {
    if (!isUuid(req.params.bookingId)) return fail(res, 400, 'BAD_REQUEST', 'bookingId must be a UUID.');
    const idempotencyKey = req.get('idempotency-key');
    if (!isUuid(idempotencyKey)) return fail(res, 400, 'BAD_REQUEST', 'Idempotency-Key must be a UUID.');
    const bookingId = req.params.bookingId.toLowerCase();
    const normalizedKey = idempotencyKey.toLowerCase();
    const keyHash = createHash('sha256').update(normalizedKey).digest();
    const requestHash = createHash('sha256').update(`cancel:${bookingId}`).digest();
    const db = req.app.locals.db;
    const cancelled = await db.transaction(async (trx) => {
      await trx.raw('select pg_advisory_xact_lock(hashtextextended(?, 0))', [normalizedKey]);
      const reference = await bookingQuery(trx, req.user).where('b.id', bookingId)
        .select('b.id', 'b.showtime_id').first();
      if (!reference) throw new ManagementError(404, 'NOT_FOUND', 'Booking not found.');

      const showtime = await trx('showtimes').where({ id: reference.showtime_id })
        .forUpdate().first('starts_at');
      const current = await trx('bookings').where({ id: bookingId }).forUpdate().first();
      if (!current || !showtime) throw new ManagementError(404, 'NOT_FOUND', 'Booking not found.');

      const oldKey = await trx('booking_cancel_idempotency').where({ key_hash: keyHash }).forUpdate().first();
      if (oldKey) {
        if (!oldKey.request_hash.equals(requestHash) || oldKey.booking_id !== bookingId) {
          throw new ManagementError(409, 'IDEMPOTENCY_CONFLICT', 'Idempotency-Key was used for a different booking.');
        }
        return { ...current, starts_at: showtime.starts_at, has_checkin: current.has_checkin };
      }

      const now = new Date();
      if (current.status === 'cancelled') {
        await trx('booking_cancel_idempotency').insert({
          key_hash: keyHash, request_hash: requestHash, booking_id: bookingId,
          expires_at: new Date(now.getTime() + 24 * 60 * 60_000),
        });
        return { ...current, starts_at: showtime.starts_at, has_checkin: false };
      }
      if (['held', 'pending_payment'].includes(current.status)) {
        if (!current.expires_at || current.expires_at <= now) {
          throw new ManagementError(409, 'CANCELLATION_NOT_ALLOWED', 'Booking can no longer be cancelled.');
        }
      } else if (current.status === 'confirmed') {
        const checkedIn = await trx('tickets').where({ booking_id: bookingId }).whereNotNull('checked_in_at').first('id');
        if (checkedIn || showtime.starts_at <= new Date(now.getTime() + 60 * 60_000)) {
          throw new ManagementError(409, 'CANCELLATION_NOT_ALLOWED', 'Booking can no longer be cancelled.');
        }
        current.has_checkin = false;
      } else {
        throw new ManagementError(409, 'CANCELLATION_NOT_ALLOWED', 'Booking can no longer be cancelled.');
      }

      await trx('bookings').where({ id: bookingId }).update({ status: 'cancelled' });

      await trx('notification_outbox').insert({
        event_id: randomUUID(),
        booking_id: bookingId,
        event_type: 'booking-cancelled',
      }).onConflict(['booking_id', 'event_type']).ignore();

      await trx('showtime_seats').where({ booking_id: bookingId }).update({ booking_id: null });
      await trx('core_payment_sessions').where({ booking_id: bookingId, status: 'pending' })
        .update({ status: 'expired', updated_at: now });
      await trx('booking_cancel_idempotency').insert({
        key_hash: keyHash, request_hash: requestHash, booking_id: bookingId,
        expires_at: new Date(now.getTime() + 24 * 60 * 60_000),
      });
      return { ...current, status: 'cancelled', starts_at: showtime.starts_at, has_checkin: false };
    });
    return res.json(bookingDto(cancelled));
  });
  api.use('/management/bookings', managementBookings);

  const attendees = Router();
  attendees.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  attendees.use(...staffAccess);
  attendees.get('/:showtimeId/attendees', async (req, res) => {
    const page = paging(req, res);
    if (!page) return;
    if (!isUuid(req.params.showtimeId)) return fail(res, 400, 'BAD_REQUEST', 'showtimeId must be a UUID.');
    const showtimeId = req.params.showtimeId.toLowerCase();
    const db = req.app.locals.db;
    const query = db('tickets as t')
      .join('bookings as b', 'b.id', 't.booking_id')
      .join('showtimes as st', 'st.id', 'b.showtime_id')
      .join('rooms as r', 'r.id', 'st.room_id')
      .join('seats as s', 's.id', 't.seat_id')
      .leftJoin('users as u', 'u.id', 'b.user_id')
      .where('st.id', showtimeId)
      .where('b.status', 'confirmed');
    const scoped = scopeToCinema(query, req.user, { column: 'r.cinema_id' });
    const total = await scoped.clone().countDistinct({ total: 't.id' }).first();
    const rows = await scoped.clone().select(
      't.id as ticket_id', 't.booking_id', 't.checked_in_at', 'b.booking_code',
      'b.customer_name', 'b.customer_email', 'u.full_name as account_name', 'u.email as account_email',
      's.row_label', 's.seat_number',
    ).orderBy('s.row_label').orderBy('s.seat_number')
      .limit(page.pageSize).offset((page.page - 1) * page.pageSize);
    if (!rows.length && Number(total.total) === 0) {
      const showtime = await db('showtimes as st').join('rooms as r', 'r.id', 'st.room_id')
        .where('st.id', showtimeId).modify((builder) => scopeToCinema(builder, req.user, { column: 'r.cinema_id' })).first('st.id');
      if (!showtime) throw new ManagementError(404, 'NOT_FOUND', 'Showtime not found.');
    }
    return res.json({
      data: rows.map((row) => ({
        ticketId: row.ticket_id,
        bookingId: row.booking_id,
        bookingCode: row.booking_code,
        customerName: row.customer_name ?? row.account_name ?? null,
        customerEmail: row.customer_email ?? row.account_email ?? null,
        seat: `${row.row_label}${row.seat_number}`,
        checkedInAt: row.checked_in_at?.toISOString() ?? null,
      })),
      pagination: { ...page, total: Number(total.total) },
    });
  });
  api.use('/staff/showtimes', attendees);

  const checkIn = Router();
  checkIn.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  checkIn.use(...staffAccess);
  checkIn.post('/tickets/check-in', rateLimit({
    windowMs: 60_000,
    limit: 30,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => fail(res, 429, 'RATE_LIMITED', 'Too many check-in attempts.'),
  }), async (req, res) => {
    const parsed = checkInInput.safeParse(req.body);
    if (!parsed.success) return fail(res, 422, 'VALIDATION_ERROR', 'Invalid check-in request.', zodDetails(parsed.error));
    const key = req.get('idempotency-key');
    if (!isUuid(key)) return fail(res, 400, 'BAD_REQUEST', 'Idempotency-Key must be a UUID.');
    let verified;
    try {
      verified = verifyTicketQrPayload(parsed.data.qrPayload, ticketQrSecret);
    } catch {
      throw new ManagementError(503, 'SERVICE_UNAVAILABLE', 'Ticket verification is not configured.');
    }
    if (!verified) throw new ManagementError(404, 'NOT_FOUND', 'Ticket not found.');
    const keyHash = createHash('sha256').update(key.toLowerCase()).digest();
    const requestHash = verified.hash;
    const db = req.app.locals.db;
    try {
      const ticket = await db.transaction(async (trx) => {
        await trx.raw('select pg_advisory_xact_lock(hashtextextended(?, 0))', [key.toLowerCase()]);
        const ticketQuery = trx('tickets as t')
          .join('bookings as b', 'b.id', 't.booking_id')
          .join('showtimes as st', 'st.id', 'b.showtime_id')
          .join('rooms as r', 'r.id', 'st.room_id')
          .join('seats as s', 's.id', 't.seat_id')
          .where('t.id', verified.ticketId)
          .where('t.qr_payload_hash', verified.hash);
        const scoped = scopeToCinema(ticketQuery, req.user, { column: 'r.cinema_id' });
        const current = await scoped.clone().forUpdate().first(
          't.*', 'b.status as booking_status', 'st.id as showtime_id',
          'st.status as showtime_status', 'st.starts_at as showtime_starts_at',
          's.row_label as seat_row', 's.seat_number',
        );
        if (!current) throw new ManagementError(404, 'NOT_FOUND', 'Ticket not found.');

        const replay = await trx('checkin_idempotency_keys').where({ key_hash: keyHash }).forUpdate().first();
        if (replay) {
          if (!replay.request_hash.equals(requestHash) || replay.ticket_id !== current.id) {
            throw new ManagementError(409, 'IDEMPOTENCY_CONFLICT', 'Idempotency-Key was used for a different request.');
          }
          return current;
        }
        if (current.booking_status !== 'confirmed') throw new ManagementError(409, 'TICKET_NOT_VALID', 'Ticket is not confirmed.');
        if (current.checked_in_at) throw new ManagementError(409, 'TICKET_ALREADY_USED', 'Ticket has already been checked in.');
        const checkedInAt = new Date();
        if (!['on_sale', 'started'].includes(current.showtime_status)) {
          throw new ManagementError(409, 'SHOWTIME_NOT_ACTIVE', 'Ticket check-in is unavailable for this showtime.');
        }
        const showtimeStartsAt = new Date(current.showtime_starts_at).getTime();
        const checkInOpensAt = showtimeStartsAt - checkInEarlyWindowMs;
        const checkInClosesAt = showtimeStartsAt + checkInLateWindowMs;
        if (checkedInAt.getTime() < checkInOpensAt || checkedInAt.getTime() > checkInClosesAt) {
          throw new ManagementError(409, 'CHECKIN_WINDOW_CLOSED', 'Ticket check-in is allowed from 30 minutes before until 15 minutes after the showtime starts.');
        }
        await trx('tickets').where({ id: current.id }).update({ checked_in_at: checkedInAt, checked_in_by: req.user.id });
        await trx('checkin_idempotency_keys').insert({
          key_hash: keyHash,
          request_hash: requestHash,
          ticket_id: current.id,
          created_at: checkedInAt,
          expires_at: new Date(checkedInAt.getTime() + 24 * 60 * 60_000),
        });
        return { ...current, checked_in_at: checkedInAt };
      });
      return res.json({
        id: ticket.id,
        bookingId: ticket.booking_id,
        seatId: ticket.seat_id,
        seat: `${ticket.seat_row}${ticket.seat_number}`,
        qrPayload: parsed.data.qrPayload,
        checkedInAt: ticket.checked_in_at.toISOString(),
      });
    } catch (error) {
      throw mapDb(error);
    }
  });
  api.use('/staff', checkIn);

  const reports = Router();
  reports.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  reports.use(...managerAccess);
  reports.get('/summary', async (req, res) => {
    const filters = req.query;
    const from = parseLocalDay(filters.from, 'from');
    const to = parseLocalDay(filters.to, 'to');
    const endExclusive = addLocalDay(to);
    const days = (endExclusive.getTime() - from.getTime()) / 86_400_000;
    if (days < 1 || days > 366) throw new ManagementError(400, 'BAD_REQUEST', 'Report range must be from 1 to 366 local days.');
    const cinemaId = parseQueryUuid(filters.cinemaId, 'cinemaId');
    const movieId = parseQueryUuid(filters.movieId, 'movieId');
    const db = req.app.locals.db;
    const capacity = db('showtimes as st').join('rooms as r', 'r.id', 'st.room_id')
      .join('seats as s', 's.room_id', 'r.id').where('s.is_active', true)
      .whereIn('st.status', ['on_sale', 'started', 'completed'])
      .where('st.starts_at', '>=', from).where('st.starts_at', '<', endExclusive);
    const revenue = db('bookings as b').join('showtimes as st', 'st.id', 'b.showtime_id')
      .join('rooms as r', 'r.id', 'st.room_id').where('b.status', 'confirmed')
      .where('st.starts_at', '>=', from).where('st.starts_at', '<', endExclusive);
    const sold = db('booking_seats as bs').join('bookings as b', 'b.id', 'bs.booking_id')
      .join('showtimes as st', 'st.id', 'b.showtime_id').join('rooms as r', 'r.id', 'st.room_id')
      .where('b.status', 'confirmed').where('st.starts_at', '>=', from).where('st.starts_at', '<', endExclusive);
    applyReportScope(capacity, req.user, { cinemaId, movieId });
    applyReportScope(revenue, req.user, { cinemaId, movieId });
    applyReportScope(sold, req.user, { cinemaId, movieId });
    const [capacityRow, revenueRow, soldRow] = await Promise.all([
      capacity.count({ total: '*' }).first(),
      revenue.sum({ total: 'b.total_amount' }).first(),
      sold.count({ total: '*' }).first(),
    ]);
    const capacityCount = Number(capacityRow.total);
    const ticketCount = Number(soldRow.total);
    return res.json({
      revenue: Number(revenueRow.total ?? 0),
      ticketsSold: ticketCount,
      occupancyRate: capacityCount ? Math.min(1, ticketCount / capacityCount) : 0,
    });
  });
  api.use('/reports', reports);
}
