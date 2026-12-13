import { randomUUID } from 'node:crypto';
import express from 'express';
import { getMovie, listMovies, parseMovieQuery } from './movies.js';
import { isUuid } from './query-validation.js';
import { listShowtimes, parseShowtimeQuery } from './showtimes.js';

const bodyErrors = new Map([
  ['entity.parse.failed', [400, 'BAD_REQUEST', 'Invalid JSON request body.']],
  ['entity.too.large', [413, 'PAYLOAD_TOO_LARGE', 'Request body is too large.']],
  ['charset.unsupported', [415, 'UNSUPPORTED_MEDIA_TYPE', 'Unsupported request charset.']],
  ['encoding.unsupported', [415, 'UNSUPPORTED_MEDIA_TYPE', 'Unsupported request encoding.']],
  ['request.aborted', [400, 'BAD_REQUEST', 'Incomplete request body.']],
  ['request.size.invalid', [400, 'BAD_REQUEST', 'Invalid request body size.']],
]);

function trackRequest(req, res, next) {
  const requestId = randomUUID();
  const startedAt = performance.now();

  res.locals.requestId = requestId;
  res.set('X-Request-Id', requestId);
  res.once('finish', () => {
    console.log(JSON.stringify({
      event: 'http.request',
      requestId,
      method: req.method,
      status: res.statusCode,
      durationMs: Math.round(performance.now() - startedAt),
    }));
  });

  next();
}

function sendError(res, status, code, message, details) {
  return res.status(status).json({
    error: { code, message, details },
    requestId: res.locals.requestId,
  });
}

function handleError(error, _req, res, next) {
  if (res.headersSent) return next(error);

  const bodyError = bodyErrors.get(error.type);
  if (bodyError) return sendError(res, ...bodyError);
  if (error instanceof URIError && error.status === 400) {
    return sendError(res, 400, 'BAD_REQUEST', 'Invalid URL encoding.');
  }

  const errorHeader = String(error);
  const stack = error.stack?.startsWith(errorHeader + '\n')
    ? error.stack.slice(errorHeader.length + 1)
    : undefined;

  console.error(JSON.stringify({
    event: 'http.error',
    requestId: res.locals.requestId,
    stack,
  }));

  return sendError(res, 500, 'INTERNAL_ERROR', 'An unexpected error occurred.');
}

export function createApp() {
  const app = express();
  const api = express.Router();

  app.disable('x-powered-by');
  app.use(trackRequest);

  api.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'api', timestamp: new Date().toISOString() });
  });

  api.get('/movies', async (req, res) => {
    const { options, details } = parseMovieQuery(req.query);
    if (details.length) {
      return sendError(res, 400, 'BAD_REQUEST', 'Invalid movie list query.', details);
    }
    return res.json(await listMovies(req.app.locals.db, options));
  });

  api.get('/movies/:movieId', async (req, res) => {
    const { movieId } = req.params;
    if (!isUuid(movieId)) {
      return sendError(res, 400, 'BAD_REQUEST', 'movieId must be a UUID.');
    }
    const movie = await getMovie(req.app.locals.db, movieId);
    if (!movie) return sendError(res, 404, 'NOT_FOUND', 'Movie not found.');
    return res.json(movie);
  });

  api.get('/showtimes', async (req, res) => {
    const { options, details } = parseShowtimeQuery(req.query);
    if (details.length) {
      return sendError(res, 400, 'BAD_REQUEST', 'Invalid showtime list query.', details);
    }
    return res.json(await listShowtimes(req.app.locals.db, options));
  });

  app.use('/api/v1', express.json({ limit: '100kb' }), api);
  app.use((_req, res) => sendError(res, 404, 'NOT_FOUND', 'Route not found.'));
  app.use(handleError);

  return app;
}
