import { generateKeyPairSync } from 'node:crypto';
import { importPKCS8, SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import { verifyServiceRequest } from '../src/internal/service-auth.js';

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' });
const publicPem = publicKey.export({ type: 'spki', format: 'pem' });
const apiKey = 'payment-key-for-test-at-least-32-bytes';

async function serviceToken({ audience = 'payment', scope = 'payments:write', expires = 60 } = {}) {
  const key = await importPKCS8(privatePem, 'EdDSA');
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ scope }).setProtectedHeader({ alg: 'EdDSA' }).setIssuer('core-api')
    .setAudience(audience).setSubject('core-api').setIssuedAt(now).setExpirationTime(now + expires).sign(key);
}

function request(token, suppliedKey = apiKey) {
  return { get: (name) => ({ authorization: `Bearer ${token}`, 'x-api-key': suppliedKey }[name.toLowerCase()]) };
}

describe('service-to-service authorization', () => {
  it('accepts a short-lived Ed25519 token with the required audience, scope and API key', async () => {
    expect(await verifyServiceRequest(request(await serviceToken()), {
      audience: 'payment', scope: 'payments:write', apiKey, publicKey: publicPem,
    })).toBeUndefined();
  });

  it('rejects a missing required service scope', async () => {
    await expect(verifyServiceRequest(request(await serviceToken({ scope: 'payments:read' })), {
      audience: 'payment', scope: 'payments:write', apiKey, publicKey: publicPem,
    })).rejects.toMatchObject({ status: 401, code: 'INVALID_SERVICE_CREDENTIALS' });
  });

  it('rejects a token minted for a different service audience', async () => {
    await expect(verifyServiceRequest(request(await serviceToken({ audience: 'notification' })), {
      audience: 'payment', scope: 'payments:write', apiKey, publicKey: publicPem,
    })).rejects.toMatchObject({ status: 401, code: 'INVALID_SERVICE_CREDENTIALS' });
  });

  it('rejects an expired token and a mismatched service API key', async () => {
    await expect(verifyServiceRequest(request(await serviceToken({ expires: -1 })), {
      audience: 'payment', scope: 'payments:write', apiKey, publicKey: publicPem,
    })).rejects.toMatchObject({ status: 401 });
    await expect(verifyServiceRequest(request(await serviceToken(), 'incorrect-key'), {
      audience: 'payment', scope: 'payments:write', apiKey, publicKey: publicPem,
    })).rejects.toMatchObject({ status: 401 });
  });
});
