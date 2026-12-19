export class ManagementError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'ManagementError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function mapDatabaseError(error) {
  if (error.code === '23505') return new ManagementError(409, 'RESOURCE_CONFLICT', 'A record with these unique values already exists.');
  if (error.code === '23503') return new ManagementError(409, 'RESOURCE_IN_USE', 'This record is referenced by existing data.');
  if (error.code === '23514') return new ManagementError(422, 'VALIDATION_ERROR', 'The record violates a data constraint.');
  if (error.code === '22P02') return new ManagementError(400, 'BAD_REQUEST', 'An identifier or value has an invalid format.');
  if (error.code === '23P01') return new ManagementError(409, 'SHOWTIME_OVERLAP', 'The room already has a showtime during that interval.');
  return error;
}
