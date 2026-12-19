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
  account.get('/me/bookings', noStore, requireUser, async (req, res) => {
    const page = Number.parseInt(req.query.page ?? '1', 10);
    const pageSize = Number.parseInt(req.query.pageSize ?? '20', 10);
    if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100) {
      return sendError(res, 400, 'BAD_REQUEST', 'Invalid pagination query.');
    }
    const db = req.app.locals.db;
    const totalRow = await db('bookings').where({ user_id: req.user.id }).count({ total: '*' }).first();
    const rows = await db('bookings as b')
      .leftJoin('booking_seats as bs', 'bs.booking_id', 'b.id')
      .leftJoin('tickets as t', 't.booking_id', 'b.id')
      .join('showtimes as st', 'st.id', 'b.showtime_id')
      .where('b.user_id', req.user.id)
      .groupBy('b.id', 'st.starts_at')
      .orderBy('b.created_at', 'desc')
      .limit(pageSize)
      .offset((page - 1) * pageSize)
      .select(
        'b.id', 'b.booking_code', 'b.showtime_id', 'b.status', 'b.total_amount',
        'b.currency', 'b.expires_at', 'b.created_at', 'st.starts_at',
        db.raw('coalesce(json_agg(distinct bs.seat_id) filter (where bs.seat_id is not null), \'[]\') as seat_ids'),
        db.raw(`coalesce((
          select json_agg(json_build_object(
            'comboId', bc.combo_id, 'name', c.name, 'quantity', bc.quantity, 'unitPrice', bc.unit_price
            ) order by c.name)
          from booking_combos bc join combos c on c.id = bc.combo_id
          where bc.booking_id = b.id
        ), '[]'::json) as combos`),
        db.raw('coalesce(bool_or(t.checked_in_at is not null), false) as has_checkin'),
      );
    const now = new Date();
    const data = rows.map((row) => ({
      id: row.id,
      bookingCode: row.booking_code,
      showtimeId: row.showtime_id,
      status: row.status,
      seatIds: row.seat_ids,
      combos: (row.combos ?? []).map((combo) => ({ ...combo, unitPrice: Number(combo.unitPrice) })),
      total: Number(row.total_amount),
      currency: row.currency,
      expiresAt: row.expires_at?.toISOString() ?? null,
      canCancel: (['held', 'pending_payment'].includes(row.status) && row.expires_at > now) ||
        (row.status === 'confirmed' && !row.has_checkin && row.starts_at > new Date(now.getTime() + 60 * 60_000)),
      createdAt: row.created_at.toISOString(),
    }));
    return res.json({
      data,
      pagination: { page, pageSize, total: Number(totalRow.total) },
    });
  });
  api.use(account);

}
