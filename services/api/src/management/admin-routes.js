import { Router } from 'express';
import { authorize } from '../auth/authorization.js';
import { authenticate } from '../auth/middleware.js';
import {
  cinemaInput, cinemaUpdate, comboInput, comboUpdate, genreInput, genreUpdate,
  movieInput, movieUpdate, parsePageQuery, parseUuid, pricingRuleInput,
  pricingRuleUpdate, roomInput, roomSeatLayout, roomUpdate, userAccessInput, zodDetails,
} from './schemas.js';
import { ManagementError, mapDatabaseError } from './errors.js';

function sendValidationError(res, error, code = 'VALIDATION_ERROR') {
  const status = code === 'BAD_REQUEST' ? 400 : 422;
  return res.status(status).json({
    error: { code, message: 'Invalid request.', details: zodDetails(error) },
    requestId: res.locals.requestId,
  });
}

function validateId(req, res, param) {
  const result = parseUuid(req.params[param]);
  if (!result.success) {
    res.status(400).json({ error: { code: 'BAD_REQUEST', message: `Invalid ${param}.` }, requestId: res.locals.requestId });
    return null;
  }
  return result.data.toLowerCase();
}

function pageQuery(req, res) {
  const result = parsePageQuery({ page: req.query.page, pageSize: req.query.pageSize });
  if (!result.success) {
    sendValidationError(res, result.error, 'BAD_REQUEST');
    return null;
  }
  return result.data;
}

function pageResult(data, page, pageSize, total) {
  return { data, pagination: { page, pageSize, total: Number(total) } };
}

const mapFields = (row, fields) => Object.fromEntries(fields.map(([api, db = api.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)]) => [api, row[db]]));
const cinemaDto = (row) => mapFields(row, [['id'], ['name'], ['address'], ['city']]);
const genreDto = (row) => mapFields(row, [['id'], ['name']]);
const roomDto = (row) => ({
  id: row.id,
  cinemaId: row.cinema_id,
  name: row.name,
  supportedFormats: row.supported_formats,
  isActive: row.is_active,
});
const pricingRuleDto = (row) => ({
  id: row.id,
  cinemaId: row.cinema_id,
  name: row.name,
  seatType: row.seat_type,
  format: row.format,
  price: row.price,
  isActive: row.is_active,
});
const comboDto = (row) => ({
  id: row.id,
  cinemaId: row.cinema_id,
  name: row.name,
  description: row.description,
  price: row.price,
  imageUrl: row.image_url,
  isActive: row.is_active,
});

function toDatabaseFields(value) {
  return Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'genreIds')
    .map(([key, val]) => [key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`), val]));
}

function resourceRoutes(api, {
  path,
  table,
  param,
  createSchema,
  updateSchema,
  dto,
  pageOrder = 'id',
  createValues = toDatabaseFields,
  updateValues = toDatabaseFields,
  beforeUpdate,
}, adminOnly) {
  const router = Router();
  router.use(...adminOnly);
  router.get('/', async (req, res) => {
    const paging = pageQuery(req, res);
    if (!paging) return;
    const db = req.app.locals.db;
    const totalRow = await db(table).count({ total: '*' }).first();
    const rows = await db(table).orderBy(pageOrder).limit(paging.pageSize).offset((paging.page - 1) * paging.pageSize);
    return res.json(pageResult(rows.map(dto), paging.page, paging.pageSize, totalRow.total));
  });
  router.post('/', async (req, res) => {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) return sendValidationError(res, parsed.error);
    try {
      const [row] = await req.app.locals.db(table).insert(createValues(parsed.data)).returning('*');
      return res.status(201).json(dto(row));
    } catch (error) {
      throw mapDatabaseError(error);
    }
  });
  router.get(`/:${param}`, async (req, res) => {
    const id = validateId(req, res, param);
    if (!id) return;
    const row = await req.app.locals.db(table).where({ id }).first();
    if (!row) throw new ManagementError(404, 'NOT_FOUND', 'Resource not found.');
    return res.json(dto(row));
  });
  router.patch(`/:${param}`, async (req, res) => {
    const id = validateId(req, res, param);
    if (!id) return;
    const parsed = updateSchema.safeParse(req.body);
    if (!parsed.success) return sendValidationError(res, parsed.error);
    const db = req.app.locals.db;
    const current = await db(table).where({ id }).first();
    if (!current) throw new ManagementError(404, 'NOT_FOUND', 'Resource not found.');
    if (beforeUpdate) await beforeUpdate(db, current, parsed.data);
    try {
      const [updated] = await db(table).where({ id }).update(updateValues(parsed.data), ['*']);
      return res.json(dto(updated));
    } catch (error) {
      throw mapDatabaseError(error);
    }
  });
  router.delete(`/:${param}`, async (req, res) => {
    const id = validateId(req, res, param);
    if (!id) return;
    try {
      const deleted = await req.app.locals.db(table).where({ id }).delete();
      if (!deleted) throw new ManagementError(404, 'NOT_FOUND', 'Resource not found.');
      return res.status(204).end();
    } catch (error) {
      throw mapDatabaseError(error);
    }
  });
  api.use(path, router);
}

async function ensureGenreIds(trx, genreIds) {
  const found = await trx('genres').whereIn('id', genreIds).count({ total: '*' }).first();
  if (Number(found.total) !== genreIds.length) throw new ManagementError(422, 'VALIDATION_ERROR', 'One or more genres do not exist.');
}

async function movieDto(db, row) {
  const genres = await db('movie_genres as mg').join('genres as g', 'g.id', 'mg.genre_id')
    .where({ 'mg.movie_id': row.id }).orderBy('g.name').pluck('g.name');
  return {
    id: row.id,
    title: row.title,
    slug: row.slug,
    synopsis: row.synopsis,
    durationMinutes: row.duration_minutes,
    ageRating: row.age_rating,
    posterUrl: row.poster_url,
    trailerUrl: row.trailer_url ?? null,
    releaseDate: row.release_date instanceof Date ? row.release_date.toISOString().slice(0, 10) : String(row.release_date).slice(0, 10),
    status: row.status,
    genres,
  };
}

function movieRoutes(api, adminOnly) {
  const router = Router();
  router.use(...adminOnly);
  router.get('/', async (req, res) => {
    const paging = pageQuery(req, res);
    if (!paging) return;
    const db = req.app.locals.db;
    const totalRow = await db('movies').count({ total: '*' }).first();
    const rows = await db('movies').orderBy('release_date', 'desc').orderBy('id')
      .limit(paging.pageSize).offset((paging.page - 1) * paging.pageSize);
    const data = await Promise.all(rows.map((row) => movieDto(db, row)));
    return res.json(pageResult(data, paging.page, paging.pageSize, totalRow.total));
  });
  router.post('/', async (req, res) => {
    const parsed = movieInput.safeParse(req.body);
    if (!parsed.success) return sendValidationError(res, parsed.error);
    const db = req.app.locals.db;
    try {
      const movie = await db.transaction(async (trx) => {
        await ensureGenreIds(trx, parsed.data.genreIds);
        const [row] = await trx('movies').insert(toDatabaseFields(parsed.data)).returning('*');
        await trx('movie_genres').insert(parsed.data.genreIds.map((genre_id) => ({ movie_id: row.id, genre_id })));
        return row;
      });
      return res.status(201).json(await movieDto(db, movie));
    } catch (error) {
      throw mapDatabaseError(error);
    }
  });
  router.get('/:movieId', async (req, res) => {
    const id = validateId(req, res, 'movieId');
    if (!id) return;
    const db = req.app.locals.db;
    const row = await db('movies').where({ id }).first();
    if (!row) throw new ManagementError(404, 'NOT_FOUND', 'Movie not found.');
    return res.json(await movieDto(db, row));
  });
  router.patch('/:movieId', async (req, res) => {
    const id = validateId(req, res, 'movieId');
    if (!id) return;
    const parsed = movieUpdate.safeParse(req.body);
    if (!parsed.success) return sendValidationError(res, parsed.error);
    const db = req.app.locals.db;
    try {
      const row = await db.transaction(async (trx) => {
        const current = await trx('movies').where({ id }).forUpdate().first();
        if (!current) throw new ManagementError(404, 'NOT_FOUND', 'Movie not found.');
        if (parsed.data.genreIds) await ensureGenreIds(trx, parsed.data.genreIds);
        const values = toDatabaseFields(parsed.data);
        if (Object.keys(values).length) await trx('movies').where({ id }).update(values);
        if (parsed.data.genreIds) {
          await trx('movie_genres').where({ movie_id: id }).delete();
          await trx('movie_genres').insert(parsed.data.genreIds.map((genre_id) => ({ movie_id: id, genre_id })));
        }
        return trx('movies').where({ id }).first();
      });
      return res.json(await movieDto(db, row));
    } catch (error) {
      throw mapDatabaseError(error);
    }
  });
  router.delete('/:movieId', async (req, res) => {
    const id = validateId(req, res, 'movieId');
    if (!id) return;
    try {
      const deleted = await req.app.locals.db('movies').where({ id }).delete();
      if (!deleted) throw new ManagementError(404, 'NOT_FOUND', 'Movie not found.');
      return res.status(204).end();
    } catch (error) {
      throw mapDatabaseError(error);
    }
  });
  api.use('/admin/movies', router);
}

function seatDto(row) {
  return {
    id: row.id,
    row: row.row_label,
    number: row.seat_number,
    type: row.seat_type,
    pairId: row.pair_id,
    isActive: row.is_active,
  };
}

function roomSeatRoutes(api, adminOnly) {
  const router = Router();
  router.use(...adminOnly);
  router.get('/:roomId/seats', async (req, res) => {
    const roomId = validateId(req, res, 'roomId');
    if (!roomId) return;
    const db = req.app.locals.db;
    const room = await db('rooms').where({ id: roomId }).first('id');
    if (!room) throw new ManagementError(404, 'NOT_FOUND', 'Room not found.');
    const seats = await db('seats').where({ room_id: roomId }).orderBy('row_label').orderBy('seat_number');
    return res.json({ roomId, seats: seats.map(seatDto) });
  });
  router.put('/:roomId/seats', async (req, res) => {
    const roomId = validateId(req, res, 'roomId');
    if (!roomId) return;
    const parsed = roomSeatLayout.safeParse(req.body);
    if (!parsed.success) return sendValidationError(res, parsed.error);
    if (parsed.data.roomId !== roomId) return res.status(422).json({
      error: { code: 'VALIDATION_ERROR', message: 'Body roomId must match the path.' },
      requestId: res.locals.requestId,
    });
    const db = req.app.locals.db;
    try {
      await db.transaction(async (trx) => {
        const room = await trx('rooms').where({ id: roomId }).forUpdate().first('id');
        if (!room) throw new ManagementError(404, 'NOT_FOUND', 'Room not found.');
        const used = await trx('showtimes as st').join('showtime_seats as ss', 'ss.showtime_id', 'st.id')
          .where('st.room_id', roomId).whereNotNull('ss.booking_id').first('st.id');
        if (used) throw new ManagementError(409, 'RESOURCE_IN_USE', 'A room layout with bookings cannot be replaced.');
        const hasShowtimes = await trx('showtimes').where({ room_id: roomId }).first('id');
        if (hasShowtimes) throw new ManagementError(409, 'RESOURCE_IN_USE', 'A room layout with scheduled showtimes cannot be replaced.');
        await trx('seats').where({ room_id: roomId }).delete();
        await trx('seats').insert(parsed.data.seats.map((seat) => ({
          id: seat.id,
          room_id: roomId,
          row_label: seat.row,
          seat_number: seat.number,
          seat_type: seat.type,
          pair_id: seat.pairId,
          is_active: seat.isActive,
        })));
      });
      return res.json({ roomId, seats: parsed.data.seats });
    } catch (error) {
      throw mapDatabaseError(error);
    }
  });
  api.use('/admin/rooms', router);
}

function userDto(row) {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    role: row.role,
    emailVerified: Boolean(row.email_verified_at),
    cinemaId: row.cinema_id,
    isActive: row.is_active,
  };
}

function adminUserRoutes(api, adminOnly) {
  const router = Router();
  router.use(...adminOnly);
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    return next();
  });
  router.get('/', async (req, res) => {
    const paging = pageQuery(req, res);
    if (!paging) return;
    const db = req.app.locals.db;
    const query = db('users');
    const total = await query.clone().count({ total: '*' }).first();
    const rows = await query.clone().select('id', 'full_name', 'email', 'role', 'email_verified_at', 'cinema_id', 'is_active')
      .orderBy('email').limit(paging.pageSize).offset((paging.page - 1) * paging.pageSize);
    return res.json(pageResult(rows.map(userDto), paging.page, paging.pageSize, total.total));
  });
  router.get('/:userId', async (req, res) => {
    const id = validateId(req, res, 'userId');
    if (!id) return;
    const row = await req.app.locals.db('users').where({ id })
      .first('id', 'full_name', 'email', 'role', 'email_verified_at', 'cinema_id', 'is_active');
    if (!row) throw new ManagementError(404, 'NOT_FOUND', 'User not found.');
    return res.json(userDto(row));
  });
  router.patch('/:userId/access', async (req, res) => {
    const id = validateId(req, res, 'userId');
    if (!id) return;
    const parsed = userAccessInput.safeParse(req.body);
    if (!parsed.success) return sendValidationError(res, parsed.error);
    const db = req.app.locals.db;
    try {
      const updated = await db.transaction(async (trx) => {
        const current = await trx('users').where({ id }).forUpdate().first();
        if (!current) throw new ManagementError(404, 'NOT_FOUND', 'User not found.');
        const reducesAdminAccess = current.role === 'admin' && (!parsed.data.isActive || parsed.data.role !== 'admin');
        if (reducesAdminAccess) {
          if (id === req.user.id) throw new ManagementError(409, 'LAST_ADMIN', 'An administrator cannot remove their own administrator access.');
          const administrators = await trx('users').where({ role: 'admin', is_active: true }).orderBy('id').forUpdate().select('id');
          if (administrators.length <= 1) throw new ManagementError(409, 'LAST_ADMIN', 'The last active administrator cannot be disabled or demoted.');
        }
        const [row] = await trx('users').where({ id }).update({
          role: parsed.data.role,
          cinema_id: parsed.data.cinemaId,
          is_active: parsed.data.isActive,
          updated_at: trx.fn.now(),
        }, ['id', 'full_name', 'email', 'role', 'email_verified_at', 'cinema_id', 'is_active']);
        if (current.role !== row.role || current.cinema_id !== row.cinema_id || current.is_active !== row.is_active) {
          await trx('refresh_sessions').where({ user_id: id }).whereNull('revoked_at')
            .update({ revoked_at: trx.fn.now() });
        }
        return row;
      });
      return res.json(userDto(updated));
    } catch (error) {
      throw mapDatabaseError(error);
    }
  });
  api.use('/admin/users', router);
}

export function registerAdminRoutes(api, { jwtSecret = process.env.JWT_SECRET } = {}) {
  const adminOnly = [authenticate({ secret: jwtSecret }), authorize('admin')];
  resourceRoutes(api, { path: '/admin/cinemas', table: 'cinemas', param: 'cinemaId', createSchema: cinemaInput, updateSchema: cinemaUpdate, dto: cinemaDto, createValues: (v) => v }, adminOnly);
  movieRoutes(api, adminOnly);
  resourceRoutes(api, { path: '/admin/genres', table: 'genres', param: 'genreId', createSchema: genreInput, updateSchema: genreUpdate, dto: genreDto, createValues: (v) => v }, adminOnly);
  resourceRoutes(api, {
    path: '/admin/rooms', table: 'rooms', param: 'roomId', createSchema: roomInput,
    updateSchema: roomUpdate, dto: roomDto,
    beforeUpdate: async (db, current) => {
      const scheduled = await db('showtimes').where({ room_id: current.id }).first('id');
      if (scheduled) throw new ManagementError(409, 'RESOURCE_IN_USE', 'A room with scheduled showtimes cannot change cinema or supported formats.');
    },
  }, adminOnly);
  resourceRoutes(api, { path: '/admin/pricing-rules', table: 'pricing_rules', param: 'pricingRuleId', createSchema: pricingRuleInput, updateSchema: pricingRuleUpdate, dto: pricingRuleDto }, adminOnly);
  resourceRoutes(api, { path: '/admin/combos', table: 'combos', param: 'comboId', createSchema: comboInput, updateSchema: comboUpdate, dto: comboDto }, adminOnly);
  roomSeatRoutes(api, adminOnly);
  adminUserRoutes(api, adminOnly);
}
