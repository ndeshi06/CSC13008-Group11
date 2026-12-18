const TERMINAL_BOOKING_STATUSES = new Set(["confirmed", "cancelled", "expired"]);
const TERMINAL_PAYMENT_STATUSES = new Set(["failed", "expired"]);
const POLL_INTERVAL_MS = 2_000;
const CONFIRMATION_WAIT_MS = 30_000;

export function isUnrecoverableBookingAccessError(error) {
  return [401, 403, 404].includes(error?.status) ||
    ["UNAUTHENTICATED", "FORBIDDEN", "NOT_FOUND", "GUEST_TOKEN_EXPIRED"].includes(error?.code);
}

export function getPaymentPollingPlan({
  booking,
  payment,
  bookingError,
  paymentError,
  nowMs = Date.now(),
  confirmationStartedAtMs = null,
} = {}) {
  const bookingExpired = booking?.expiresAt && Date.parse(booking.expiresAt) <= nowMs;
  const terminalBooking = TERMINAL_BOOKING_STATUSES.has(booking?.status);
  const terminalPayment = TERMINAL_PAYMENT_STATUSES.has(payment?.status);
  const accessLost = isUnrecoverableBookingAccessError(bookingError) ||
    isUnrecoverableBookingAccessError(paymentError);
  const confirmationTimedOut = payment?.status === "succeeded" &&
    confirmationStartedAtMs !== null &&
    nowMs >= confirmationStartedAtMs + CONFIRMATION_WAIT_MS;
  const stopped = Boolean(bookingExpired || terminalBooking || terminalPayment || accessLost || confirmationTimedOut);
  const canContinuePayment = !stopped;
  const canPollPayment = !stopped && payment?.status === "pending";
  const canPollBooking = !stopped && ["pending", "succeeded"].includes(payment?.status);

  return {
    paymentIntervalMs: canPollPayment ? POLL_INTERVAL_MS : false,
    bookingIntervalMs: canPollBooking ? POLL_INTERVAL_MS : false,
    bookingExpired: Boolean(bookingExpired),
    terminalBooking,
    terminalPayment,
    accessLost,
    confirmationTimedOut,
    canContinuePayment,
  };
}
