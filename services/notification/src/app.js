
import { createHash, randomUUID } from 'node:crypto';
import express from 'express';
import helmet from 'helmet';
import { z } from 'zod';
import { createMailpitUiFromEnv } from './mailpit-proxy.js';
import { authenticateCore } from './security.js';

const ticketSchema = z.object({
  qrPayload: z.string().min(1).max(256),
  seat: z.string().min(1).max(12),
}).strict();

const requestSchema = z.object({
  eventId: z.string().uuid(),
  template: z.enum([
    'booking-confirmed',
    'booking-cancelled',
    'verify-email',
    'reset-password',
  ]),
  recipientEmail: z.string().email().max(254),
  data: z.record(z.string(), z.unknown()),
}).strict().superRefine((value, context) => {
  if (value.template === 'booking-confirmed') {
    const parsed = z.object({
      bookingCode: z.string().min(1).max(32),
      tickets: z.array(ticketSchema).min(1).max(8),
    }).strict().safeParse(value.data);

    if (!parsed.success) {
      context.addIssue({
        code: 'custom',
        message: 'Invalid booking notification data.',
      });
    }
  } else if (value.template === 'booking-cancelled') {
    const parsed = z.object({
      bookingCode: z.string().min(1).max(32),
    }).strict().safeParse(value.data);

    if (!parsed.success) {
      context.addIssue({
        code: 'custom',
        message: 'Invalid cancellation notification data.',
      });
    }
  } else {
    const parsed = z.object({
      actionUrl: z.string().url().max(2048),
      expiresAt: z.string().datetime({ offset: true }),
    }).strict().safeParse(value.data);

    if (!parsed.success) {
      context.addIssue({
        code: 'custom',
        message: 'Invalid account notification data.',
      });
    }
  }
});

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class NotificationError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const app = express();
export const mailpitUi = createMailpitUiFromEnv();

app.disable('x-powered-by');

app.use((req, res, next) => {
  res.locals.requestId = randomUUID();
  res.set('X-Request-Id', res.locals.requestId);
  next();
});

if (mailpitUi) app.use(mailpitUi.middleware);

app.use(helmet());
app.use(express.json({ limit: '32kb' }));

app.get('/', (_req, res) => res.json({
  message: 'Notification Service is running',
  service: 'notification-service',
}));

app.get('/health', (_req, res) => res.json({
  status: 'ok',
  service: 'notification-service',
  timestamp: new Date().toISOString(),
  uptime: Math.floor(process.uptime()),
}));

app.post('/internal/v1/notifications', async (req, res, next) => {
  if (!await authenticateCore(req, 'notifications:write')) {
    return next(new NotificationError(
      401,
      'INVALID_SERVICE_CREDENTIALS',
      'Service credentials are invalid.',
    ));
  }

  const parsed = requestSchema.safeParse(req.body);

  if (!parsed.success) {
    return next(new NotificationError(
      400,
      'INVALID_REQUEST',
      'Notification request is invalid.',
    ));
  }

  const key = req.get('idempotency-key');

  if (!uuidPattern.test(key ?? '')) {
    return next(new NotificationError(
      400,
      'INVALID_REQUEST',
      'Idempotency-Key must be a UUID.',
    ));
  }

  if (key !== parsed.data.eventId) {
    return next(new NotificationError(
      409,
      'IDEMPOTENCY_CONFLICT',
      'Idempotency-Key must match eventId.',
    ));
  }

  const payloadHash = createHash('sha256')
    .update(JSON.stringify(parsed.data))
    .digest();

  try {
    const result = await req.app.locals.db.transaction(async (trx) => {
      await trx.raw(
        'select pg_advisory_xact_lock(hashtextextended(?, 0))',
        [parsed.data.eventId],
      );

      const existing = await trx('notification_messages')
        .where({ event_id: parsed.data.eventId })
        .forUpdate()
        .first();

      if (existing) {
        if (!existing.payload_hash.equals(payloadHash)) {
          throw new NotificationError(
            409,
            'IDEMPOTENCY_CONFLICT',
            'Event ID was used with different notification data.',
          );
        }

        return existing;
      }

      const [created] = await trx('notification_messages')
        .insert({
          event_id: parsed.data.eventId,
          payload_hash: payloadHash,
          template: parsed.data.template,
          recipient_email: parsed.data.recipientEmail.toLowerCase(),
          data: parsed.data.data,
        })
        .returning('*');

      return created;
    });

    return res.status(202).json({
      id: result.id,
      status: result.status,
    });
  } catch (error) {
    return next(error);
  }
});

app.get('/internal/v1/notifications/:id', async (req, res, next) => {
  if (!await authenticateCore(req, 'notifications:read')) {
    return next(new NotificationError(
      401,
      'INVALID_SERVICE_CREDENTIALS',
      'Service credentials are invalid.',
    ));
  }

  if (!z.string().uuid().safeParse(req.params.id).success) {
    return next(new NotificationError(
      400,
      'INVALID_REQUEST',
      'Notification ID must be a UUID.',
    ));
  }

  try {
    const row = await req.app.locals.db('notification_messages')
      .where({ id: req.params.id })
      .first('id', 'status', 'sent_at');

    if (!row) {
      return next(new NotificationError(
        404,
        'NOTIFICATION_NOT_FOUND',
        'Notification not found.',
      ));
    }

    return res.json({
      id: row.id,
      status: row.status,
      sentAt: row.sent_at?.toISOString() ?? null,
    });
  } catch (error) {
    return next(error);
  }
});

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

  const status = error instanceof NotificationError ? error.status : 500;
  const code = error instanceof NotificationError ? error.code : 'INTERNAL_ERROR';
  const message = error instanceof NotificationError
    ? error.message
    : 'An unexpected error occurred.';

  return res.status(status).json({
    error: { code, message },
    requestId: res.locals.requestId,
  });
});

export default app;
