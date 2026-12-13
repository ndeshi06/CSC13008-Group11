import { isUuid } from './query-validation.js';

const fields = new Set(['showtimeId', 'seatIds']);
const maxSeats = 8;

export function parseHoldBody(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return { details: [{ field: 'body', message: 'Must be a JSON object.' }] };
  }

  const details = Object.keys(body)
    .filter((field) => !fields.has(field))
    .map((field) => ({ field, message: 'Unknown field.' }));
  const { showtimeId, seatIds } = body;

  if (!isUuid(showtimeId)) details.push({ field: 'showtimeId', message: 'Must be a UUID.' });
  if (!Array.isArray(seatIds) || seatIds.length < 1 || seatIds.length > maxSeats || !seatIds.every(isUuid)) {
    details.push({ field: 'seatIds', message: `Must contain 1 to ${maxSeats} seat UUIDs.` });
  } else if (new Set(seatIds.map((id) => id.toLowerCase())).size !== seatIds.length) {
    details.push({ field: 'seatIds', message: 'Must not contain duplicates.' });
  }
  if (details.length) return { details };

  return {
    details,
    options: { showtimeId: showtimeId.toLowerCase(), seatIds: seatIds.map((id) => id.toLowerCase()) },
  };
}
