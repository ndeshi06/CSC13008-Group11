import { Router } from 'express';
import { pageQuery, pageResult, sendValidationError, toDatabaseFields, validateId } from './admin-helpers.js';
import { ManagementError, mapDatabaseError } from './errors.js';
import { cinemaInput, cinemaUpdate } from './schemas.js';

function cinemaColumns(db) {
  return [
    'id', 'name', 'address', 'city', 'phone', 'email', 'is_active as isActive',
    db.raw('(select count(*)::integer from rooms where cinema_id = cinemas.id) as "roomCount"'),
  ];
}

async function assertCanDeactivate(trx, cinemaId) {
  const conflict = await trx('showtimes as st').join('rooms as r', 'r.id', 'st.room_id')
    .where('r.cinema_id', cinemaId)
    .whereRaw(`(
      st.status in ('on_sale', 'started') or exists (
        select 1 from bookings b where b.showtime_id = st.id and (
          (b.status in ('held', 'pending_payment') and b.expires_at > statement_timestamp())
          or (b.status = 'confirmed' and st.ends_at > statement_timestamp())
        )
      )
    )`).first('st.id');
  if (conflict) {
    throw new ManagementError(409, 'RESOURCE_IN_USE', 'This cinema has active showtimes or bookings.');
  }
}

async function updateCinema(db, id, changes) {
  return db.transaction(async (trx) => {
    // Scheduling and holds take a shared lock on this row. Check dependencies
    // in a separate statement so we see any sales committed while waiting.
    const current = await trx('cinemas').where({ id }).forUpdate().first('is_active');
    if (!current) throw new ManagementError(404, 'NOT_FOUND', 'Cinema not found.');
    if (current.is_active && changes.isActive === false) await assertCanDeactivate(trx, id);
    const [updated] = await trx('cinemas').where({ id })
      .update(toDatabaseFields(changes), cinemaColumns(trx));
    return updated;
  });
}

export function registerCinemaRoutes(api, adminOnly) {
  const router = Router();
  router.use(...adminOnly);

  router.get('/', async (req, res) => {
    const paging = pageQuery(req, res);
    if (!paging) return;
    const db = req.app.locals.db;
    const { total } = await db('cinemas').count({ total: '*' }).first();
    const rows = await db('cinemas').select(cinemaColumns(db)).orderBy('id')
      .limit(paging.pageSize).offset((paging.page - 1) * paging.pageSize);
    return res.json(pageResult(rows, paging.page, paging.pageSize, total));
  });

  router.post('/', async (req, res) => {
    const parsed = cinemaInput.safeParse(req.body);
    if (!parsed.success) return sendValidationError(res, parsed.error);
    const db = req.app.locals.db;
    const [row] = await db('cinemas').insert(toDatabaseFields(parsed.data)).returning(cinemaColumns(db));
    return res.status(201).json(row);
  });

  router.get('/:cinemaId', async (req, res) => {
    const id = validateId(req, res, 'cinemaId');
    if (!id) return;
    const db = req.app.locals.db;
    const row = await db('cinemas').where({ id }).first(...cinemaColumns(db));
    if (!row) throw new ManagementError(404, 'NOT_FOUND', 'Cinema not found.');
    return res.json(row);
  });

  router.patch('/:cinemaId', async (req, res) => {
    const id = validateId(req, res, 'cinemaId');
    if (!id) return;
    const parsed = cinemaUpdate.safeParse(req.body);
    if (!parsed.success) return sendValidationError(res, parsed.error);
    return res.json(await updateCinema(req.app.locals.db, id, parsed.data));
  });

  router.delete('/:cinemaId', async (req, res) => {
    const id = validateId(req, res, 'cinemaId');
    if (!id) return;
    await updateCinema(req.app.locals.db, id, { isActive: false });
    return res.status(204).end();
  });

  router.use((error, _req, _res, next) => next(mapDatabaseError(error)));
  api.use('/admin/cinemas', router);
}
