import { createHash, randomBytes } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
export const ACCESS_TOKEN_ISSUER = 'cinema-core-api';
export const ACCESS_TOKEN_AUDIENCE = 'cinema-api';
const ACCESS_TOKEN_ALGORITHM = 'HS256';

export function accessTokenKey(secret = process.env.JWT_SECRET) {
  if (typeof secret !== 'string' || Buffer.byteLength(secret) < 32) {
    throw new Error('JWT_SECRET must contain at least 32 bytes.');
  }
  return new TextEncoder().encode(secret);
}

export async function issueAccessToken(user, { secret, now = Date.now() } = {}) {
  const issuedAt = Math.floor(now / 1000);
  return new SignJWT({
    role: user.role,
    cinemaId: user.cinemaId ?? user.cinema_id ?? null,
  })
    .setProtectedHeader({ alg: ACCESS_TOKEN_ALGORITHM, typ: 'JWT' })
    .setIssuer(ACCESS_TOKEN_ISSUER)
    .setAudience(ACCESS_TOKEN_AUDIENCE)
    .setSubject(user.id)
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + ACCESS_TOKEN_TTL_SECONDS)
    .sign(accessTokenKey(secret));
}

export async function verifyAccessToken(token, { secret, now = Date.now() } = {}) {
  const { payload } = await jwtVerify(token, accessTokenKey(secret), {
    algorithms: [ACCESS_TOKEN_ALGORITHM],
    issuer: ACCESS_TOKEN_ISSUER,
    audience: ACCESS_TOKEN_AUDIENCE,
    currentDate: new Date(now),
  });
  if (typeof payload.sub !== 'string' || !payload.sub) {
    throw new Error('Access token subject is invalid.');
  }
  return payload;
}

export function createOpaqueToken(bytes = 32) {
  return randomBytes(bytes).toString('base64url');
}

export function hashOpaqueToken(token) {
  return createHash('sha256').update(token).digest();
}

export function refreshCookieOptions() {
  return {
    httpOnly: true,
    secure: true,
    sameSite: 'strict',
    path: '/api/v1/auth',
  };
}

export function configuredOrigins(env = process.env) {
  const configured = (env.CORS_ORIGINS ?? '').split(',').map((value) => value.trim()).filter(Boolean);
  const developmentOrigins = [
    'http://localhost:5173', 'http://127.0.0.1:5173',
    'http://localhost:4173', 'http://127.0.0.1:4173',
  ];
  const allowedOrigins = new Set(configured.length || env.NODE_ENV === 'production'
    ? configured
    : developmentOrigins);

  const publicAppUrl = URL.parse(env.PUBLIC_APP_URL ?? '');
  if (publicAppUrl && ['http:', 'https:'].includes(publicAppUrl.protocol)) {
    allowedOrigins.add(publicAppUrl.origin);
  }
  return allowedOrigins;
}

export function isAllowedOrigin(origin, allowedOrigins = configuredOrigins()) {
  if (typeof origin !== 'string' || !origin) return false;
  try {
    const parsed = new URL(origin);
    return parsed.origin === origin && allowedOrigins.has(origin);
  } catch {
    return false;
  }
}
