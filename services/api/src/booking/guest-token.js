import { createHash, createHmac } from 'node:crypto';
import { BookingError } from '../booking-service.js';

export function guestCredentials(bookingId) {
  const secret = process.env.GUEST_TOKEN_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) {
    throw new BookingError('SERVICE_UNAVAILABLE', 'Guest booking is not configured.');
  }
  const token = createHmac('sha256', secret).update(bookingId).digest('base64url');
  return { token, hash: createHash('sha256').update(token).digest() };
}
