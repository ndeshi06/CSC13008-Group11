import { parsePageQuery, parseUuid, zodDetails } from './schemas.js';

export function sendValidationError(res, error, code = 'VALIDATION_ERROR') {
  const status = code === 'BAD_REQUEST' ? 400 : 422;
  return res.status(status).json({
    error: { code, message: 'Invalid request.', details: zodDetails(error) },
    requestId: res.locals.requestId,
  });
}

export function validateId(req, res, param) {
  const result = parseUuid(req.params[param]);
  if (!result.success) {
    res.status(400).json({ error: { code: 'BAD_REQUEST', message: `Invalid ${param}.` }, requestId: res.locals.requestId });
    return null;
  }
  return result.data.toLowerCase();
}

export function pageQuery(req, res) {
  const result = parsePageQuery({ page: req.query.page, pageSize: req.query.pageSize });
  if (!result.success) {
    sendValidationError(res, result.error, 'BAD_REQUEST');
    return null;
  }
  return result.data;
}

export function pageResult(data, page, pageSize, total) {
  return { data, pagination: { page, pageSize, total: Number(total) } };
}

export function toDatabaseFields(value) {
  return Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'genreIds')
    .map(([key, val]) => [key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`), val]));
}
