import { importPKCS8, SignJWT } from 'jose';
import { randomUUID } from 'node:crypto';

function keyText(value) {
  return value?.replaceAll('\\n', '\n');
}

export async function serviceHeaders({ audience, scope, apiKey, privateKey, now = Date.now() }) {
  if (!apiKey || Buffer.byteLength(apiKey) < 32 || !privateKey) {
    throw new Error('Service credentials are not configured.');
  }
  const key = await importPKCS8(keyText(privateKey), 'EdDSA');
  const issuedAt = Math.floor(now / 1000);
  const token = await new SignJWT({ scope })
    .setProtectedHeader({ alg: 'EdDSA', typ: 'JWT' })
    .setIssuer('core-api').setAudience(audience).setSubject('core-api')
    .setIssuedAt(issuedAt).setExpirationTime(issuedAt + 60).sign(key);
  return { Authorization: `Bearer ${token}`, 'X-API-Key': apiKey };
}

export async function callInternalService({
  baseUrl, path, method = 'POST', body, idempotencyKey = randomUUID(),
  audience, scope, apiKey, privateKey, timeoutMs = 5_000, fetchImpl = fetch,
}) {
  if (!baseUrl) throw new Error('Internal service URL is not configured.');
  const headers = await serviceHeaders({ audience, scope, apiKey, privateKey });
  headers['Content-Type'] = 'application/json';
  headers['Idempotency-Key'] = idempotencyKey;
  let lastError;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetchImpl(new URL(path, baseUrl), {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.ok) return response.status === 204 ? null : await response.json();
      if (response.status < 500 || attempt === 2) {
        const error = new Error(`Internal service returned ${response.status}.`);
        error.status = response.status;
        error.payload = await response.json().catch(() => null);
        throw error;
      }
      lastError = new Error(`Internal service returned ${response.status}.`);
    } catch (error) {
      if (error.status && error.status < 500) throw error;
      lastError = error;
      if (attempt === 2) break;
    }
    await new Promise((resolve) => setTimeout(resolve, 100 * (2 ** attempt)));
  }
  throw lastError ?? new Error('Internal service request failed.');
}

export function paymentServiceConfig(env = process.env) {
  return {
    baseUrl: env.PAYMENT_SERVICE_URL,
    audience: 'payment',
    scope: 'payments:write',
    apiKey: env.PAYMENT_SERVICE_API_KEY,
    privateKey: env.CORE_SERVICE_PRIVATE_KEY,
  };
}

export function notificationServiceConfig(env = process.env) {
  return {
    baseUrl: env.NOTIFICATION_SERVICE_URL,
    audience: 'notification',
    scope: 'notifications:write',
    apiKey: env.NOTIFICATION_SERVICE_API_KEY ?? env.SERVICE_API_KEY,
    privateKey: env.CORE_SERVICE_PRIVATE_KEY,
  };
}
