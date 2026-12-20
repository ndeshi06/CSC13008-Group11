  import { randomUUID } from 'node:crypto';
import { callInternalService, notificationServiceConfig } from './service-client.js';
import { createTicketQrPayload } from '../management/ticket-security.js';

function retryTime(attemptCount, now = Date.now()) {
  return new Date(now + Math.min(6 * 60 * 60_000, 30_000 * (2 ** Math.max(0, attemptCount - 1))));
}

export function createAuthActionDelivery({ fetchImpl = fetch, env = process.env } = {}) {
  return async function deliverAuthAction(action) {
    const origin = new URL(env.PUBLIC_APP_URL ?? 'http://localhost:5173').origin;
    const route = action.template === 'verify-email' ? '/auth/verify-email' : '/auth/reset-password';
    const actionUrl = new URL(route, origin);
    actionUrl.searchParams.set('token', action.token);
    const config = notificationServiceConfig(env);
    const eventId = randomUUID();
    return callInternalService({ ...config, fetchImpl, path: '/internal/v1/notifications', method: 'POST',
      idempotencyKey: eventId, body: {
        eventId, template: action.template, recipientEmail: action.user.email,
        data: { actionUrl: actionUrl.toString(), expiresAt: action.expiresAt.toISOString() },
      } });
  };
}

export function createNotificationOutboxWorker({
  db, fetchImpl = fetch, env = process.env, ticketQrSecret = env.TICKET_QR_SECRET,
}) {
  let running = false;

  return async function processOne() {
    if (running || !db) return false;
    running = true;

    try {
      const row = await db.transaction(async (trx) => {
        const item = await trx('notification_outbox')
          .whereIn('status', ['queued', 'failed'])
          .where('available_at', '<=', new Date())
          .orderBy('created_at')
          .forUpdate()
          .skipLocked()
          .first();

        if (!item) return null;

        const attemptCount = item.attempt_count + 1;

        await trx('notification_outbox')
          .where({ event_id: item.event_id })
          .update({
            status: 'failed',
            attempt_count: attemptCount,
            last_attempt_at: new Date(),
            available_at: retryTime(attemptCount),
          });

        return { ...item, attempt_count: attemptCount };
      });

      if (!row) return false;

      try {
        const booking = await db('bookings')
          .where({ id: row.booking_id })
          .first('booking_code', 'customer_email');

        const config = notificationServiceConfig(env);

        let data;

        if (row.event_type === 'booking-confirmed') {
          const tickets = await db('tickets')
            .where({ booking_id: row.booking_id })
            .orderBy('seat_id')
            .select('id', 'seat_id');

          const seats = tickets.length
            ? await db('seats')
                .whereIn('id', tickets.map((ticket) => ticket.seat_id))
                .select('id', 'row_label', 'seat_number')
            : [];

          const seatMap = new Map(
            seats.map((seat) => [seat.id, seat]),
          );

          data = {
            bookingCode: booking.booking_code,
            tickets: tickets.map((ticket) => ({
              qrPayload: createTicketQrPayload(ticket.id, ticketQrSecret),
              seat: `${seatMap.get(ticket.seat_id)?.row_label ?? ''}${seatMap.get(ticket.seat_id)?.seat_number ?? ''}`,
            })),
          };
        } else if (row.event_type === 'booking-cancelled') {
          data = {
            bookingCode: booking.booking_code,
          };
        } else {
          throw new Error(`Unsupported notification event: ${row.event_type}`);
        }

        await callInternalService({
          ...config,
          fetchImpl,
          path: '/internal/v1/notifications',
          idempotencyKey: row.event_id,
          body: {
            eventId: row.event_id,
            template: row.event_type,
            recipientEmail: booking.customer_email,
            data,
          },
        });

        await db('notification_outbox')
          .where({ event_id: row.event_id })
          .update({
            status: 'sent',
            sent_at: new Date(),
          });
      } catch {
        // Keep the event in the durable outbox for retry.
      }

      return true;
    } finally {
      running = false;
    }
  };
}
