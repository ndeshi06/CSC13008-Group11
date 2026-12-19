import { createHash, randomUUID } from 'node:crypto';
import { BookingError } from './booking-error.js';

function digest(value) {
  return createHash('sha256').update(value).digest();
}

export async function claimHoldKey(trx, idempotencyKey, showtimeId, seatIds, userId = null) {
  const keyHash = digest(idempotencyKey.toLowerCase());
  const requestHash = digest(JSON.stringify({ showtimeId, seatIds: seatIds.toSorted(), userId }));
  const bookingId = randomUUID();
  const records = () => trx('hold_idempotency_keys').where({ key_hash: keyHash });

  // The unique index makes a concurrent retry wait for the first commit or rollback.
  const inserted = await trx('hold_idempotency_keys').insert({
    key_hash: keyHash, request_hash: requestHash, booking_id: bookingId,
  }).onConflict('key_hash').merge(['request_hash', 'booking_id', 'created_at', 'expires_at'])
    .where('hold_idempotency_keys.expires_at', '<=', trx.raw('statement_timestamp()'))
    .returning('booking_id');
  if (inserted.length) return { bookingId, replay: false };

  const existing = await records().first();
  if (!existing.request_hash.equals(requestHash)) {
    throw new BookingError('IDEMPOTENCY_CONFLICT', 'Key already used for another hold request.');
  }
  return { bookingId: existing.booking_id, replay: true };
}
