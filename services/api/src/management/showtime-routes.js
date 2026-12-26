import { Router } from 'express';
import { authorize, scopeToCinema } from '../auth/authorization.js';
import { authenticate } from '../auth/middleware.js';
import { parsePageQuery, parseUuid, showtimeInput, showtimeStatusInput, showtimeUpdate, zodDetails } from './schemas.js';
import { ManagementError, mapDatabaseError } from './errors.js';

const allowedTransitions = {
  draft: new Set(['on_sale', 'cancelled']),
  on_sale: new Set(['started', 'cancelled']),
  started: new Set(['completed']),
  completed: new Set(),
  cancelled: new Set(),
};

function errorDetails(res, error, status = 422) {
  return res.status(status).json({
    error: { code: status === 400 ? 'BAD_REQUEST' : 'VALIDATION_ERROR', message: 'Invalid request.', details: zodDetails(error) },
    requestId: res.locals.requestId,
  });
}

function parseId(req, res, name) {
  const result = parseUuid(req.params[name]);
  if (!result.success) {
    res.status(400).json({ error: { code: 'BAD_REQUEST', message: `Invalid ${name}.` }, requestId: res.locals.requestId });
    return null;
  }
  return result.data.toLowerCase();
}

function parseOptionalCinema(req, res) {
  const raw = req.query.cinemaId;
  if (raw === undefined) return undefined;
  const parsed = parseUuid(raw);
  if (!parsed.success) {
    errorDetails(res, parsed.error, 400);
    return null;
  }
  return parsed.data.toLowerCase();
}

function scopedShowtimes(db, user, cinemaId) {
  const query = db('showtimes as st').join('rooms as r', 'r.id', 'st.room_id');
  return scopeToCinema(query, user, { column: 'r.cinema_id', requestedCinemaId: cinemaId });
}

function showtimeSelect(db) {
  return [
    'st.id', 'st.movie_id', 'st.room_id', 'r.cinema_id', 'r.name as room_name',
    'st.starts_at', 'st.ends_at', 'st.format', 'st.status',
    db.raw('(select m.title from movies m where m.id = st.movie_id) as movie_title'),
    db.raw('(select c.name from cinemas c where c.id = r.cinema_id) as cinema_name'),
    db.raw(`coalesce((
      select min(pr.price)
      from pricing_rules pr
      join seats s on s.room_id = r.id and s.seat_type = pr.seat_type and s.is_active
      where pr.cinema_id = r.cinema_id and pr.format = st.format and pr.is_active
    ), 0)::integer as from_price`),
  ];
}

function showtimeDto(row) {
  return {
    id: row.id,
    movieId: row.movie_id,
    movieTitle: row.movie_title,
    cinemaId: row.cinema_id,
    cinemaName: row.cinema_name,
    roomId: row.room_id,
    roomName: row.room_name,
    startsAt: row.starts_at.toISOString(),
    endsAt: row.ends_at.toISOString(),
    format: row.format,
    status: row.status,
    fromPrice: Number(row.from_price),
  };
}

async function lockActiveCinema(trx, cinemaId) {
  const cinema = await trx('cinemas').where({ id: cinemaId }).forShare().first('is_active');
  if (!cinema) throw new ManagementError(404, 'NOT_FOUND', 'Cinema not found.');
  if (!cinema.is_active) throw new ManagementError(409, 'CINEMA_INACTIVE', 'Cinema is inactive.');
}

async function assertScheduleInputs(trx, { movieId, cinemaId, roomId, startsAt, format }, { requireFuture = true } = {}) {
  await lockActiveCinema(trx, cinemaId);
  const room = await trx('rooms').where({ id: roomId, cinema_id: cinemaId }).forUpdate().first();
  if (!room || !room.is_active) throw new ManagementError(404, 'NOT_FOUND', 'Room not found.');
  if (!room.supported_formats.includes(format)) throw new ManagementError(422, 'VALIDATION_ERROR', 'Room does not support this format.');
  const movie = await trx('movies').where({ id: movieId }).first('id', 'duration_minutes', 'status');
  if (!movie || movie.status === 'ended') throw new ManagementError(404, 'NOT_FOUND', 'Movie not found.');
  const start = new Date(startsAt);
  if (Number.isNaN(start.valueOf()) || (requireFuture && start <= new Date())) {
    throw new ManagementError(422, 'VALIDATION_ERROR', 'Showtime must start in the future.');
  }
  const end = new Date(start.getTime() + movie.duration_minutes * 60_000);
  return { room, movie, start, end };
}

async function readShowtime(db, user, showtimeId) {
  const query = scopedShowtimes(db, user).where('st.id', showtimeId);
  const row = await query.select(showtimeSelect(db)).first();
  if (!row) throw new ManagementError(404, 'NOT_FOUND', 'Showtime not found.');
  return showtimeDto(row);
}

export function registerShowtimeRoutes(api, { jwtSecret = process.env.JWT_SECRET } = {}) {
  const router = Router();
  const showtimeAccess = [authenticate({ secret: jwtSecret }), authorize('admin', 'manager', 'staff')];
  const managementOnly = (req, _res, next) => {
    if (req.user.role === 'staff') return next(new ManagementError(403, 'FORBIDDEN', 'Staff may only view showtimes.'));
    return next();
  };
  router.use(...showtimeAccess);

  router.get('/', async (req, res) => {
    const pageResult = parsePageQuery({ page: req.query.page, pageSize: req.query.pageSize });
    if (!pageResult.success) return errorDetails(res, pageResult.error, 400);
    const cinemaId = parseOptionalCinema(req, res);
    if (cinemaId === null) return;
    const query = scopedShowtimes(req.app.locals.db, req.user, cinemaId);
    const total = await query.clone().count({ total: 'st.id' }).first();
    const rows = await query.clone().select(showtimeSelect(req.app.locals.db))
      .orderBy('st.starts_at').orderBy('st.id')
      .limit(pageResult.data.pageSize).offset((pageResult.data.page - 1) * pageResult.data.pageSize);
    return res.json({
      data: rows.map(showtimeDto),
      pagination: { ...pageResult.data, total: Number(total.total) },
    });
  });

  router.post('/', managementOnly, async (req, res) => {
    const parsed = showtimeInput.safeParse(req.body);
    if (!parsed.success) return errorDetails(res, parsed.error);
    if (req.user.role !== 'admin' && parsed.data.cinemaId !== req.user.cinemaId) {
      throw new ManagementError(404, 'NOT_FOUND', 'Cinema not found.');
    }
    const db = req.app.locals.db;
    try {
      const showtimeId = await db.transaction(async (trx) => {
        const { start, end } = await assertScheduleInputs(trx, parsed.data);
        const [row] = await trx('showtimes').insert({
          movie_id: parsed.data.movieId,
          room_id: parsed.data.roomId,
          starts_at: start,
          ends_at: end,
          format: parsed.data.format,
          status: 'draft',
        }).returning('id');
        return row.id;
      });
      return res.status(201).json(await readShowtime(db, req.user, showtimeId));
    } catch (error) {
      throw mapDatabaseError(error);
    }
  });

  router.get('/:showtimeId', async (req, res) => {
    const id = parseId(req, res, 'showtimeId');
    if (!id) return;
    return res.json(await readShowtime(req.app.locals.db, req.user, id));
  });

  router.patch('/:showtimeId', managementOnly, async (req, res) => {
    const id = parseId(req, res, 'showtimeId');
    if (!id) return;
    const parsed = showtimeUpdate.safeParse(req.body);
    if (!parsed.success) return errorDetails(res, parsed.error);
    const db = req.app.locals.db;
    try {
      await db.transaction(async (trx) => {
        const currentQuery = trx('showtimes as st').join('rooms as r', 'r.id', 'st.room_id')
          .where('st.id', id);
        const current = await scopeToCinema(currentQuery, req.user, { column: 'r.cinema_id' })
          .forUpdate('st').first('st.*', 'r.cinema_id');
        if (!current) throw new ManagementError(404, 'NOT_FOUND', 'Showtime not found.');
        if (current.status !== 'draft') throw new ManagementError(409, 'SHOWTIME_NOT_EDITABLE', 'Only draft showtimes may be edited.');
        const hasBooking = await trx('bookings').where({ showtime_id: id }).whereNotIn('status', ['expired', 'cancelled']).first('id');
        if (hasBooking) throw new ManagementError(409, 'SHOWTIME_NOT_EDITABLE', 'A showtime with a booking cannot be edited.');
        const next = {
          movieId: parsed.data.movieId ?? current.movie_id,
          roomId: parsed.data.roomId ?? current.room_id,
          cinemaId: current.cinema_id,
          startsAt: parsed.data.startsAt ?? current.starts_at.toISOString(),
          format: parsed.data.format ?? current.format,
        };
        const { start, end } = await assertScheduleInputs(trx, next);
        await trx('showtimes').where({ id }).update({
          movie_id: next.movieId,
          room_id: next.roomId,
          starts_at: start,
          ends_at: end,
          format: next.format,
        });
      });
      return res.json(await readShowtime(db, req.user, id));
    } catch (error) {
      throw mapDatabaseError(error);
    }
  });

  router.patch('/:showtimeId/status', managementOnly, async (req, res) => {
    const id = parseId(req, res, 'showtimeId');
    if (!id) return;
    const parsed = showtimeStatusInput.safeParse(req.body);
    if (!parsed.success) return errorDetails(res, parsed.error);
    const db = req.app.locals.db;
    try {
      await db.transaction(async (trx) => {
        const currentQuery = trx('showtimes as st').join('rooms as r', 'r.id', 'st.room_id').where('st.id', id);
        const current = await scopeToCinema(currentQuery, req.user, { column: 'r.cinema_id' })
          .forUpdate('st').first('st.*', 'r.cinema_id', 'r.is_active');
        if (!current) throw new ManagementError(404, 'NOT_FOUND', 'Showtime not found.');
        const target = parsed.data.status;
        if (!allowedTransitions[current.status]?.has(target)) {
          throw new ManagementError(409, 'SHOWTIME_STATUS_CONFLICT', 'The requested showtime transition is not allowed.');
        }
        if (target === 'on_sale') await lockActiveCinema(trx, current.cinema_id);
        const now = new Date();
        if (target === 'on_sale') {
          if (current.starts_at <= now || !current.is_active) throw new ManagementError(409, 'SHOWTIME_NOT_READY', 'Showtime is not ready for sale.');
          const activeSeatTypes = await trx('seats').where({ room_id: current.room_id, is_active: true }).distinct('seat_type').pluck('seat_type');
          if (!activeSeatTypes.length) throw new ManagementError(409, 'SHOWTIME_NOT_READY', 'Room has no active seats.');
          const priced = await trx('pricing_rules').where({ cinema_id: current.cinema_id, format: current.format, is_active: true })
            .whereIn('seat_type', activeSeatTypes).distinct('seat_type').pluck('seat_type');
          if (priced.length !== activeSeatTypes.length) throw new ManagementError(409, 'SHOWTIME_NOT_READY', 'Every active seat type needs an active price.');
        }
        if (target === 'started' && current.starts_at > now) throw new ManagementError(409, 'SHOWTIME_NOT_READY', 'Showtime cannot start before its scheduled time.');
        if (target === 'completed' && current.ends_at > now) throw new ManagementError(409, 'SHOWTIME_NOT_READY', 'Showtime cannot complete before its scheduled end.');
        if (target === 'cancelled') {
          const bookings = await trx('bookings').where({ showtime_id: id })
            .whereIn('status', ['held', 'pending_payment', 'confirmed'])
            .orderBy('id').forUpdate().select('status', 'expires_at');
          const hasConfirmedBookings = bookings.some(({ status }) => status === 'confirmed');
          const hasActivePayments = bookings.some(({ status, expires_at }) =>
            ['held', 'pending_payment'].includes(status) && expires_at > now);
          if (hasConfirmedBookings) {
            throw new ManagementError(409, 'RESOURCE_IN_USE', 'A showtime with confirmed tickets requires a cancellation/refund process.');
          }
          if (hasActivePayments) {
            throw new ManagementError(409, 'RESOURCE_IN_USE', 'A showtime with active bookings or payments cannot be cancelled.');
          }
        }
        await trx('showtimes').where({ id }).update({ status: target });
      });
      return res.json(await readShowtime(db, req.user, id));
    } catch (error) {
      throw mapDatabaseError(error);
    }
  });

  api.use('/management/showtimes', router);
}
