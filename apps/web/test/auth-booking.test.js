import assert from "node:assert/strict";
import test from "node:test";
import {
  cancelBooking,
  changeMyPassword,
  createPaymentSession,
  createSeatHold,
  fetchBooking,
  fetchBookingTickets,
  fetchMyBookings,
  generateIdempotencyKey,
  getAccessToken,
  login,
  logout,
  lookupBooking,
  revokeMySessions,
  setAccessToken,
  simulatePayment,
  updateBooking,
} from "../src/lib/api.js";
import {
  BOOKING_ACTIONS,
  bookingReducer,
  createInitialBookingState,
} from "../src/state/booking-store.js";

const SHOWTIME_ID = "5db5b71b-e7bd-4708-a970-000000000020";
const BOOKING_ID = "8b04a1bc-af8f-4f20-86c4-542c4f910004";
const SEAT_A1 = "5db5b71b-e7bd-4708-a970-000000000010";

test("authenticated customer API calls send Bearer accessToken and isolate from guest holds", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
    setAccessToken(null);
  });

  const seenHeaders = [];
  globalThis.fetch = async (url, init) => {
    seenHeaders.push({ url, method: init.method, headers: init.headers, credentials: init.credentials });

    if (url.endsWith("/auth/login")) {
      return new Response(
        JSON.stringify({
          accessToken: "jwt-customer-1",
          expiresIn: 900,
          user: { id: "u-1", fullName: "Minh Khoa", email: "khoa@example.com", role: "customer" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url.endsWith("/auth/logout")) {
      return new Response(null, { status: 204 });
    }
    if (url.includes("/bookings/holds")) {
      return new Response(
        JSON.stringify({ booking: { id: BOOKING_ID, status: "held" } }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url.includes("/me/bookings")) {
      return new Response(
        JSON.stringify({ data: [], pagination: { page: 1, pageSize: 10, total: 0 } }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    return new Response(
      JSON.stringify({ id: BOOKING_ID, status: "confirmed", data: [] }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  // 1. Guest hold trước khi đăng nhập -> không gửi Authorization
  setAccessToken(null);
  await createSeatHold({
    showtimeId: SHOWTIME_ID,
    seatIds: [SEAT_A1],
    idempotencyKey: generateIdempotencyKey(),
  });
  assert.equal(seenHeaders.at(-1).headers.Authorization, undefined);

  // 2. Đăng nhập -> accessToken lưu trong bộ nhớ và gửi kèm credentials cookie
  await login({ email: "khoa@example.com", password: "SuperSecretPassword123" });
  assert.equal(getAccessToken(), "jwt-customer-1");
  assert.equal(seenHeaders.at(-1).credentials, "include");

  // 3. Mọi thao tác của customer đều gửi Bearer jwt-customer-1
  await createSeatHold({
    showtimeId: SHOWTIME_ID,
    seatIds: [SEAT_A1],
    idempotencyKey: generateIdempotencyKey(),
    accessToken: getAccessToken(),
  });
  assert.equal(seenHeaders.at(-1).headers.Authorization, "Bearer jwt-customer-1");

  await updateBooking(
    BOOKING_ID,
    { combos: [], contact: { fullName: "Minh Khoa", email: "khoa@example.com", phone: "0901234567" } },
    { accessToken: getAccessToken() },
  );
  assert.equal(seenHeaders.at(-1).headers.Authorization, "Bearer jwt-customer-1");

  await createPaymentSession(BOOKING_ID, {
    idempotencyKey: generateIdempotencyKey(),
    accessToken: getAccessToken(),
  });
  assert.equal(seenHeaders.at(-1).headers.Authorization, "Bearer jwt-customer-1");

  await fetchMyBookings({ page: 1, pageSize: 10, accessToken: getAccessToken() });
  assert.equal(seenHeaders.at(-1).headers.Authorization, "Bearer jwt-customer-1");

  await fetchBookingTickets(BOOKING_ID, { accessToken: getAccessToken() });
  assert.equal(seenHeaders.at(-1).headers.Authorization, "Bearer jwt-customer-1");

  await cancelBooking(BOOKING_ID, {
    idempotencyKey: generateIdempotencyKey(),
    accessToken: getAccessToken(),
  });
  assert.equal(seenHeaders.at(-1).headers.Authorization, "Bearer jwt-customer-1");

  // 4. Đăng xuất xóa sạch accessToken trong bộ nhớ
  await logout();
  assert.equal(getAccessToken(), null);
});

test("single-flight 401 refresh replays authenticated request exactly once and stops on repeated 401", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
    setAccessToken(null);
  });

  let refreshCount = 0;
  const bookingAuthHeaders = [];
  setAccessToken("expired-jwt");

  globalThis.fetch = async (url, init) => {
    if (url.endsWith("/auth/refresh")) {
      refreshCount += 1;
      assert.equal(init.credentials, "include");
      return new Response(
        JSON.stringify({
          accessToken: "fresh-jwt-2",
          expiresIn: 900,
          user: { id: "u-1", fullName: "Minh Khoa", email: "khoa@example.com", role: "customer" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    bookingAuthHeaders.push(init.headers.Authorization);
    if (init.headers.Authorization === "Bearer expired-jwt") {
      return new Response(
        JSON.stringify({ error: { code: "TOKEN_EXPIRED", message: "Expired" }, requestId: "r-401" }),
        { status: 401, headers: { "Content-Type": "application/json" } },
      );
    }

    return new Response(
      JSON.stringify({ data: [{ id: BOOKING_ID }], pagination: { page: 1, pageSize: 10, total: 1 } }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  // 2 request song song cùng gặp 401 chỉ gọi POST /auth/refresh đúng 1 lần (single-flight)
  const [res1, res2] = await Promise.all([
    fetchMyBookings({ page: 1, pageSize: 10, accessToken: "expired-jwt" }),
    fetchMyBookings({ page: 1, pageSize: 10, accessToken: "expired-jwt" }),
  ]);

  assert.equal(refreshCount, 1);
  assert.equal(getAccessToken(), "fresh-jwt-2");
  assert.equal(res1.data.length, 1);
  assert.equal(res2.data.length, 1);
  assert.ok(bookingAuthHeaders.includes("Bearer fresh-jwt-2"));

  // Nếu refresh cũng bị 401 -> xóa token, ném 401 mà không lặp vô hạn
  let failedRefreshCalls = 0;
  let meCallsAfterFailure = 0;
  globalThis.fetch = async (url) => {
    if (url.endsWith("/auth/refresh")) {
      failedRefreshCalls += 1;
      return new Response(
        JSON.stringify({ error: { code: "UNAUTHENTICATED", message: "Revoked" }, requestId: "r-ref" }),
        { status: 401, headers: { "Content-Type": "application/json" } },
      );
    }
    meCallsAfterFailure += 1;
    return new Response(
      JSON.stringify({ error: { code: "TOKEN_EXPIRED", message: "Expired" }, requestId: "r-me" }),
      { status: 401, headers: { "Content-Type": "application/json" } },
    );
  };

  await assert.rejects(
    () => fetchMyBookings({ page: 1, pageSize: 10, accessToken: "fresh-jwt-2" }),
    (err) => err.status === 401,
  );
  assert.equal(failedRefreshCalls, 1);
  assert.equal(meCallsAfterFailure, 1);
  assert.equal(getAccessToken(), null);
});

test("bookingReducer RESET_SESSION clears hold, tokens and lookup state when user changes", () => {
  let state = createInitialBookingState(SHOWTIME_ID);
  state = bookingReducer(state, {
    type: BOOKING_ACTIONS.HOLD_SUCCEEDED,
    booking: { id: BOOKING_ID, showtimeId: SHOWTIME_ID, status: "held" },
    guestToken: "guest-secret",
    seatLabels: ["A1"],
  });
  state = bookingReducer(state, {
    type: BOOKING_ACTIONS.SET_LOOKUP_RESULT,
    booking: { id: BOOKING_ID, showtimeId: SHOWTIME_ID, status: "confirmed" },
    maskedEmail: "a***@example.com",
    lookupToken: "lookup-secret",
  });

  const reset = bookingReducer(state, { type: BOOKING_ACTIONS.RESET_SESSION });
  assert.equal(reset.activeHold, null);
  assert.equal(reset.lookupSession, null);
  assert.deepEqual(reset.bookingRecords, {});
  assert.equal(reset.showtimeId, SHOWTIME_ID);
});

test("booking-scoped lookupToken and guestToken do not fall back to customer JWT or trigger JWT refresh", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
    setAccessToken(null);
  });

  setAccessToken("customer-jwt-active");
  const requests = [];
  let refreshCalls = 0;

  globalThis.fetch = async (url, init) => {
    if (url.endsWith("/auth/refresh")) {
      refreshCalls += 1;
      return new Response(JSON.stringify({ accessToken: "unexpected-refresh" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    requests.push({ url, method: init.method, auth: init.headers.Authorization });
    if (url.includes("/tickets") && init.headers.Authorization === "Bearer expired-lookup-token") {
      return new Response(
        JSON.stringify({ error: { code: "UNAUTHENTICATED", message: "Lookup token expired" } }),
        { status: 401, headers: { "Content-Type": "application/json" } },
      );
    }
    return new Response(
      JSON.stringify({ id: BOOKING_ID, status: "confirmed", data: [] }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  // Lookup flow khi user đã đăng nhập phải gửi lookupToken, không gửi customer JWT.
  await fetchBooking(BOOKING_ID, { lookupToken: "guest-lookup-token" });
  await fetchBookingTickets(BOOKING_ID, { lookupToken: "guest-lookup-token", authMode: "lookup" });
  await cancelBooking(
    BOOKING_ID,
    { idempotencyKey: generateIdempotencyKey(), lookupToken: "guest-lookup-token" },
    { retryDelayMs: 1 },
  );
  // Guest token tường minh cũng không bị đè bởi customer JWT ở booking, payment-sessions và simulate.
  await fetchBooking(BOOKING_ID, { guestToken: "guest-hold-token", authMode: "guest" });
  await createPaymentSession(
    BOOKING_ID,
    { idempotencyKey: generateIdempotencyKey(), guestToken: "guest-hold-token", authMode: "guest" },
    { maxRetries: 0 },
  );
  await simulatePayment(
    BOOKING_ID,
    "8b04a1bc-af8f-4f20-86c4-542c4f910051",
    {
      outcome: "succeeded",
      idempotencyKey: generateIdempotencyKey(),
      guestToken: "guest-hold-token",
      authMode: "guest",
    },
    { maxRetries: 0 },
  );

  assert.deepEqual(
    requests.map((r) => r.auth),
    [
      "Bearer guest-lookup-token",
      "Bearer guest-lookup-token",
      "Bearer guest-lookup-token",
      "Bearer guest-hold-token",
      "Bearer guest-hold-token",
      "Bearer guest-hold-token",
    ],
  );

  // Lookup token gặp 401 tuyệt đối không tự refresh hay fallback sang customer JWT.
  await assert.rejects(
    () => fetchBookingTickets(BOOKING_ID, { lookupToken: "expired-lookup-token", authMode: "lookup" }),
    (err) => err.status === 401,
  );
  assert.equal(refreshCalls, 0);
  assert.equal(getAccessToken(), "customer-jwt-active");
});

test("fetchMyBookings forwards category filter, lookupBooking attaches active JWT, and account security helpers authenticate", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
    setAccessToken(null);
  });

  const seen = [];
  globalThis.fetch = async (url, init) => {
    seen.push({
      url,
      method: init.method,
      auth: init.headers.Authorization ?? null,
      body: init.body ? JSON.parse(init.body) : null,
    });
    if (url.endsWith("/me/sessions/revoke")) {
      return new Response(null, { status: 204 });
    }
    return new Response(JSON.stringify({ ok: true, data: [] }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  setAccessToken(null);
  await lookupBooking({ bookingCode: "CNMGUEST1", email: "guest@example.com" });

  setAccessToken("jwt-customer-61");
  await lookupBooking({ bookingCode: "CNMGUEST1", email: "guest@example.com" });
  await fetchMyBookings({ page: 2, pageSize: 10, category: "used" });
  await fetchMyBookings({ page: 1, pageSize: 10, category: "all" });
  await changeMyPassword({
    currentPassword: "old-password-123",
    newPassword: "new-password-456",
  });
  await revokeMySessions();

  assert.deepEqual(seen, [
    {
      url: "/api/v1/bookings/lookup",
      method: "POST",
      auth: null,
      body: { bookingCode: "CNMGUEST1", email: "guest@example.com" },
    },
    {
      url: "/api/v1/bookings/lookup",
      method: "POST",
      auth: "Bearer jwt-customer-61",
      body: { bookingCode: "CNMGUEST1", email: "guest@example.com" },
    },
    {
      url: "/api/v1/me/bookings?page=2&pageSize=10&category=used",
      method: "GET",
      auth: "Bearer jwt-customer-61",
      body: null,
    },
    {
      url: "/api/v1/me/bookings?page=1&pageSize=10",
      method: "GET",
      auth: "Bearer jwt-customer-61",
      body: null,
    },
    {
      url: "/api/v1/me/password",
      method: "POST",
      auth: "Bearer jwt-customer-61",
      body: { currentPassword: "old-password-123", newPassword: "new-password-456" },
    },
    {
      url: "/api/v1/me/sessions/revoke",
      method: "POST",
      auth: "Bearer jwt-customer-61",
      body: null,
    },
  ]);
});

test("changeMyPassword does not trigger 401 refresh or replay when server returns INVALID_CREDENTIALS", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
    setAccessToken(null);
  });

  setAccessToken("jwt-valid-access-token");
  let passwordCalls = 0;
  let refreshCalls = 0;
  globalThis.fetch = async (url) => {
    if (url.endsWith("/auth/refresh")) {
      refreshCalls += 1;
      return new Response(JSON.stringify({ accessToken: "unexpected-rotated-jwt" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url.endsWith("/me/password")) {
      passwordCalls += 1;
      return new Response(
        JSON.stringify({
          error: { code: "INVALID_CREDENTIALS", message: "Current password is incorrect." },
        }),
        { status: 401, headers: { "Content-Type": "application/json" } },
      );
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  await assert.rejects(
    () =>
      changeMyPassword({
        currentPassword: "wrong-password",
        newPassword: "new-valid-password-123",
      }),
    (err) => err.status === 401 && err.code === "INVALID_CREDENTIALS",
  );
  assert.equal(passwordCalls, 1);
  assert.equal(refreshCalls, 0);
  assert.equal(getAccessToken(), "jwt-valid-access-token");
});
