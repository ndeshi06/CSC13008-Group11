import assert from "node:assert/strict";
import test from "node:test";
import {
  cancelBooking,
  createPaymentSession,
  fetchBookingTickets,
  fetchMyBookings,
  generateIdempotencyKey,
  lookupBooking,
  updateBooking,
} from "../src/lib/api.js";
import {
  MAX_COMBO_QUANTITY,
  buildComboPatchItems,
  describeFlowApiError,
  estimateCombosTotal,
  extractFieldErrors,
  maskEmailForDisplay,
} from "../src/lib/booking-flow.js";
import {
  formatShowTimeRange,
  getVietnamDateKey,
} from "../src/lib/showtime-format.js";
import {
  buildShowtimeSearchParams,
  readShowtimeUrlState,
} from "../src/lib/showtime-query.js";
import {
  isLocalDate,
  isLocalTime,
  validateBookingLookupForm,
  validateContactForm,
  validateTimeRange,
} from "../src/lib/validation.js";
import {
  BOOKING_ACTIONS,
  bookingReducer,
  createInitialBookingState,
} from "../src/state/booking-store.js";

const SHOWTIME_ID = "5db5b71b-e7bd-4708-a970-000000000020";
const BOOKING_ID = "8b04a1bc-af8f-4f20-86c4-542c4f910004";
const PAYMENT_ID = "8b04a1bc-af8f-4f20-86c4-542c4f910099";
const COMBO_A = "5db5b71b-e7bd-4708-a970-000000000101";
const COMBO_B = "5db5b71b-e7bd-4708-a970-000000000102";

test("showtime URL validation parses valid filters and rejects invalid UUID, date, format and time range", () => {
  assert.equal(isLocalDate("2026-12-20"), true);
  assert.equal(isLocalDate("2026-02-30"), false);
  assert.equal(isLocalTime("19:30"), true);
  assert.equal(isLocalTime("25:00"), false);
  assert.ok(validateTimeRange("20:00", "18:00").timeTo);

  const invalidParams = new URLSearchParams({
    movieId: "bad-id",
    cinemaId: "bad-cinema",
    date: "2026-99-99",
    format: "4DX",
    timeFrom: "22:00",
    timeTo: "18:00",
  });
  const invalidState = readShowtimeUrlState(invalidParams);
  assert.equal(invalidState.hasErrors, true);
  assert.ok(invalidState.errors.movieId);
  assert.ok(invalidState.errors.cinemaId);
  assert.ok(invalidState.errors.date);
  assert.ok(invalidState.errors.format);
  assert.ok(invalidState.errors.timeTo);

  const validParams = buildShowtimeSearchParams({
    movieId: SHOWTIME_ID,
    format: "IMAX",
    date: "2026-12-20",
    timeFrom: "18:00",
    timeTo: "23:59",
    page: 1,
  });
  assert.equal(validParams.get("page"), null);
  assert.equal(validParams.get("format"), "IMAX");
  assert.equal(readShowtimeUrlState(validParams).hasErrors, false);
});

test("showtime formatters handle Asia/Ho_Chi_Minh date keys and overnight screenings", () => {
  assert.equal(getVietnamDateKey("2026-12-20T16:30:00Z"), "2026-12-20");
  assert.equal(getVietnamDateKey("2026-12-20T17:30:00Z"), "2026-12-21");
  const range = formatShowTimeRange("2026-12-20T16:30:00Z", "2026-12-20T18:15:00Z");
  assert.match(range, /\(\+1 ngày\)$/);
});

test("validateContactForm and validateBookingLookupForm enforce OpenAPI constraints", () => {
  const badContact = validateContactForm({
    fullName: "A",
    email: "not-an-email",
    phone: "12345",
  });
  assert.equal(badContact.valid, false);
  assert.ok(badContact.errors.fullName);
  assert.ok(badContact.errors.email);
  assert.ok(badContact.errors.phone);

  const goodContact = validateContactForm({
    fullName: "  Nguyễn Minh Anh  ",
    email: "  Anh.Nguyen@Example.com ",
    phone: "+84901234567",
  });
  assert.equal(goodContact.valid, true);
  assert.deepEqual(goodContact.normalized, {
    fullName: "Nguyễn Minh Anh",
    email: "anh.nguyen@example.com",
    phone: "+84901234567",
  });

  const badLookup = validateBookingLookupForm({
    bookingCode: "SHORT",
    email: "bad",
  });
  assert.equal(badLookup.valid, false);
  assert.ok(badLookup.errors.bookingCode);
  assert.ok(badLookup.errors.email);

  const goodLookup = validateBookingLookupForm({
    bookingCode: " cnm8a24b ",
    email: "Guest@Example.com",
  });
  assert.equal(goodLookup.valid, true);
  assert.deepEqual(goodLookup.normalized, {
    bookingCode: "CNM8A24B",
    email: "guest@example.com",
  });
});

test("combo helpers build deterministic PATCH payloads, clamp quantities and estimate subtotals", () => {
  const selected = {
    [COMBO_B]: 2,
    [COMBO_A]: MAX_COMBO_QUANTITY + 5,
    "zero-combo": 0,
  };
  const items = buildComboPatchItems(selected);
  assert.deepEqual(items, [
    { comboId: COMBO_A, quantity: MAX_COMBO_QUANTITY },
    { comboId: COMBO_B, quantity: 2 },
  ]);

  const total = estimateCombosTotal(
    [
      { id: COMBO_A, price: 65_000 },
      { id: COMBO_B, price: 90_000 },
    ],
    { [COMBO_A]: 1, [COMBO_B]: 2 },
  );
  assert.equal(total, 245_000);
  assert.equal(maskEmailForDisplay("khachhang@example.com"), "kh***@example.com");
});

test("describeFlowApiError maps 409, 422 field details, 429 retryAfter and network errors", () => {
  const fieldErr = extractFieldErrors([
    { field: "contact.phone", message: "Invalid phone number" },
    { field: "email", message: "Invalid email" },
  ]);
  assert.equal(fieldErr.phone, "Invalid phone number");
  assert.equal(fieldErr.email, "Invalid email");

  const expired = describeFlowApiError({
    status: 409,
    code: "HOLD_EXPIRED",
    requestId: "req-exp",
  });
  assert.match(expired.title, /hết hạn/i);
  assert.equal(expired.requestId, "req-exp");

  const cancelBlocked = describeFlowApiError({
    status: 409,
    code: "CANCELLATION_NOT_ALLOWED",
  });
  assert.match(cancelBlocked.title, /Không thể hủy/i);

  const rateLimited = describeFlowApiError({
    status: 429,
    code: "RATE_LIMITED",
    retryAfterSeconds: 15,
  });
  assert.match(rateLimited.message, /15 giây/);

  const network = describeFlowApiError({ status: 0, code: "NETWORK_ERROR" });
  assert.match(network.message, /chưa có giao dịch nào được xác nhận/i);
});

test("bookingReducer manages combos, contact draft, payment session, booking sync and lookup tokens in memory", () => {
  let state = createInitialBookingState(SHOWTIME_ID);

  const heldBooking = {
    id: BOOKING_ID,
    bookingCode: "CNM8A24B",
    showtimeId: SHOWTIME_ID,
    status: "held",
    seatIds: ["5db5b71b-e7bd-4708-a970-000000000010"],
    combos: [],
    total: 80_000,
    currency: "VND",
    expiresAt: "2026-12-20T12:05:00Z",
    canCancel: true,
    createdAt: "2026-12-20T12:00:00Z",
  };

  state = bookingReducer(state, {
    type: BOOKING_ACTIONS.HOLD_SUCCEEDED,
    booking: heldBooking,
    guestToken: "in-memory-guest-token",
    seatLabels: ["A1"],
  });
  assert.equal(state.bookingRecords[BOOKING_ID].guestToken, "in-memory-guest-token");

  state = bookingReducer(state, {
    type: BOOKING_ACTIONS.SET_COMBO_QUANTITY,
    comboId: COMBO_A,
    quantity: 2,
  });
  assert.equal(state.selectedCombos[COMBO_A], 2);

  state = bookingReducer(state, {
    type: BOOKING_ACTIONS.SET_CONTACT_DRAFT,
    contact: { fullName: "Minh Anh", email: "anh@example.com", phone: "0901234567" },
  });
  assert.equal(state.contactDraft.fullName, "Minh Anh");

  const updatedBooking = {
    ...heldBooking,
    status: "pending_payment",
    combos: [{ comboId: COMBO_A, name: "Combo Bắp Nước", quantity: 2, unitPrice: 65_000 }],
    total: 210_000,
  };
  state = bookingReducer(state, {
    type: BOOKING_ACTIONS.SYNC_BOOKING,
    booking: updatedBooking,
  });
  assert.equal(state.activeHold.booking.total, 210_000);
  assert.equal(state.bookingRecords[BOOKING_ID].guestToken, "in-memory-guest-token");

  state = bookingReducer(state, {
    type: BOOKING_ACTIONS.SET_PAYMENT_SESSION,
    session: {
      id: PAYMENT_ID,
      bookingId: BOOKING_ID,
      status: "pending",
      amount: 210_000,
      currency: "VND",
      expiresAt: "2026-12-20T12:05:00Z",
    },
  });
  assert.equal(state.paymentSession.id, PAYMENT_ID);
  assert.equal(state.bookingRecords[BOOKING_ID].paymentSession.id, PAYMENT_ID);

  // Lookup result lưu lookupToken riêng trong bộ nhớ
  state = bookingReducer(state, {
    type: BOOKING_ACTIONS.SET_LOOKUP_RESULT,
    booking: { ...updatedBooking, status: "confirmed" },
    maskedEmail: "a***@example.com",
    lookupToken: "in-memory-lookup-token",
  });
  assert.equal(state.lookupSession.lookupToken, "in-memory-lookup-token");
  assert.equal(state.bookingRecords[BOOKING_ID].lookupToken, "in-memory-lookup-token");

  state = bookingReducer(state, {
    type: BOOKING_ACTIONS.UPDATE_LOOKUP_BOOKING,
    booking: { ...updatedBooking, status: "cancelled", canCancel: false },
  });
  assert.equal(state.lookupSession.booking.status, "cancelled");
  assert.equal(state.bookingRecords[BOOKING_ID].booking.status, "cancelled");
});

test("booking flow API helpers send Bearer & Idempotency-Key, retry 503 and do not retry 409", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  // 1. updateBooking (PATCH)
  const recorded = [];
  globalThis.fetch = async (url, init) => {
    recorded.push({ url, method: init.method, headers: init.headers, body: init.body });
    return new Response(
      JSON.stringify({ id: BOOKING_ID, status: "held", total: 145_000 }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };
  await updateBooking(
    BOOKING_ID,
    {
      combos: [{ comboId: COMBO_A, quantity: 1 }],
      contact: { fullName: "Minh Anh", email: "anh@example.com", phone: "0901234567" },
    },
    { guestToken: "gt-123" },
  );
  assert.equal(recorded[0].method, "PATCH");
  assert.equal(recorded[0].headers.Authorization, "Bearer gt-123");

  // 2. createPaymentSession retries 503 with same Idempotency-Key
  const payCalls = [];
  globalThis.fetch = async (url, init) => {
    payCalls.push({ url, headers: init.headers });
    if (payCalls.length === 1) {
      return new Response(
        JSON.stringify({ error: { code: "SERVICE_UNAVAILABLE", message: "Busy" }, requestId: "r1" }),
        { status: 503, headers: { "Content-Type": "application/json" } },
      );
    }
    return new Response(
      JSON.stringify({
        id: PAYMENT_ID,
        bookingId: BOOKING_ID,
        status: "pending",
        amount: 145_000,
        currency: "VND",
        expiresAt: "2026-12-20T12:05:00Z",
      }),
      { status: 201, headers: { "Content-Type": "application/json" } },
    );
  };
  const payKey = generateIdempotencyKey();
  const session = await createPaymentSession(
    BOOKING_ID,
    { idempotencyKey: payKey, guestToken: "gt-123" },
    { retryDelayMs: 1 },
  );
  assert.equal(session.id, PAYMENT_ID);
  assert.equal(payCalls.length, 2);
  assert.equal(payCalls[0].headers["Idempotency-Key"], payKey);
  assert.equal(payCalls[1].headers["Idempotency-Key"], payKey);
  assert.equal(payCalls[0].headers.Authorization, "Bearer gt-123");

  // 3. cancelBooking does NOT retry 409
  let cancelAttempts = 0;
  globalThis.fetch = async (url, init) => {
    if (url.includes("/cancel")) {
      cancelAttempts += 1;
      assert.equal(init.headers.Authorization, "Bearer lt-999");
      return new Response(
        JSON.stringify({ error: { code: "CANCELLATION_NOT_ALLOWED", message: "Too late" }, requestId: "r409" }),
        { status: 409, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url.includes("/lookup")) {
      assert.equal(init.headers.Authorization, undefined);
      return new Response(
        JSON.stringify({ booking: { id: BOOKING_ID }, maskedEmail: "a***@example.com", lookupToken: "lt-999" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    return new Response(
      JSON.stringify({ data: [], pagination: { page: 1, pageSize: 20, total: 0 } }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  const lookupRes = await lookupBooking({ bookingCode: "CNM8A24B", email: "anh@example.com" });
  assert.equal(lookupRes.lookupToken, "lt-999");

  await assert.rejects(
    () =>
      cancelBooking(
        BOOKING_ID,
        { idempotencyKey: generateIdempotencyKey(), lookupToken: "lt-999" },
        { retryDelayMs: 1 },
      ),
    (err) => err.status === 409 && err.code === "CANCELLATION_NOT_ALLOWED",
  );
  assert.equal(cancelAttempts, 1);

  const ticketsRes = await fetchBookingTickets(BOOKING_ID, { lookupToken: "lt-999" });
  assert.deepEqual(ticketsRes.data, []);

  const myBookingsRes = await fetchMyBookings({ page: 1, pageSize: 10 });
  assert.deepEqual(myBookingsRes.data, []);
});

test("bookingReducer clears activeHold when booking reaches terminal state while keeping bookingRecords", () => {
  const seatA1 = {
    id: "5db5b71b-e7bd-4708-a970-000000000010",
    row: "A",
    number: 1,
    type: "standard",
    price: 80_000,
    status: "available",
  };
  const heldBooking = {
    id: BOOKING_ID,
    bookingCode: "CNM8A24B",
    showtimeId: SHOWTIME_ID,
    status: "held",
    seatIds: [seatA1.id],
    combos: [],
    total: 80_000,
    currency: "VND",
    expiresAt: "2026-12-20T12:05:00Z",
    canCancel: true,
    createdAt: "2026-12-20T12:00:00Z",
  };

  for (const terminalStatus of ["confirmed", "cancelled", "expired"]) {
    let state = createInitialBookingState(SHOWTIME_ID);
    state = bookingReducer(state, {
      type: BOOKING_ACTIONS.HOLD_SUCCEEDED,
      booking: heldBooking,
      guestToken: "gt-terminal",
      seatLabels: ["A1"],
    });
    state = bookingReducer(state, {
      type: BOOKING_ACTIONS.SET_COMBO_QUANTITY,
      comboId: COMBO_A,
      quantity: 1,
    });
    state = bookingReducer(state, {
      type: BOOKING_ACTIONS.SET_PAYMENT_SESSION,
      session: { id: PAYMENT_ID, bookingId: BOOKING_ID, status: "pending" },
    });

    state = bookingReducer(state, {
      type: BOOKING_ACTIONS.SYNC_BOOKING,
      booking: { ...heldBooking, status: terminalStatus, canCancel: terminalStatus === "confirmed" },
    });

    assert.equal(state.activeHold, null, `${terminalStatus} clears activeHold`);
    assert.equal(state.paymentSession, null, `${terminalStatus} clears paymentSession`);
    assert.deepEqual(state.selectedCombos, {}, `${terminalStatus} clears selectedCombos`);
    assert.equal(state.bookingRecords[BOOKING_ID].booking.status, terminalStatus);
    assert.equal(state.bookingRecords[BOOKING_ID].guestToken, "gt-terminal");

    // Sau khi đơn kết thúc, người dùng có thể chọn ghế đặt lại ngay mà không cần reload.
    const nextState = bookingReducer(state, {
      type: BOOKING_ACTIONS.TOGGLE_SEAT,
      seats: [seatA1],
      seatId: seatA1.id,
    });
    assert.deepEqual(nextState.selectedSeatIds, [seatA1.id]);
  }

  // UPDATE_LOOKUP_BOOKING chuyển sang cancelled cũng dọn activeHold nếu trùng booking.id.
  let lookupState = createInitialBookingState(SHOWTIME_ID);
  lookupState = bookingReducer(lookupState, {
    type: BOOKING_ACTIONS.HOLD_SUCCEEDED,
    booking: heldBooking,
    guestToken: "gt-lookup",
    seatLabels: ["A1"],
  });
  lookupState = bookingReducer(lookupState, {
    type: BOOKING_ACTIONS.SET_LOOKUP_RESULT,
    booking: heldBooking,
    maskedEmail: "a***@example.com",
    lookupToken: "lt-1",
  });
  lookupState = bookingReducer(lookupState, {
    type: BOOKING_ACTIONS.UPDATE_LOOKUP_BOOKING,
    booking: { ...heldBooking, status: "cancelled", canCancel: false },
  });
  assert.equal(lookupState.activeHold, null);
  assert.equal(lookupState.lookupSession.booking.status, "cancelled");
});

test("validateContactForm accepts phone numbers typed with separators", () => {
  const contact = { fullName: "Test Customer", email: "customer@example.test" };
  const result = validateContactForm({ ...contact, phone: "090 123.45-67" });
  assert.equal(result.valid, true);
  assert.equal(result.normalized.phone, "0901234567");
  assert.equal(validateContactForm({ ...contact, phone: "090 abc 4567" }).valid, false);
});

test("bookingReducer RESTORE_HOLD brings back a live hold without replacing a newer one", () => {
  const booking = {
    id: "hold-1",
    showtimeId: "showtime-1",
    status: "held",
    seatIds: ["a1"],
    combos: [{ comboId: "combo-1", quantity: 2 }],
    showtime: { id: "showtime-1", movieTitle: "Chuyến tàu đêm" },
  };
  const restore = { type: BOOKING_ACTIONS.RESTORE_HOLD, booking, seatLabels: ["A1"] };
  const initial = createInitialBookingState("showtime-1");
  const restored = bookingReducer(initial, restore);
  assert.equal(restored.activeHold.booking.id, "hold-1");
  assert.deepEqual(restored.activeHold.seatLabels, ["A1"]);
  assert.deepEqual(restored.selectedCombos, { "combo-1": 2 });
  assert.equal(restored.showtimeMeta.movieTitle, "Chuyến tàu đêm");

  const other = { ...restore, booking: { ...booking, id: "hold-2" } };
  assert.equal(bookingReducer(restored, other), restored);
  const cancelled = { ...restore, booking: { ...booking, status: "cancelled" } };
  assert.equal(bookingReducer(initial, cancelled), initial);
});
