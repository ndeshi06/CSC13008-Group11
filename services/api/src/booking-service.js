import { BookingError } from './booking/booking-error.js';

export { BookingError };

async function notImplemented() {
  throw new BookingError('NOT_IMPLEMENTED', 'Booking module is not available yet.');
}

export const bookingService = {
  getSeatMap: notImplemented,
  createHold: notImplemented,
};
