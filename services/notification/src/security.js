import { timingSafeEqual } from 'node:crypto';
import { importSPKI, jwtVerify } from 'jose';

function equal(left, right) {
  const a = Buffer.from(left ?? ''); const b = Buffer.from(right ?? '');
  return a.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}

export async function authenticateCore(req, scope) {
  const key = process.env.NOTIFICATION_SERVICE_API_KEY ?? process.env.SERVICE_API_KEY;
  const pem = process.env.CORE_SERVICE_PUBLIC_KEY?.replaceAll('\\n', '\n');
  if (!key || Buffer.byteLength(key) < 32 || !equal(req.get('x-api-key'), key) || !pem) return false;
  const token = req.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];
  if (!token) return false;
  try {
    const publicKey = await importSPKI(pem, 'EdDSA');
    const { payload } = await jwtVerify(token, publicKey, { issuer: 'core-api', audience: 'notification', algorithms: ['EdDSA'] });
    const scopes = Array.isArray(payload.scope) ? payload.scope : String(payload.scope ?? '').split(' ');
    return scopes.includes(scope);
  } catch { return false; }
}
