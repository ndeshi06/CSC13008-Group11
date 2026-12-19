import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { ManagementError } from '../management/errors.js';
import { createTicketQrPayload } from '../management/ticket-security.js';
import { verifyWebhookSignature } from './service-auth.js';

export const paymentWebhookSchema = z.object({
  eventId: z.string().min(1).max(200), paymentSessionId: z.string().uuid(), bookingId: z.string().uuid(),
  status: z.enum(['succeeded', 'failed', 'expired']), amount: z.number().int().nonnegative(),
  currency: z.literal('VND'), occurredAt: z.string().datetime({ offset: true }),
}).strict();

export function registerPaymentWebhook(api, { secret = process.env.PAYMENT_WEBHOOK_SECRET, ticketQrSecret = process.env.TICKET_QR_SECRET } = {}) {
  api.post('/internal/v1/payments/webhook', async (req, res) => {
    if (!verifyWebhookSignature(req, { secret })) {
      throw new ManagementError(401, 'INVALID_WEBHOOK_SIGNATURE', 'Webhook signature or timestamp is invalid.');
    }
    const parsed = paymentWebhookSchema.safeParse(req.body);
    if (!parsed.success) throw new ManagementError(400, 'BAD_REQUEST', 'Invalid payment event.');
    const event = parsed.data;
    const payloadHash = createHash('sha256').update(req.rawBody).digest();
    const db = req.app.locals.db;
    await db.transaction(async (trx) => {
      await trx.raw('select pg_advisory_xact_lock(hashtextextended(?, 0))', [event.eventId]);
      const duplicate = await trx('payment_webhook_events').where({ event_id: event.eventId }).forUpdate().first();
      if (duplicate) {
        if (!duplicate.payload_hash.equals(payloadHash)) throw new ManagementError(409, 'EVENT_ID_CONFLICT', 'Event ID was reused with different contents.');
        return;
      }
      const reference = await trx('core_payment_sessions as ps')
        .join('bookings as b', 'b.id', 'ps.booking_id')
        .where('ps.id', event.paymentSessionId)
        .first('ps.booking_id', 'b.showtime_id');
      if (!reference) throw new ManagementError(409, 'PAYMENT_MISMATCH', 'Payment event does not match the booking or amount.');

      // Match showtime cancellation's lock order: showtime, booking, payment session.
      const showtime = await trx('showtimes').where({ id: reference.showtime_id })
        .forUpdate().first('id', 'status');
      const booking = await trx('bookings').where({ id: reference.booking_id }).forUpdate().first();
      const session = await trx('core_payment_sessions').where({ id: event.paymentSessionId }).forUpdate().first();
      if (!session || session.booking_id !== event.bookingId || Number(session.amount) !== event.amount || session.currency !== event.currency) {
        throw new ManagementError(409, 'PAYMENT_MISMATCH', 'Payment event does not match the booking or amount.');
      }
      if (session.status === 'succeeded' || session.status === 'failed' || session.status === 'expired') {
        if (session.status !== event.status && !(session.status === 'expired' && event.status === 'succeeded')) {
          throw new ManagementError(409, 'PAYMENT_STATE_CONFLICT', 'Payment event conflicts with its terminal state.');
        }
      } else {
        const now = new Date();
        const late = showtime?.status === 'cancelled' || booking.status !== 'pending_payment' || !booking.expires_at || booking.expires_at <= now;
        if (event.status === 'succeeded' && late) {
          await trx('core_payment_sessions').where({ id: session.id }).update({ status: 'expired', updated_at: now });
          if (['held', 'pending_payment'].includes(booking.status)) {
            await trx('bookings').where({ id: booking.id }).update({ status: 'expired' });
            await trx('showtime_seats').where({ booking_id: booking.id }).update({ booking_id: null });
          }
        } else if (event.status === 'succeeded') {
          await trx('core_payment_sessions').where({ id: session.id }).update({ status: 'succeeded', updated_at: now });
          await trx('bookings').where({ id: booking.id }).update({ status: 'confirmed' });
          const seats = await trx('booking_seats').where({ booking_id: booking.id }).pluck('seat_id');
          const existing = await trx('tickets').where({ booking_id: booking.id }).pluck('seat_id');
          const existingSet = new Set(existing);
          const newTickets = seats.filter((seatId) => !existingSet.has(seatId)).map((seatId) => {
            const ticketId = randomUUID();
            return { id: ticketId, booking_id: booking.id, seat_id: seatId,
              qr_payload_hash: createHash('sha256').update(createTicketQrPayload(ticketId, ticketQrSecret)).digest() };
          });
          if (newTickets.length) await trx('tickets').insert(newTickets);
          await trx('notification_outbox').insert({ event_id: randomUUID(), booking_id: booking.id, event_type: 'booking-confirmed' })
            .onConflict(['booking_id', 'event_type']).ignore();
        } else {
          await trx('core_payment_sessions').where({ id: session.id }).update({ status: event.status, updated_at: now });
          if (showtime?.status !== 'cancelled' && booking.status === 'pending_payment' && booking.expires_at > now) {
            await trx('bookings').where({ id: booking.id }).update({ status: 'held' });
          } else if (['held', 'pending_payment'].includes(booking.status)) {
            await trx('bookings').where({ id: booking.id }).update({ status: 'expired' });
            await trx('showtime_seats').where({ booking_id: booking.id }).update({ booking_id: null });
          }
        }
      }
      await trx('payment_webhook_events').insert({ event_id: event.eventId, payment_session_id: session.id, payload_hash: payloadHash });
    });
    return res.status(204).end();
  });
}
