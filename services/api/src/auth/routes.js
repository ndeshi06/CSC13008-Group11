import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { authenticate } from './middleware.js';
import { configuredOrigins, refreshCookieOptions } from './security.js';

const emailSchema = z.string().trim().email().max(254);
const passwordSchema = z.string().min(1).max(72);
const registerSchema = z.object({
  email: emailSchema,
}).strict();
const loginSchema = z.object({ email: emailSchema, password: passwordSchema }).strict();
const tokenSchema = z.object({ token: z.string().min(1).max(512) }).strict();
const forgotSchema = z.object({ email: emailSchema }).strict();
const resetSchema = z.object({
  token: z.string().min(1).max(512),
  password: z.string().min(12).max(72),
  fullName: z.string().trim().min(2).max(100).optional(),
}).strict();
const setPasswordSchema = z.object({
  token: z.string().min(1).max(512),
  fullName: z.string().trim().min(2).max(100),
  password: z.string().min(12).max(72),
}).strict();
const profileSchema = z.object({ fullName: z.string().trim().min(2).max(100) }).strict();
const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(256),
  newPassword: z.string().min(1).max(256),
}).strict();
const ACCOUNT_BOOKING_CATEGORIES = new Set(['all', 'active', 'used', 'cancelled', 'expired']);

const FULLY_USED_SQL = `b.status = 'confirmed'
  and exists (select 1 from tickets t where t.booking_id = b.id)
  and not exists (select 1 from tickets t where t.booking_id = b.id and t.checked_in_at is null)`;

const USABLE_CONFIRMED_SQL = `b.status = 'confirmed'
  and st.ends_at > ?
  and (not exists (select 1 from tickets t where t.booking_id = b.id)
    or exists (select 1 from tickets t where t.booking_id = b.id and t.checked_in_at is null))`;

function parseStrictPositiveInt(raw, fallback) {
  if (raw === undefined) return fallback;
  if (typeof raw !== 'string' || !/^[1-9]\d*$/.test(raw)) return null;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function applyBookingCategoryFilter(query, db, category, asOf) {
  if (category === 'active') {
    return query.where(db.raw(
      `((b.status in ('held', 'pending_payment') and b.expires_at > ?) or (${USABLE_CONFIRMED_SQL}))`,
      [asOf, asOf],
    ));
  }
  if (category === 'used') {
    return query.where(db.raw(`(${FULLY_USED_SQL})`));
  }
  if (category === 'cancelled') {
    return query.where('b.status', 'cancelled');
  }
  if (category === 'expired') {
    return query.where(db.raw(
      `(b.status = 'expired' or (b.status in ('held', 'pending_payment') and b.expires_at <= ?))`,
      [asOf],
    ));
  }
  return query;
}

function details(error) {
  return error.issues.map((issue) => ({ field: issue.path.join('.'), message: issue.message }));
}

function validateBody(schema, req, res, sendError) {
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    sendError(res, 422, 'VALIDATION_ERROR', 'Invalid request body.', details(parsed.error));
    return null;
  }
  return parsed.data;
}

function setRefreshCookie(res, result) {
  const maxAge = Math.max(0, result.refreshExpiresAt.getTime() - Date.now());
  res.cookie('refreshToken', result.refreshToken, {
    ...refreshCookieOptions(),
    expires: result.refreshExpiresAt,
    maxAge,
  });
}

function clearRefreshCookie(res) {
  res.clearCookie('refreshToken', refreshCookieOptions());
}

function actionMessage(template) {
  return template === 'verify-email'
    ? 'If the address can be registered, a verification email will be sent.'
    : 'If the account exists, a password reset email will be sent.';
}

export function registerAuthRoutes(api, {
  authService,
  deliverAuthAction,
  sendError,
  noStore,
  allowedOrigins = configuredOrigins(),
  jwtSecret = process.env.JWT_SECRET,
}) {
  const router = Router();
  router.use(noStore);
  const loginLimit = rateLimit({
    windowMs: 15 * 60_000,
    limit: 10,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => sendError(res, 429, 'RATE_LIMITED', 'Too many sign-in attempts.'),
  });
  const actionLimit = rateLimit({
    windowMs: 15 * 60_000,
    limit: 5,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => sendError(res, 429, 'RATE_LIMITED', 'Too many account requests.'),
  });
  const refreshOrigin = (req, res, next) => {
    if (!allowedOrigins.has(req.get('origin'))) {
      return sendError(res, 403, 'ORIGIN_NOT_ALLOWED', 'Request origin is not allowed.');
    }
    return next();
  };

  router.post('/register', actionLimit, async (req, res) => {
    const input = validateBody(registerSchema, req, res, sendError);
    if (!input) return;
    if (!deliverAuthAction) {
      return sendError(res, 503, 'SERVICE_UNAVAILABLE', 'Email delivery is not configured.');
    }
    const result = await authService.register(req.app.locals.db, input);
    if (result.action) await deliverAuthAction(result.action);
    return res.status(202).json({ message: actionMessage('verify-email') });
  });

  router.post('/verify-email', actionLimit, async (req, res) => {
    const input = validateBody(tokenSchema, req, res, sendError);
    if (!input) return;
    const result = await authService.verifyEmail(req.app.locals.db, input.token);
    return res.json({
      message: 'Email verified. Set a password to complete registration.',
      setupToken: result.setupToken,
      expiresAt: result.expiresAt.toISOString(),
    });
  });

  router.post('/set-password', actionLimit, async (req, res) => {
    const input = validateBody(setPasswordSchema, req, res, sendError);
    if (!input) return;
    await authService.setPassword(req.app.locals.db, input.token, input);
    return res.json({ message: 'Password set. You can now sign in.' });
  });

  router.post('/login', loginLimit, noStore, async (req, res) => {
    const input = validateBody(loginSchema, req, res, sendError);
    if (!input) return;
    const result = await authService.login(req.app.locals.db, input);
    setRefreshCookie(res, result);
    return res.json(result.session);
  });

  router.post('/refresh', noStore, refreshOrigin, async (req, res) => {
    const result = await authService.refresh(req.app.locals.db, req.cookies?.refreshToken);
    setRefreshCookie(res, result);
    return res.json(result.session);
  });

  router.post('/logout', noStore, refreshOrigin, async (req, res) => {
    await authService.logout(req.app.locals.db, req.cookies?.refreshToken);
    clearRefreshCookie(res);
    return res.status(204).end();
  });

  router.post('/forgot-password', actionLimit, async (req, res) => {
    const input = validateBody(forgotSchema, req, res, sendError);
    if (!input) return;
    if (!deliverAuthAction) {
      return sendError(res, 503, 'SERVICE_UNAVAILABLE', 'Email delivery is not configured.');
    }
    const result = await authService.forgotPassword(req.app.locals.db, input.email);
    if (result.action) await deliverAuthAction(result.action);
    return res.status(202).json({ message: actionMessage('reset-password') });
  });

  router.post('/reset-password', actionLimit, async (req, res) => {
    const input = validateBody(resetSchema, req, res, sendError);
    if (!input) return;
    if (input.fullName) {
      await authService.resetPassword(req.app.locals.db, input.token, input.password, input.fullName);
    } else {
      await authService.resetPassword(req.app.locals.db, input.token, input.password);
    }
    return res.json({ message: 'Password updated. Sign in again with the new password.' });
  });

  api.use('/auth', router);

  const account = Router();
  const requireUser = authenticate({ secret: jwtSecret });
  account.get('/me', noStore, requireUser, (req, res) => res.json({
    id: req.user.id,
    fullName: req.user.fullName,
    email: req.user.email,
    role: req.user.role,
    emailVerified: req.user.emailVerified,
    cinemaId: req.user.cinemaId,
    isActive: req.user.isActive,
  }));
  account.patch('/me', noStore, requireUser, async (req, res) => {
    const input = validateBody(profileSchema, req, res, sendError);
    if (!input) return;
    const [user] = await req.app.locals.db('users').where({ id: req.user.id }).update({
      full_name: input.fullName,
      updated_at: req.app.locals.db.fn.now(),
    }, ['id', 'full_name', 'email', 'role', 'cinema_id', 'email_verified_at', 'is_active']);
    if (!user) return sendError(res, 404, 'NOT_FOUND', 'Account not found.');
    return res.json({
      id: user.id,
      fullName: user.full_name,
      email: user.email,
      role: user.role,
      emailVerified: Boolean(user.email_verified_at),
      cinemaId: user.cinema_id,
      isActive: user.is_active,
    });
  });
  account.post('/me/password', noStore, requireUser, actionLimit, async (req, res) => {
    const input = validateBody(changePasswordSchema, req, res, sendError);
    if (!input) return;
    await authService.changePassword(req.app.locals.db, req.user.id, input);
    return res.json({ message: 'Password updated. Sign in again with the new password.' });
  });
  account.post('/me/sessions/revoke', noStore, requireUser, actionLimit, async (req, res) => {
    await authService.revokeSessions(req.app.locals.db, req.user.id);
    return res.status(204).end();
  });
  account.get('/me/bookings', noStore, requireUser, async (req, res) => {
    const page = parseStrictPositiveInt(req.query.page, 1);
    const pageSize = parseStrictPositiveInt(req.query.pageSize, 20);
    const category = req.query.category === undefined ? 'all' : req.query.category;
    if (
      page === null ||
      pageSize === null ||
      pageSize > 100 ||
      typeof category !== 'string' ||
      !ACCOUNT_BOOKING_CATEGORIES.has(category)
    ) {
      return sendError(res, 400, 'BAD_REQUEST', 'Invalid pagination or category query.');
    }
    const db = req.app.locals.db;
    const asOf = new Date();

    const { summary, totalCount, rows } = await db.transaction(async (trx) => {
      const summaryRow = await trx('bookings as b')
        .join('showtimes as st', 'st.id', 'b.showtime_id')
        .where('b.user_id', req.user.id)
        .select(
          db.raw('count(*)::int as all_count'),
          db.raw(
            `count(*) filter (where (b.status in ('held', 'pending_payment') and b.expires_at > ?) or (${USABLE_CONFIRMED_SQL}))::int as active_count`,
            [asOf, asOf],
          ),
          db.raw(`count(*) filter (where ${FULLY_USED_SQL})::int as used_count`),
          db.raw(`count(*) filter (where b.status = 'cancelled')::int as cancelled_count`),
          db.raw(
            `count(*) filter (where b.status = 'expired' or (b.status in ('held', 'pending_payment') and b.expires_at <= ?))::int as expired_count`,
            [asOf],
          ),
        )
        .first();
      const computedSummary = {
        all: Number(summaryRow?.all_count ?? 0),
        active: Number(summaryRow?.active_count ?? 0),
        used: Number(summaryRow?.used_count ?? 0),
        cancelled: Number(summaryRow?.cancelled_count ?? 0),
        expired: Number(summaryRow?.expired_count ?? 0),
      };

      let rowsBuilder = trx('bookings as b')
        .join('showtimes as st', 'st.id', 'b.showtime_id')
        .join('movies as m', 'm.id', 'st.movie_id')
        .join('rooms as r', 'r.id', 'st.room_id')
        .join('cinemas as c', 'c.id', 'r.cinema_id')
        .where('b.user_id', req.user.id);
      rowsBuilder = applyBookingCategoryFilter(rowsBuilder, db, category, asOf);

      const selectedRows = await rowsBuilder
        .orderBy(
          db.raw(
            `case
              when (${USABLE_CONFIRMED_SQL}) then 1
              when b.status in ('held', 'pending_payment') and b.expires_at > ? then 2
              when b.status = 'confirmed' then 3
              when b.status = 'cancelled' then 4
              else 5
            end`,
            [asOf, asOf],
          ),
        )
        .orderBy('b.created_at', 'desc')
        .orderBy('b.id', 'desc')
        .limit(pageSize)
        .offset((page - 1) * pageSize)
        .select(
          'b.id',
          'b.booking_code',
          'b.showtime_id',
          'b.status',
          'b.total_amount',
          'b.currency',
          'b.expires_at',
          'b.created_at',
          'st.starts_at',
          'st.ends_at',
          'st.format',
          'm.id as movie_id',
          'm.title as movie_title',
          'm.poster_url',
          'm.age_rating',
          'c.id as cinema_id',
          'c.name as cinema_name',
          'c.city as cinema_city',
          'r.id as room_id',
          'r.name as room_name',
          db.raw(`coalesce((
            select json_agg(bs.seat_id order by bs.seat_id)
            from booking_seats bs
            where bs.booking_id = b.id
          ), '[]'::json) as seat_ids`),
          db.raw(`coalesce((
            select json_agg(json_build_object(
              'comboId', bc.combo_id, 'name', c2.name, 'quantity', bc.quantity, 'unitPrice', bc.unit_price
              ) order by c2.name)
            from booking_combos bc join combos c2 on c2.id = bc.combo_id
            where bc.booking_id = b.id
          ), '[]'::json) as combos`),
          db.raw('(select count(*)::int from tickets t where t.booking_id = b.id) as ticket_count'),
          db.raw('(select count(*)::int from tickets t where t.booking_id = b.id and t.checked_in_at is not null) as checked_in_count'),
        );

      return {
        summary: computedSummary,
        totalCount: computedSummary[category] ?? computedSummary.all,
        rows: selectedRows,
      };
    }, { isolationLevel: 'repeatable read', readOnly: true });

    const data = rows.map((row) => {
      const isElapsedHold =
        ['held', 'pending_payment'].includes(row.status) &&
        row.expires_at != null &&
        row.expires_at <= asOf;
      const effectiveStatus = isElapsedHold ? 'expired' : row.status;
      const ticketCount = Number(row.ticket_count ?? 0);
      const checkedInCount = Number(row.checked_in_count ?? 0);
      const hasCheckin = checkedInCount > 0;
      const usageStatus =
        row.status !== 'confirmed' || checkedInCount === 0
          ? 'unused'
          : (ticketCount > 0 && checkedInCount >= ticketCount ? 'used' : 'partial');
      return {
        id: row.id,
        bookingCode: row.booking_code,
        showtimeId: row.showtime_id,
        status: row.status,
        effectiveStatus,
        usageStatus,
        ticketCount,
        checkedInCount,
        seatIds: row.seat_ids ?? [],
        combos: (row.combos ?? []).map((combo) => ({ ...combo, unitPrice: Number(combo.unitPrice) })),
        total: Number(row.total_amount),
        currency: row.currency,
        expiresAt: row.expires_at?.toISOString() ?? null,
        canCancel:
          (['held', 'pending_payment'].includes(row.status) && row.expires_at > asOf) ||
          (row.status === 'confirmed' && !hasCheckin && row.starts_at > new Date(asOf.getTime() + 60 * 60_000)),
        createdAt: row.created_at.toISOString(),
        showtime: row.movie_title
          ? {
              id: row.showtime_id,
              movieId: row.movie_id,
              movieTitle: row.movie_title,
              posterUrl: row.poster_url ?? null,
              ageRating: row.age_rating ?? null,
              cinemaId: row.cinema_id,
              cinemaName: row.cinema_name,
              city: row.cinema_city,
              roomId: row.room_id,
              roomName: row.room_name,
              startsAt: row.starts_at.toISOString(),
              endsAt: row.ends_at.toISOString(),
              format: row.format,
            }
          : null,
      };
    });
    return res.json({
      data,
      pagination: { page, pageSize, total: totalCount },
      summary,
    });
  });
  api.use(account);

}
