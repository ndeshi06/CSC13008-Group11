import { describe, expect, it } from 'vitest';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  configuredOrigins,
  createOpaqueToken,
  hashOpaqueToken,
  issueAccessToken,
  isAllowedOrigin,
  refreshCookieOptions,
  verifyAccessToken,
} from '../src/auth/security.js';
import {
  assertResourceOwner,
  AuthorizationError,
  authorize,
  scopeToCinema,
} from '../src/auth/authorization.js';

const secret = 'test-secret-with-at-least-thirty-two-bytes';
const actor = { id: 'user-1', role: 'manager', cinemaId: 'cinema-a' };

describe('access token security', () => {
  const now = Date.parse('2026-12-18T10:00:00Z');
  const admin = { id: 'user-1', role: 'admin', cinemaId: null };

  it('issues an access token with the fixed 15 minute lifetime', async () => {
    const token = await issueAccessToken(admin, { secret, now });
    const payload = await verifyAccessToken(token, { secret, now });
    expect(ACCESS_TOKEN_TTL_SECONDS).toBe(900);
    expect(payload.exp - payload.iat).toBe(900);
  });

  it('requires a signing key of at least 32 bytes', async () => {
    await expect(issueAccessToken(admin, { secret: 'short', now })).rejects.toThrow(/32 bytes/);
  });

  it('rejects an expired access token', async () => {
    const token = await issueAccessToken(admin, { secret, now });
    await expect(verifyAccessToken(token, { secret, now: now + 901_000 })).rejects.toThrow();
  });

  it('rejects a token signed with a different key', async () => {
    const token = await issueAccessToken(admin, { secret, now });
    await expect(verifyAccessToken(token, { secret: `${secret}-other`, now })).rejects.toThrow();
  });

  it('rejects a token whose audience does not match the API', async () => {
    const { SignJWT } = await import('jose');
    const key = new TextEncoder().encode(secret);
    const token = await new SignJWT({ role: 'admin' })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer('cinema-core-api')
      .setAudience('other-api')
      .setSubject(admin.id)
      .setIssuedAt(Math.floor(now / 1000))
      .setExpirationTime(Math.floor(now / 1000) + 900)
      .sign(key);
    await expect(verifyAccessToken(token, { secret, now })).rejects.toThrow();
  });
});

describe('refresh token utilities', () => {
  it('allows the local Vite dev and preview origins when no allowlist is configured', () => {
    const allowed = configuredOrigins({ NODE_ENV: 'development' });
    expect(allowed).toEqual(new Set([
      'http://localhost:5173', 'http://127.0.0.1:5173',
      'http://localhost:4173', 'http://127.0.0.1:4173',
    ]));
  });

  it('generates 256-bit opaque tokens', () => {
    expect(Buffer.from(createOpaqueToken(), 'base64url')).toHaveLength(32);
  });

  it('allows the public app origin alongside explicit origins in production', () => {
    expect(configuredOrigins({
      NODE_ENV: 'production',
      PUBLIC_APP_URL: 'https://cinema.example.test/',
      CORS_ORIGINS: ' https://preview.example.test, https://admin.example.test ',
    })).toEqual(new Set([
      'https://cinema.example.test',
      'https://preview.example.test',
      'https://admin.example.test',
    ]));
  });

  it('requires an explicit HTTP(S) origin in production', () => {
    expect(configuredOrigins({ NODE_ENV: 'production', PUBLIC_APP_URL: 'file:///tmp/app' })).toEqual(new Set());
  });

  it('hashes tokens to a fixed SHA-256 digest', () => {
    expect(hashOpaqueToken('refresh-token')).toHaveLength(32);
    expect(hashOpaqueToken('refresh-token')).toEqual(hashOpaqueToken('refresh-token'));
  });

  it('sets all required refresh cookie flags in every environment', () => {
    expect(refreshCookieOptions()).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: 'strict',
      path: '/api/v1/auth',
    });
  });

  it('does not allow insecure cookie settings in development', () => {
    expect(refreshCookieOptions()).toHaveProperty('httpOnly', true);
    expect(refreshCookieOptions()).toHaveProperty('secure', true);
    expect(refreshCookieOptions()).toHaveProperty('sameSite', 'strict');
  });

  it('allows only exact configured origins', () => {
    const allowed = new Set(['https://app.example.vn']);
    expect(isAllowedOrigin('https://app.example.vn', allowed)).toBe(true);
    expect(isAllowedOrigin('https://app.example.vn.evil.test', allowed)).toBe(false);
    expect(isAllowedOrigin('https://app.example.vn/path', allowed)).toBe(false);
  });
});

describe('role, ownership, and cinema scope helpers', () => {
  it('allows a role explicitly listed by the endpoint', () => {
    let error;
    authorize('manager')({ user: actor }, {}, (nextError) => { error = nextError; });
    expect(error).toBeUndefined();
  });

  it('returns 401 when authorization runs without an authenticated user', () => {
    let error;
    authorize('admin')({}, {}, (nextError) => { error = nextError; });
    expect(error).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
  });

  it('returns 403 when a role is not allowed', () => {
    let error;
    authorize('admin')({ user: actor }, {}, (nextError) => { error = nextError; });
    expect(error).toMatchObject({ status: 403, code: 'FORBIDDEN' });
  });

  it('scopes manager queries to their assigned cinema', () => {
    const clauses = [];
    const query = { where: (...args) => { clauses.push(args); return query; } };
    expect(scopeToCinema(query, actor, { column: 'showtimes.cinema_id' })).toBe(query);
    expect(clauses).toEqual([['showtimes.cinema_id', 'cinema-a']]);
  });

  it('hides a requested cinema outside the manager assignment with 404', () => {
    const query = { where: () => query };
    expect(() => scopeToCinema(query, actor, { requestedCinemaId: 'cinema-b' }))
      .toThrowError(expect.objectContaining({ status: 404, code: 'NOT_FOUND' }));
  });

  it('leaves admin queries global unless a filter is supplied', () => {
    const query = { where: () => query };
    expect(scopeToCinema(query, { id: 'root', role: 'admin' })).toBe(query);
  });

  it('returns 404 for an unowned resource', () => {
    expect(() => assertResourceOwner({ user_id: 'another-user' }, actor))
      .toThrowError(expect.objectContaining({ status: 404, code: 'NOT_FOUND' }));
  });

  it('returns 404 for a missing resource', () => {
    expect(() => assertResourceOwner(undefined, actor))
      .toThrowError(expect.objectContaining({ status: 404, code: 'NOT_FOUND' }));
  });

  it('does not trust a cinema assignment missing from the authenticated user', () => {
    const query = { where: () => query };
    expect(() => scopeToCinema(query, { role: 'manager' }))
      .toThrowError(expect.objectContaining({ status: 403, code: 'FORBIDDEN' }));
  });

  it('keeps status metadata on ownership errors', () => {
    try {
      assertResourceOwner({ user_id: 'not-me' }, actor);
    } catch (error) {
      expect(error).toBeInstanceOf(AuthorizationError);
      expect(error.status).toBe(404);
    }
  });
});
