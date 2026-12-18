import { BookingError } from './booking/booking-error.js';
import { createHold } from './booking/hold-service.js';
import { getSeatMap } from './booking/seat-map-service.js';

export { BookingError };

function requireDatabase(db) {
  if (!db) throw new BookingError('SERVICE_UNAVAILABLE', 'Booking database is not configured.');
  return db;
}

export const bookingService = {
  getSeatMap(db, input) {
    return getSeatMap(requireDatabase(db), input);
  },
  createHold(db, input) {
    return createHold(requireDatabase(db), input);
  },
};
