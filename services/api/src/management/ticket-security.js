import { createHmac, timingSafeEqual } from 'node:crypto';
import { hashOpaqueToken } from '../auth/security.js';
import { isUuid } from '../query-validation.js';

export function ticketQrKey(secret = process.env.TICKET_QR_SECRET) {
  if (typeof secret !== 'string' || Buffer.byteLength(secret) < 32) {
    throw new Error('TICKET_QR_SECRET must contain at least 32 bytes.');
  }
  return secret;
}

function signatureFor(ticketId, secret) {
  return createHmac('sha256', ticketQrKey(secret)).update(`cinema-ticket:${ticketId.toLowerCase()}`).digest('base64url');
}

export function createTicketQrPayload(ticketId, secret) {
  if (!isUuid(ticketId)) throw new Error('Ticket ID must be a UUID.');
  const id = ticketId.toLowerCase();
  return `${id}.${signatureFor(id, secret)}`;
}

export function verifyTicketQrPayload(payload, secret) {
  if (typeof payload !== 'string' || payload.length > 256) return null;
  const [ticketId, suppliedSignature, extra] = payload.split('.');
  if (extra !== undefined || !isUuid(ticketId) || !/^[A-Za-z0-9_-]{43}$/.test(suppliedSignature ?? '')) return null;
  const expected = Buffer.from(signatureFor(ticketId, secret));
  const supplied = Buffer.from(suppliedSignature);
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return null;
  return { ticketId: ticketId.toLowerCase(), hash: hashOpaqueToken(payload) };
}
