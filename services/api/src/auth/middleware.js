import { AuthorizationError } from './authorization.js';
import { AuthServiceError } from './auth-service.js';
import { verifyAccessToken } from './security.js';

function bearerToken(req) {
  const authorization = req.get('authorization');
  const match = typeof authorization === 'string' && authorization.match(/^Bearer ([^\s]+)$/i);
  return match?.[1];
}

export function authenticate({ secret = process.env.JWT_SECRET } = {}) {
  return async function authenticateRequest(req, _res, next) {
    const token = bearerToken(req);
    if (!token) {
      return next(new AuthorizationError(401, 'UNAUTHENTICATED', 'A valid access token is required.'));
    }

    let claims;
    try {
      claims = await verifyAccessToken(token, { secret });
    } catch {
      return next(new AuthorizationError(401, 'UNAUTHENTICATED', 'A valid access token is required.'));
    }

    const db = req.app.locals.db;
    if (!db) {
      return next(new AuthServiceError(503, 'SERVICE_UNAVAILABLE', 'Account service is not configured.'));
    }
    try {
      const user = await db('users').where({ id: claims.sub, is_active: true })
        .whereNotNull('email_verified_at')
        .first('id', 'full_name', 'email', 'role', 'cinema_id', 'email_verified_at', 'is_active');
      if (!user) {
        return next(new AuthorizationError(401, 'UNAUTHENTICATED', 'The account is unavailable.'));
      }
      // Read current role/scope from PostgreSQL so an access change takes effect immediately.
      req.user = {
        id: user.id,
        fullName: user.full_name,
        email: user.email,
        role: user.role,
        cinemaId: user.cinema_id,
        emailVerified: Boolean(user.email_verified_at),
        isActive: user.is_active,
      };
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

export function optionalAuthenticate(options) {
  const required = authenticate(options);
  return function authenticateWhenProvided(req, res, next) {
    if (!req.get('authorization')) return next();
    return required(req, res, next);
  };
}

export function requireOrigin(allowedOrigins) {
  return function requireRequestOrigin(req, _res, next) {
    const origin = req.get('origin');
    if (typeof origin !== 'string' || !allowedOrigins.has(origin)) {
      return next(new AuthorizationError(403, 'ORIGIN_NOT_ALLOWED', 'Request origin is not allowed.'));
    }
    return next();
  };
}
