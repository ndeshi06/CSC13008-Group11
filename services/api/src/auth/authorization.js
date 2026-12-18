export class AuthorizationError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'AuthorizationError';
    this.status = status;
    this.code = code;
  }
}

export function authorize(...allowedRoles) {
  const roles = new Set(allowedRoles.flat());
  return function authorizeRequest(req, _res, next) {
    if (!req.user) {
      return next(new AuthorizationError(401, 'UNAUTHENTICATED', 'Authentication is required.'));
    }
    if (!roles.has(req.user.role)) {
      return next(new AuthorizationError(403, 'FORBIDDEN', 'You do not have permission to perform this action.'));
    }
    return next();
  };
}

// Apply this to the database query before reading or changing cinema-owned data.
export function scopeToCinema(query, user, { column = 'cinema_id', requestedCinemaId } = {}) {
  if (!user) throw new AuthorizationError(401, 'UNAUTHENTICATED', 'Authentication is required.');
  if (user.role === 'admin') {
    return requestedCinemaId ? query.where(column, requestedCinemaId) : query;
  }
  if (!['manager', 'staff'].includes(user.role) || !user.cinemaId) {
    throw new AuthorizationError(403, 'FORBIDDEN', 'A cinema assignment is required.');
  }
  if (requestedCinemaId && requestedCinemaId !== user.cinemaId) {
    throw new AuthorizationError(404, 'NOT_FOUND', 'Resource not found.');
  }
  return query.where(column, user.cinemaId);
}

export function assertResourceOwner(resource, user, { ownerField = 'user_id' } = {}) {
  if (!resource || resource[ownerField] !== user?.id) {
    throw new AuthorizationError(404, 'NOT_FOUND', 'Resource not found.');
  }
  return resource;
}
