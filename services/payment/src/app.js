
import { randomUUID } from 'node:crypto';
import express from 'express';
import helmet from 'helmet';
import { z } from 'zod';
import { authenticateCore } from './security.js';
import {
  createPaymentSession,
  simulatePayment,
  processSePayIpn,
} from './payment-service.js';
import { ManagementError } from './shared-errors.js';
import { config } from './config.js';

const createSchema = z.object({
  id: z.string().uuid(),
  bookingId: z.string().uuid(),
  amount: z.number().int().nonnegative(),
  currency: z.literal('VND'),
  expiresAt: z.string().datetime({ offset: true }),
}).strict();

const simulateSchema = z.object({
  outcome: z.enum(['succeeded', 'failed']),
}).strict();

const idempotencyUuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const app = express();

app.disable('x-powered-by');
app.use(helmet());

app.use((req, res, next) => {
  res.locals.requestId = randomUUID();
  res.set('X-Request-Id', res.locals.requestId);
  next();
});

app.use(express.json({ limit: '32kb' }));

app.get('/', (_req, res) =>
  res.json({
    message: 'Payment Service is running',
    service: 'payment-service',
  })
);

app.get('/health', (_req, res) =>
  res.json({
    status: 'ok',
    service: 'payment-service',
    timestamp: new Date().toISOString(),
    uptime: Math.floor(process.uptime()),
  })
);

// SePay Gateway IPN
app.post('/webhooks/sepay', async (req, res, next) => {
  const secret = config.sepay.ipnSecret;

  if (!secret || req.get('x-secret-key') !== secret) {
    return res.status(401).json({
      error: 'INVALID_IPN_SECRET',
    });
  }

  try {
    const result = await processSePayIpn(
      req.app.locals.db,
      req.body
    );

    return res.status(200).json({
      success: true,
      ...result,
    });
  } catch (error) {
    return next(error);
  }
});

// Create payment session
app.post('/internal/v1/payment-sessions', async (req, res, next) => {
  if (!await authenticateCore(req, 'payments:write')) {
    return next(new ManagementError(
      401,
      'INVALID_SERVICE_CREDENTIALS',
      'Service credentials are invalid.'
    ));
  }

  const parsed = createSchema.safeParse(req.body);

  if (!parsed.success) {
    return next(new ManagementError(
      400,
      'INVALID_REQUEST',
      'Payment session request is invalid.'
    ));
  }

  const key = req.get('idempotency-key');

  if (!idempotencyUuid.test(key ?? '')) {
    return next(new ManagementError(
      400,
      'INVALID_REQUEST',
      'Idempotency-Key must be a UUID.'
    ));
  }

  if (new Date(parsed.data.expiresAt) <= new Date()) {
    return next(new ManagementError(
      422,
      'PAYMENT_SESSION_EXPIRED',
      'Payment session expiry must be in the future.'
    ));
  }

  try {
    return res.status(201).json(
      await createPaymentSession(req.app.locals.db, parsed.data, key)
    );
  } catch (error) {
    return next(error);
  }
});

// Mock payment fallback
app.post('/internal/v1/payment-sessions/:paymentSessionId/simulate', async (req, res, next) => {
  if (!await authenticateCore(req, 'payments:write')) {
    return next(new ManagementError(
      401,
      'INVALID_SERVICE_CREDENTIALS',
      'Service credentials are invalid.'
    ));
  }

  if (!z.string().uuid().safeParse(req.params.paymentSessionId).success) {
    return next(new ManagementError(
      400,
      'INVALID_REQUEST',
      'Payment session ID must be a UUID.'
    ));
  }

  const parsed = simulateSchema.safeParse(req.body);

  if (!parsed.success) {
    return next(new ManagementError(
      400,
      'INVALID_REQUEST',
      'Payment outcome is invalid.'
    ));
  }

  const key = req.get('idempotency-key');

  if (!idempotencyUuid.test(key ?? '')) {
    return next(new ManagementError(
      400,
      'INVALID_REQUEST',
      'Idempotency-Key must be a UUID.'
    ));
  }

  try {
    return res.json(
      await simulatePayment(
        req.app.locals.db,
        req.params.paymentSessionId.toLowerCase(),
        parsed.data.outcome,
        key
      )
    );
  } catch (error) {
    return next(error);
  }
});

// Get payment session
app.get('/internal/v1/payment-sessions/:paymentSessionId', async (req, res, next) => {
  if (!await authenticateCore(req, 'payments:read')) {
    return next(new ManagementError(
      401,
      'INVALID_SERVICE_CREDENTIALS',
      'Service credentials are invalid.'
    ));
  }

  if (!z.string().uuid().safeParse(req.params.paymentSessionId).success) {
    return next(new ManagementError(
      400,
      'INVALID_REQUEST',
      'Payment session ID must be a UUID.'
    ));
  }

  try {
    const row = await req.app.locals.db('payment_sessions')
      .where({ id: req.params.paymentSessionId.toLowerCase() })
      .first();

    if (!row) {
      return next(new ManagementError(
        404,
        'PAYMENT_SESSION_NOT_FOUND',
        'Payment session not found.'
      ));
    }

    return res.json({
      id: row.id,
      bookingId: row.booking_id,
      status: row.status,
      amount: Number(row.amount),
      currency: row.currency,
      expiresAt: row.expires_at.toISOString(),
    });
  } catch (error) {
    return next(error);
  }
});

// Error handler
app.use((error, _req, res, _next) => {
  if (error.type === 'entity.too.large') {
    return res.status(413).json({
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Request body is too large.',
      },
      requestId: res.locals.requestId,
    });
  }

  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({
      error: {
        code: 'INVALID_REQUEST',
        message: 'Request body is invalid JSON.',
      },
      requestId: res.locals.requestId,
    });
  }

  const status = error instanceof ManagementError ? error.status : 500;
  const code = error instanceof ManagementError ? error.code : 'INTERNAL_ERROR';
  const message = error instanceof ManagementError
    ? error.message
    : 'An unexpected error occurred.';

  return res.status(status).json({
    error: { code, message },
    requestId: res.locals.requestId,
  });
});

export default app;
