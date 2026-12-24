import { z } from 'zod';
import { parsePageQuery, zodDetails } from './schemas.js';

function fail(res, result, status = 400) {
  return res.status(status).json({
    error: { code: status === 400 ? 'BAD_REQUEST' : 'VALIDATION_ERROR', message: 'Invalid query.', details: zodDetails(result.error) },
    requestId: res.locals.requestId,
  });
}

export function registerPublicCatalogRoutes(api) {
  api.get('/cinemas', async (req, res) => {
    const paging = parsePageQuery({ page: req.query.page, pageSize: req.query.pageSize });
    if (!paging.success) return fail(res, paging);
    const filters = z.object({ city: z.string().trim().max(100).optional() }).strict()
      .safeParse({ city: req.query.city });
    if (!filters.success) return fail(res, filters);
    const db = req.app.locals.db;
    const query = db('cinemas').where({ is_active: true });
    if (filters.data.city) query.whereILike('city', filters.data.city);
    const total = await query.clone().count({ total: '*' }).first();
    const rows = await query.clone().select('id', 'name', 'address', 'city')
      .orderBy('city').orderBy('name').orderBy('id').limit(paging.data.pageSize)
      .offset((paging.data.page - 1) * paging.data.pageSize);
    return res.json({
      data: rows,
      pagination: { ...paging.data, total: Number(total.total) },
    });
  });

  api.get('/combos', async (req, res) => {
    const paging = parsePageQuery({ page: req.query.page, pageSize: req.query.pageSize });
    if (!paging.success) return fail(res, paging);
    const filters = z.object({ cinemaId: z.string().uuid().optional() }).strict()
      .safeParse({ cinemaId: req.query.cinemaId });
    if (!filters.success) return fail(res, filters);
    const db = req.app.locals.db;
    const query = db('combos').where({ is_active: true })
      .whereIn('cinema_id', db('cinemas').select('id').where({ is_active: true }));
    if (filters.data.cinemaId) query.where({ cinema_id: filters.data.cinemaId.toLowerCase() });
    const total = await query.clone().count({ total: '*' }).first();
    const rows = await query.clone().select('id', 'name', 'description', 'price', 'image_url')
      .orderBy('name').orderBy('id').limit(paging.data.pageSize)
      .offset((paging.data.page - 1) * paging.data.pageSize);
    return res.json({
      data: rows.map((row) => ({
        id: row.id,
        name: row.name,
        description: row.description,
        price: row.price,
        imageUrl: row.image_url,
      })),
      pagination: { ...paging.data, total: Number(total.total) },
    });
  });

  api.get('/genres', async (req, res) => {
    const paging = parsePageQuery({ page: req.query.page, pageSize: req.query.pageSize ?? '50' });
    if (!paging.success) return fail(res, paging);
    const db = req.app.locals.db;
    const total = await db('genres').count({ total: '*' }).first();
    const rows = await db('genres')
      .select('id', 'name')
      .orderBy('name')
      .orderBy('id')
      .limit(paging.data.pageSize)
      .offset((paging.data.page - 1) * paging.data.pageSize);
    return res.json({
      data: rows.map((row) => ({ id: row.id, name: row.name })),
      pagination: { ...paging.data, total: Number(total.total) },
    });
  });
}
