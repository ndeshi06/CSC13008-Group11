import assert from "node:assert/strict";
import test from "node:test";
import {
  getPaymentIdempotencyKey,
  storePaymentSucceededAt,
} from "../src/lib/api.js";
import { getPaymentPollingPlan } from "../src/lib/payment-flow.js";

const BOOKING_ID = "8b04a1bc-af8f-4f20-86c4-542c4f910004";
const START = Date.parse("2026-12-20T12:00:00Z");

function fakeStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}

test("payment idempotency key survives a reload, rotates per retry, and is scoped and time limited", async () => {
  const storage = fakeStorage();
  const expiresAt = new Date(START + 5 * 60_000).toISOString();
  const fingerprint = "95000:VND";
  const keyA = getPaymentIdempotencyKey(BOOKING_ID, "customer-A", expiresAt, { fingerprint, storage, nowMs: START });
  const restoredKeyA = getPaymentIdempotencyKey(BOOKING_ID, "customer-A", expiresAt, { fingerprint, storage, nowMs: START + 1_000 });
  storePaymentSucceededAt(BOOKING_ID, "customer-A", START + 1_500, { storage, nowMs: START + 1_500 });
  const reloadedApi = await import("../src/lib/api.js?payment-attempt-reload");
  assert.equal(reloadedApi.getPaymentIdempotencyKey(BOOKING_ID, "customer-A", expiresAt, { fingerprint, storage, nowMs: START + 2_000 }), keyA);
  assert.equal(reloadedApi.getPaymentSucceededAt(BOOKING_ID, "customer-A", { storage, nowMs: START + 2_000 }), START + 1_500);
  assert.equal(reloadedApi.getPaymentSucceededAt(BOOKING_ID, "customer-A", { storage, nowMs: START + 5 * 60_000 }), null);
  const changedAttempt = getPaymentIdempotencyKey(BOOKING_ID, "customer-A", expiresAt, { fingerprint: "110000:VND", storage, nowMs: START + 2_000 });
  const keyB = getPaymentIdempotencyKey(BOOKING_ID, "customer-B", expiresAt, { fingerprint, storage, nowMs: START });

  assert.equal(restoredKeyA, keyA);
  assert.notEqual(keyB, keyA);
  assert.notEqual(changedAttempt, keyA);
  assert.notEqual(getPaymentIdempotencyKey(BOOKING_ID, "customer-A", expiresAt, { fingerprint, storage, nowMs: START + 2_000, rotate: true }), keyA);
  assert.notEqual(getPaymentIdempotencyKey(BOOKING_ID, "customer-A", expiresAt, { fingerprint, storage, nowMs: START + 5 * 60_000 }), keyA);
});

test("both payment queries poll until the hold expires, then stop", () => {
  let fakeNow = START;
  const booking = { status: "pending_payment", expiresAt: new Date(START + 5 * 60_000).toISOString() };
  const payment = { status: "pending" };

  let plan = getPaymentPollingPlan({ booking, payment, nowMs: fakeNow });
  assert.equal(plan.paymentIntervalMs, 2_000);
  assert.equal(plan.bookingIntervalMs, 2_000);

  fakeNow = START + 5 * 60_000;
  plan = getPaymentPollingPlan({ booking, payment, nowMs: fakeNow });
  assert.equal(plan.paymentIntervalMs, false);
  assert.equal(plan.bookingIntervalMs, false);
  assert.equal(plan.bookingExpired, true);
});

test("terminal booking/payment states and unrecoverable access errors stop both polls", () => {
  const pendingPayment = { status: "pending" };
  const activeBooking = { status: "pending_payment", expiresAt: new Date(START + 60_000).toISOString() };

  for (const status of ["confirmed", "cancelled", "expired"]) {
    const plan = getPaymentPollingPlan({ booking: { ...activeBooking, status }, payment: pendingPayment, nowMs: START });
    assert.equal(plan.paymentIntervalMs, false, `${status} payment poll`);
    assert.equal(plan.bookingIntervalMs, false, `${status} booking poll`);
  }
  for (const status of ["failed", "expired"]) {
    const plan = getPaymentPollingPlan({ booking: activeBooking, payment: { status }, nowMs: START });
    assert.equal(plan.paymentIntervalMs, false, `${status} payment poll`);
    assert.equal(plan.bookingIntervalMs, false, `${status} booking poll`);
  }

  const inaccessible = getPaymentPollingPlan({
    booking: activeBooking,
    payment: pendingPayment,
    bookingError: { status: 404, code: "NOT_FOUND" },
    nowMs: START,
  });
  assert.equal(inaccessible.paymentIntervalMs, false);
  assert.equal(inaccessible.bookingIntervalMs, false);
  assert.equal(inaccessible.accessLost, true);

  const missingPayment = getPaymentPollingPlan({
    booking: activeBooking,
    payment: pendingPayment,
    paymentError: { status: 404, code: "NOT_FOUND" },
    nowMs: START,
  });
  assert.equal(missingPayment.paymentIntervalMs, false);
  assert.equal(missingPayment.bookingIntervalMs, false);

  const temporaryFailure = getPaymentPollingPlan({
    booking: activeBooking,
    payment: pendingPayment,
    bookingError: { status: 503, code: "SERVICE_UNAVAILABLE" },
    nowMs: START,
  });
  assert.equal(temporaryFailure.paymentIntervalMs, 2_000);
  assert.equal(temporaryFailure.bookingIntervalMs, 2_000);
});

test("a succeeded payment polls booking confirmation for at most 30 seconds", () => {
  let fakeNow = START;
  const booking = { status: "pending_payment", expiresAt: new Date(START + 5 * 60_000).toISOString() };
  const payment = { status: "succeeded" };
  const confirmationStartedAtMs = START;

  let plan = getPaymentPollingPlan({ booking, payment, nowMs: fakeNow, confirmationStartedAtMs });
  assert.equal(plan.paymentIntervalMs, false);
  assert.equal(plan.bookingIntervalMs, 2_000);

  fakeNow = START + 29_999;
  plan = getPaymentPollingPlan({ booking, payment, nowMs: fakeNow, confirmationStartedAtMs });
  assert.equal(plan.bookingIntervalMs, 2_000);
  assert.equal(plan.confirmationTimedOut, false);

  fakeNow = START + 30_000;
  plan = getPaymentPollingPlan({ booking, payment, nowMs: fakeNow, confirmationStartedAtMs });
  assert.equal(plan.paymentIntervalMs, false);
  assert.equal(plan.bookingIntervalMs, false);
  assert.equal(plan.confirmationTimedOut, true);
});
