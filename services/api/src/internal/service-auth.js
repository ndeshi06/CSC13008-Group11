import { createHmac, timingSafeEqual } from 'node:crypto';
import { importSPKI, jwtVerify } from 'jose';
import { ManagementError } from '../management/errors.js';

function safeEqual(left, right) {
  const a = Buffer.from(left ?? '');
  const b = Buffer.from(right ?? '');
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

export async function verifyServiceRequest(req, {
  audience,
  scope,
  issuer = 'core-api',
  apiKey = process.env.PAYMENT_SERVICE_API_KEY,
  publicKey = process.env.PAYMENT_SERVICE_PUBLIC_KEY,
}) {
  if (!apiKey || Buffer.byteLength(apiKey) < 32 || !safeEqual(req.get('x-api-key'), apiKey)) {
    throw new ManagementError(401, 'INVALID_SERVICE_CREDENTIALS', 'Service credentials are invalid.');
  }
  if (!publicKey) throw new ManagementError(503, 'SERVICE_UNAVAILABLE', 'Service verification is not configured.');
  const authorization = req.get('authorization') ?? '';
  const token = authorization.match(/^Bearer ([^\s]+)$/i)?.[1];
  if (!token) throw new ManagementError(401, 'INVALID_SERVICE_CREDENTIALS', 'Service credentials are invalid.');
  try {
    const key = await importSPKI(publicKey, 'EdDSA');
    const { payload } = await jwtVerify(token, key, {
      algorithms: ['EdDSA'],
      issuer,
      audience,
    });
    const scopes = Array.isArray(payload.scope) ? payload.scope : String(payload.scope ?? '').split(' ');
    if (!scopes.includes(scope)) throw new Error('Missing service scope.');
  } catch {
    throw new ManagementError(401, 'INVALID_SERVICE_CREDENTIALS', 'Service credentials are invalid.');
  }
}

export function verifyWebhookSignature(req, {
  secret = process.env.PAYMENT_WEBHOOK_SECRET,
  now = Date.now(),
} = {}) {
  const timestamp = req.get('x-timestamp');
  const signature = req.get('x-signature') ?? '';
  const eventId = req.get('x-event-id');
  const seconds = Number(timestamp);
  if (!secret || Buffer.byteLength(secret) < 32 || !/^[0-9]{10}$/.test(timestamp ?? '') ||
      Math.abs(Math.floor(now / 1000) - seconds) > 300 || !/^[a-f0-9]{64}$/i.test(signature)) {
    return false;
  }
  const rawBody = Buffer.isBuffer(req.rawBody) ? req.rawBody : Buffer.isBuffer(req.body) ? req.body : null;
  if (!rawBody || !eventId) return false;
  let body;
  try {
    body = JSON.parse(rawBody.toString('utf8'));
  } catch {
    return false;
  }
  if (body.eventId !== eventId) return false;
  const expected = createHmac('sha256', secret).update(`${timestamp}.`).update(rawBody).digest();
  const supplied = Buffer.from(signature, 'hex');
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}
