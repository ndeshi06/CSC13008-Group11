import { randomUUID } from 'node:crypto';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { AuthorizationError } from './auth/authorization.js';
import { AuthServiceError, createAuthService } from './auth/auth-service.js';
import { optionalAuthenticate } from './auth/middleware.js';
import { registerAuthRoutes } from './auth/routes.js';
import { configuredOrigins } from './auth/security.js';
import { registerAdminRoutes } from './management/admin-routes.js';
import { ManagementError } from './management/errors.js';
import { registerShowtimeRoutes } from './management/showtime-routes.js';
import { registerPublicCatalogRoutes } from './management/public-catalog-routes.js';
import { registerOperationsRoutes } from './management/operations-routes.js';
import { BookingError, bookingService } from './booking-service.js';
import { registerBookingRoutes } from './booking/routes.js';
import { parseHoldBody } from './hold-validation.js';
import { createAuthActionDelivery } from './internal/notification-outbox.js';
import { registerPaymentWebhook } from './internal/payment-webhook.js';
import { getMovie, listMovies, parseMovieQuery } from './movies.js';
import { isUuid } from './query-validation.js';
import { listShowtimeMovies, listShowtimes, parseShowtimeMovieQuery, parseShowtimeQuery } from './showtimes.js';

const bodyErrors = new Map([
  ['entity.parse.failed', [400, 'BAD_REQUEST', 'Invalid JSON request body.']],
  ['entity.too.large', [413, 'PAYLOAD_TOO_LARGE', 'Request body is too large.']],
  ['charset.unsupported', [415, 'UNSUPPORTED_MEDIA_TYPE', 'Unsupported request charset.']],
  ['encoding.unsupported', [415, 'UNSUPPORTED_MEDIA_TYPE', 'Unsupported request encoding.']],
  ['request.aborted', [400, 'BAD_REQUEST', 'Incomplete request body.']],
  ['request.size.invalid', [400, 'BAD_REQUEST', 'Invalid request body size.']],
]);

const bookingStatuses = new Map([
  ['BAD_REQUEST', 400],
  ['NOT_FOUND', 404],
  ['SEAT_UNAVAILABLE', 409],
  ['HOLD_EXPIRED', 409],
  ['IDEMPOTENCY_CONFLICT', 409],
  ['INVALID_SEAT_SELECTION', 422],
  ['SERVICE_UNAVAILABLE', 503],
]);

function trackRequest(req, res, next) {
  if (process.env.DEBUG_PROXY_HEADERS === 'true') {
    console.log(JSON.stringify({
      event: 'debug.proxy_headers',
      xff: req.headers['x-forwarded-for'] ?? null,
      xVercelForwardedFor: req.headers['x-vercel-forwarded-for'] ?? null,
      xRealIp: req.headers['x-real-ip'] ?? null,
      trueClientIp: req.headers['true-client-ip'] ?? null,
      forwarded: req.headers['forwarded'] ?? null,
      socket: req.socket.remoteAddress ?? null,
    }));
  }
  const requestId = randomUUID();
  const startedAt = performance.now();

  res.locals.requestId = requestId;
  res.set('X-Request-Id', requestId);
  res.once('finish', () => {
    console.log(JSON.stringify({
      event: 'http.request',
      requestId,
      method: req.method,
      status: res.statusCode,
      durationMs: Math.round(performance.now() - startedAt),
    }));
  });

  next();
}

function sendError(res, status, code, message, details) {
  return res.status(status).json({
    error: { code, message, details },
    requestId: res.locals.requestId,
  });
}

function handleError(error, _req, res, next) {
  if (res.headersSent) return next(error);

  const bodyError = bodyErrors.get(error.type);
  if (bodyError) return sendError(res, ...bodyError);
  if (error instanceof URIError && error.status === 400) {
    return sendError(res, 400, 'BAD_REQUEST', 'Invalid URL encoding.');
  }

  if (error instanceof BookingError && bookingStatuses.has(error.code)) {
    return sendError(res, bookingStatuses.get(error.code), error.code, error.message, error.details);
  }
  if (error instanceof AuthorizationError) {
    return sendError(res, error.status, error.code, error.message);
  }
  if (error instanceof AuthServiceError) {
    return sendError(res, error.status, error.code, error.message, error.details);
  }
  if (error instanceof ManagementError) {
    return sendError(res, error.status, error.code, error.message, error.details);
  }

  const errorHeader = String(error);
  const stack = error.stack?.startsWith(errorHeader + '\n')
    ? error.stack.slice(errorHeader.length + 1)
    : undefined;

  console.error(JSON.stringify({
    event: 'http.error',
    requestId: res.locals.requestId,
    stack,
  }));

  return sendError(res, 500, 'INTERNAL_ERROR', 'An unexpected error occurred.');
}

function noStore(_req, res, next) {
  res.set('Cache-Control', 'no-store');
  next();
}

export function createApp({
  bookings = bookingService,
  jwtSecret = process.env.JWT_SECRET,
  authService = createAuthService({ jwtSecret }),
  deliverAuthAction = process.env.NOTIFICATION_SERVICE_URL ? createAuthActionDelivery() : undefined,
  paymentWebhookSecret = process.env.PAYMENT_WEBHOOK_SECRET,
  ticketQrSecret = process.env.TICKET_QR_SECRET,
  allowedOrigins = configuredOrigins(),
} = {}) {
  const app = express();
  const api = express.Router();
  const holdLimit = rateLimit({
    windowMs: 60_000,
    limit: Number.parseInt(process.env.BOOKING_HOLD_RATE_LIMIT ?? "", 10) || 10,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => sendError(res, 429, 'RATE_LIMITED', 'Too many requests.'),
  });

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(trackRequest);
  app.use(cookieParser());

  api.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'api', timestamp: new Date().toISOString() });
  });

  api.get('/movies', async (req, res) => {
    const { options, details } = parseMovieQuery(req.query);
    if (details.length) {
      return sendError(res, 400, 'BAD_REQUEST', 'Invalid movie list query.', details);
    }
    return res.json(await listMovies(req.app.locals.db, options));
  });

  api.get('/movies/:movieId', async (req, res) => {
    const { movieId } = req.params;
    if (!isUuid(movieId)) {
      return sendError(res, 400, 'BAD_REQUEST', 'movieId must be a UUID.');
    }
    const movie = await getMovie(req.app.locals.db, movieId);
    if (!movie) return sendError(res, 404, 'NOT_FOUND', 'Movie not found.');
    return res.json(movie);
  });

  api.get('/showtimes', async (req, res) => {
    const { options, details } = parseShowtimeQuery(req.query);
    if (details.length) {
      return sendError(res, 400, 'BAD_REQUEST', 'Invalid showtime list query.', details);
    }
    return res.json(await listShowtimes(req.app.locals.db, options));
  });

  api.get('/showtimes/movies', async (req, res) => {
    const { options, details } = parseShowtimeMovieQuery(req.query);
    if (details.length) {
      return sendError(res, 400, 'BAD_REQUEST', 'Invalid showtime movie list query.', details);
    }
    return res.json(await listShowtimeMovies(req.app.locals.db, options));
  });

  api.get('/showtimes/:showtimeId/seats', noStore, async (req, res) => {
    const { showtimeId } = req.params;
    if (!isUuid(showtimeId)) {
      return sendError(res, 400, 'BAD_REQUEST', 'showtimeId must be a UUID.');
    }
    return res.json(await bookings.getSeatMap(req.app.locals.db, { showtimeId: showtimeId.toLowerCase() }));
  });

  api.post('/bookings/holds', optionalAuthenticate(), async (req, res) => {
    if (!req.is('application/json')) {
      return sendError(res, 415, 'UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json.');
    }
    const idempotencyKey = req.get('idempotency-key');
    if (!isUuid(idempotencyKey)) {
      return sendError(res, 400, 'BAD_REQUEST', 'Idempotency-Key must be a UUID.');
    }
    const { options, details } = parseHoldBody(req.body);
    if (details.length) {
      return sendError(res, 422, 'VALIDATION_ERROR', 'Invalid hold request.', details);
    }
    const result = await bookings.createHold(req.app.locals.db, {
      ...options,
      idempotencyKey: idempotencyKey.toLowerCase(),
      userId: req.user?.id,
      customerName: req.user?.fullName,
      customerEmail: req.user?.email,
    });
    return res.status(201).json(result);
  });

  registerAuthRoutes(api, {
    authService,
    deliverAuthAction,
    sendError,
    noStore,
    allowedOrigins,
    jwtSecret,
  });
  registerBookingRoutes(api, {
    jwtSecret,
    ticketQrSecret,
    paymentReturnSecret: paymentWebhookSecret,
  });
  registerPaymentWebhook(api, { secret: paymentWebhookSecret, ticketQrSecret });
  registerAdminRoutes(api, { jwtSecret });
  registerShowtimeRoutes(api, { jwtSecret });
  registerPublicCatalogRoutes(api);
  registerOperationsRoutes(api, { jwtSecret, ticketQrSecret });

  app.post('/api/v1/bookings/holds', noStore, holdLimit);
  app.use('/api/v1', (req, res, next) => {
    const origin = req.get('origin');
    if (origin && !allowedOrigins.has(origin)) {
      return sendError(res, 403, 'ORIGIN_NOT_ALLOWED', 'Request origin is not allowed.');
    }
    const needsCredentials = ['/auth/login', '/auth/refresh', '/auth/logout'].includes(req.path);
    return cors({ origin: true, credentials: needsCredentials })(req, res, next);
  });
  app.use('/api/v1', express.json({
    limit: '100kb',
    verify(req, _res, buffer) { req.rawBody = Buffer.from(buffer); },
  }), api);
  app.use((_req, res) => sendError(res, 404, 'NOT_FOUND', 'Route not found.'));
  app.use(handleError);

  return app;
}
