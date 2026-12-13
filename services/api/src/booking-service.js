export class BookingError extends Error {
  constructor(code, message, details) {
    super(message);
    this.name = 'BookingError';
    this.code = code;
    this.details = details;
  }
}

async function notImplemented() {
  throw new BookingError('NOT_IMPLEMENTED', 'Booking module is not available yet.');
}

export const bookingService = {
  getSeatMap: notImplemented,
  createHold: notImplemented,
};
