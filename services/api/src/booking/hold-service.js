import { randomBytes } from 'node:crypto';
import { parseHoldBody } from '../hold-validation.js';
import { isUuid } from '../query-validation.js';
import { BookingError } from './booking-error.js';
import { getSeatInventory, lockInventory, readHold, releaseExpired, saveHold } from './booking-repository.js';
import { guestCredentials } from './guest-token.js';
import { claimHoldKey } from './idempotency.js';
import { selectSeats } from './seat-rules.js';

const holdDurationMs = 5 * 60_000;

export async function createHold(db, { showtimeId, seatIds, idempotencyKey, userId, customerName, customerEmail }) {
  const { options, details } = parseHoldBody({ showtimeId, seatIds });
  if (details.length) throw new BookingError('INVALID_SEAT_SELECTION', 'Invalid hold request.', details);
  if (!isUuid(idempotencyKey)) throw new BookingError('BAD_REQUEST', 'Invalid idempotency key.');

  return db.transaction(async (trx) => {
    const { showtimeId, seatIds } = options;
    const { bookingId, replay } = await claimHoldKey(trx, idempotencyKey, showtimeId, seatIds, userId ?? null);
    const guest = userId ? null : guestCredentials(bookingId);
    if (!replay) {
      const at = await lockInventory(trx, showtimeId);
      await releaseExpired(trx, showtimeId, at);
      const inventory = await getSeatInventory(trx, showtimeId, at);
      const seats = selectSeats(inventory, seatIds);
      await saveHold(trx, {
        id: bookingId,
        booking_code: 'CNM' + randomBytes(8).toString('hex').toUpperCase(),
        showtime_id: showtimeId,
        status: 'held',
        created_at: at,
        expires_at: new Date(at.getTime() + holdDurationMs),
        guest_token_hash: guest?.hash ?? null,
        total_amount: seats.reduce((sum, seat) => sum + seat.price, 0),
        user_id: userId ?? null,
        customer_name: customerName ?? null,
        customer_email: customerEmail ?? null,
      }, seats);
    }

    return {
      booking: await readHold(trx, bookingId, guest?.hash ?? null),
      ...(guest ? { guestToken: guest.token } : {}),
    };
  });
}
