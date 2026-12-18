import assert from "node:assert/strict";
import test from "node:test";
import {
  createSeatHold,
  generateIdempotencyKey,
  parseRetryAfterSeconds,
} from "../src/lib/api.js";
import {
  buildHoldIntentSignature,
  findSingleSeatGapViolations,
  formatRemainingCountdown,
  getSeatTypeSummary,
  groupSeatsByRow,
  reconcileSelectionWithSeatMap,
  resolveSeatToggle,
  shouldAcceptIncomingSeatMap,
} from "../src/lib/seat-booking.js";
import { isUuid } from "../src/lib/validation.js";
import {
  BOOKING_ACTIONS,
  bookingReducer,
  createInitialBookingState,
} from "../src/state/booking-store.js";

const SHOWTIME_ID = "5db5b71b-e7bd-4708-a970-000000000020";
const PAIR_ID = "5db5b71b-e7bd-4708-a970-000000000005";

function makeSeat(idSuffix, row, number, overrides = {}) {
  return {
    id: `5db5b71b-e7bd-4708-a970-${String(idSuffix).padStart(12, "0")}`,
    row,
    number,
    type: "standard",
    pairId: null,
    status: "available",
    price: 80_000,
    ...overrides,
  };
}

const DEMO_SEATS = [
  makeSeat(10, "A", 1, { type: "standard", price: 80_000 }),
  makeSeat(11, "A", 2, { type: "vip", price: 95_000 }),
  makeSeat(12, "B", 1, { type: "couple", pairId: PAIR_ID, price: 110_000 }),
  makeSeat(13, "B", 2, { type: "couple", pairId: PAIR_ID, price: 110_000 }),
  ...Array.from({ length: 8 }, (_, idx) =>
    makeSeat(70 + idx, "C", idx + 1, { type: "standard", price: 80_000 }),
  ),
];

test("resets the in-memory booking and guest credentials when the auth identity changes", () => {
  const held = bookingReducer(createInitialBookingState(SHOWTIME_ID), {
    type: BOOKING_ACTIONS.HOLD_SUCCEEDED,
    booking: { id: "booking-private", showtimeId: SHOWTIME_ID },
    guestToken: "guest-token-private",
    seatLabels: ["A1"],
  });
  assert.equal(held.activeHold.guestToken, "guest-token-private");
  assert.deepEqual(bookingReducer(held, { type: BOOKING_ACTIONS.RESET }), createInitialBookingState());
});

test("groupSeatsByRow sorts rows/seats naturally, marks aisles and couple pairs", () => {
  const unordered = [
    makeSeat(3, "B", 4),
    makeSeat(1, "B", 1, { type: "couple", pairId: PAIR_ID }),
    makeSeat(2, "B", 2, { type: "couple", pairId: PAIR_ID }),
    makeSeat(4, "A", 2),
    makeSeat(5, "A", 1),
  ];

  const grouped = groupSeatsByRow(unordered);
  assert.deepEqual(
    grouped.map((r) => r.row),
    ["A", "B"],
  );
  assert.deepEqual(
    grouped[0].seats.map((s) => s.number),
    [1, 2],
  );
  assert.equal(grouped[1].items[0].pairPosition, "start");
  assert.equal(grouped[1].items[1].pairPosition, "end");
  assert.equal(grouped[1].items[2].aisleBefore, true);
});

test("getSeatTypeSummary aggregates prices dynamically from API seats", () => {
  const summary = getSeatTypeSummary(DEMO_SEATS);
  assert.deepEqual(
    summary.map((item) => [item.type, item.minPrice, item.maxPrice]),
    [
      ["standard", 80_000, 80_000],
      ["vip", 95_000, 95_000],
      ["couple", 110_000, 110_000],
    ],
  );
});

test("resolveSeatToggle selects and deselects single seats and couples atomically", () => {
  const a1 = DEMO_SEATS[0].id;
  const b1 = DEMO_SEATS[2].id;
  const b2 = DEMO_SEATS[3].id;

  const step1 = resolveSeatToggle({
    seats: DEMO_SEATS,
    selectedSeatIds: [],
    targetSeatId: a1,
  });
  assert.equal(step1.changed, true);
  assert.deepEqual(step1.selectedSeatIds, [a1]);

  // Chọn 1 bên ghế đôi tự động chọn đủ cả hai ghế cùng pairId
  const step2 = resolveSeatToggle({
    seats: DEMO_SEATS,
    selectedSeatIds: step1.selectedSeatIds,
    targetSeatId: b1,
  });
  assert.equal(step2.changed, true);
  assert.deepEqual(step2.selectedSeatIds, [a1, b1, b2]);

  // Bỏ chọn ghế còn lại của cặp đôi sẽ bỏ cả cặp
  const step3 = resolveSeatToggle({
    seats: DEMO_SEATS,
    selectedSeatIds: step2.selectedSeatIds,
    targetSeatId: b2,
  });
  assert.equal(step3.changed, true);
  assert.deepEqual(step3.selectedSeatIds, [a1]);
});

test("resolveSeatToggle rejects unavailable seats and enforces max 8 seats", () => {
  const seats = [
    makeSeat(1, "A", 1, { status: "held" }),
    makeSeat(2, "A", 2, { status: "booked" }),
    makeSeat(3, "A", 3, { status: "unavailable" }),
    makeSeat(4, "B", 1, { type: "couple", pairId: PAIR_ID, status: "available" }),
    makeSeat(5, "B", 2, { type: "couple", pairId: PAIR_ID, status: "held" }),
    ...Array.from({ length: 9 }, (_, i) => makeSeat(10 + i, "C", i + 1)),
  ];

  for (const idx of [0, 1, 2, 3]) {
    const attempt = resolveSeatToggle({
      seats,
      selectedSeatIds: [],
      targetSeatId: seats[idx].id,
    });
    assert.equal(attempt.changed, false);
    assert.equal(attempt.reason, "UNAVAILABLE");
  }

  let selected = [];
  for (let i = 0; i < 8; i += 1) {
    const res = resolveSeatToggle({
      seats,
      selectedSeatIds: selected,
      targetSeatId: seats[5 + i].id,
    });
    assert.equal(res.changed, true);
    selected = res.selectedSeatIds;
  }
  assert.equal(selected.length, 8);

  const ninthAttempt = resolveSeatToggle({
    seats,
    selectedSeatIds: selected,
    targetSeatId: seats[13].id,
  });
  assert.equal(ninthAttempt.changed, false);
  assert.equal(ninthAttempt.reason, "MAX_SEATS_EXCEEDED");
});

test("findSingleSeatGapViolations follows contract rules and 2-seat segment exception", () => {
  // Hàng A chỉ có 2 ghế (A1, A2): chọn 1 ghế được phép theo ngoại lệ hợp đồng.
  assert.deepEqual(
    findSingleSeatGapViolations(DEMO_SEATS, [DEMO_SEATS[1].id]),
    [],
  );

  // Hàng C có 8 ghế liên tiếp (C1..C8): chọn C2 để lẻ C1 ở đầu hàng -> vi phạm.
  const c1 = DEMO_SEATS[4];
  const c2 = DEMO_SEATS[5];
  const c3 = DEMO_SEATS[6];
  const c4 = DEMO_SEATS[7];

  assert.deepEqual(
    findSingleSeatGapViolations(DEMO_SEATS, [c2.id]).map((s) => s.id),
    [c1.id],
  );

  // Chọn C1 và C2 liền kề ở biên -> hợp lệ.
  assert.deepEqual(
    findSingleSeatGapViolations(DEMO_SEATS, [c1.id, c2.id]),
    [],
  );

  // Chọn C1 và C3 để kẹp C2 ở giữa -> vi phạm tại C2.
  assert.deepEqual(
    findSingleSeatGapViolations(DEMO_SEATS, [c1.id, c3.id]).map((s) => s.id),
    [c2.id],
  );

  // Chọn C1 và C4 chừa 2 ghế trống (C2, C3) -> hợp lệ.
  assert.deepEqual(
    findSingleSeatGapViolations(DEMO_SEATS, [c1.id, c4.id]),
    [],
  );
});

test("reconcileSelectionWithSeatMap keeps valid selections and prunes taken seats", () => {
  const a1 = DEMO_SEATS[0].id;
  const a2 = DEMO_SEATS[1].id;
  const updatedSeats = DEMO_SEATS.map((seat) =>
    seat.id === a1 ? { ...seat, status: "held" } : seat,
  );

  const reconciled = reconcileSelectionWithSeatMap({
    seats: updatedSeats,
    selectedSeatIds: [a1, a2],
  });

  assert.deepEqual(reconciled.validSeatIds, [a2]);
  assert.deepEqual(
    reconciled.removedSeats.map((item) => item.code),
    ["A1"],
  );
});

test("shouldAcceptIncomingSeatMap blocks stale lower-version polling snapshots", () => {
  const newer = {
    showtimeId: SHOWTIME_ID,
    version: 5,
    updatedAt: "2026-12-20T12:00:10Z",
    seats: [],
  };
  const stale = {
    showtimeId: SHOWTIME_ID,
    version: 4,
    updatedAt: "2026-12-20T12:00:05Z",
    seats: [],
  };
  const next = {
    showtimeId: SHOWTIME_ID,
    version: 6,
    updatedAt: "2026-12-20T12:00:15Z",
    seats: [],
  };

  assert.equal(shouldAcceptIncomingSeatMap(newer, stale), false);
  assert.equal(shouldAcceptIncomingSeatMap(newer, next), true);
});

test("formatRemainingCountdown handles future, expired and null expiresAt", () => {
  const now = Date.parse("2026-12-20T12:00:00Z");
  assert.equal(formatRemainingCountdown(null, now), null);

  const active = formatRemainingCountdown("2026-12-20T12:04:59Z", now);
  assert.deepEqual(active, {
    expired: false,
    remainingSeconds: 299,
    formatted: "04:59",
  });

  const expired = formatRemainingCountdown("2026-12-20T11:59:59Z", now);
  assert.deepEqual(expired, {
    expired: true,
    remainingSeconds: 0,
    formatted: "00:00",
  });
});

test("bookingReducer manages selection, polling sync, in-memory guestToken and 409 conflict", () => {
  const a1 = DEMO_SEATS[0].id;
  const a2 = DEMO_SEATS[1].id;

  let state = createInitialBookingState();
  state = bookingReducer(state, {
    type: BOOKING_ACTIONS.SET_SHOWTIME,
    showtimeId: SHOWTIME_ID,
  });

  state = bookingReducer(state, {
    type: BOOKING_ACTIONS.TOGGLE_SEAT,
    seats: DEMO_SEATS,
    seatId: a1,
  });
  state = bookingReducer(state, {
    type: BOOKING_ACTIONS.TOGGLE_SEAT,
    seats: DEMO_SEATS,
    seatId: a2,
  });
  assert.deepEqual(state.selectedSeatIds, [a1, a2]);

  // Polling trả về dữ liệu mới nhưng ghế đang chọn vẫn available -> giữ nguyên tham chiếu state
  const afterCleanPoll = bookingReducer(state, {
    type: BOOKING_ACTIONS.SYNC_SEAT_MAP,
    seats: DEMO_SEATS,
  });
  assert.equal(afterCleanPoll, state);

  // Gửi hold gặp lỗi 503 tạm thời -> giữ nguyên pendingIntent để retry cùng Idempotency-Key
  const key = generateIdempotencyKey();
  assert.equal(isUuid(key), true);
  const sig = buildHoldIntentSignature(SHOWTIME_ID, state.selectedSeatIds);

  state = bookingReducer(state, {
    type: BOOKING_ACTIONS.HOLD_STARTED,
    signature: sig,
    idempotencyKey: key,
  });
  assert.equal(state.isSubmittingHold, true);

  state = bookingReducer(state, {
    type: BOOKING_ACTIONS.HOLD_FAILED,
    clearIntent: false,
    errorInfo: { status: 503, code: "SERVICE_UNAVAILABLE", title: "Tạm bận", message: "Thử lại" },
  });
  assert.equal(state.pendingIntent?.idempotencyKey, key);

  // Khi 409 Conflict và A1 vừa bị giữ -> xóa intent cũ, loại A1, giữ lại A2
  const refreshedAfter409 = DEMO_SEATS.map((s) =>
    s.id === a1 ? { ...s, status: "booked" } : s,
  );
  state = bookingReducer(state, {
    type: BOOKING_ACTIONS.HOLD_FAILED,
    clearIntent: true,
    seats: refreshedAfter409,
    errorInfo: { status: 409, code: "SEAT_UNAVAILABLE", title: "Xung đột", message: "Đã có người chọn" },
  });
  assert.equal(state.pendingIntent, null);
  assert.deepEqual(state.selectedSeatIds, [a2]);
  assert.deepEqual(state.holdError.removedSeatCodes, ["A1"]);

  // Giữ ghế thành công -> lưu booking & guestToken trong bộ nhớ
  state = bookingReducer(state, {
    type: BOOKING_ACTIONS.HOLD_SUCCEEDED,
    booking: {
      id: "8b04a1bc-af8f-4f20-86c4-542c4f910004",
      bookingCode: "CNM8A24B",
      showtimeId: SHOWTIME_ID,
      status: "held",
      seatIds: [a2],
      combos: [],
      total: 95_000,
      currency: "VND",
      expiresAt: "2026-12-20T12:05:00Z",
      canCancel: true,
      createdAt: "2026-12-20T12:00:00Z",
    },
    guestToken: "opaque-guest-token",
    seatLabels: ["A2"],
  });
  assert.equal(state.activeHold.booking.bookingCode, "CNM8A24B");
  assert.equal(state.activeHold.guestToken, "opaque-guest-token");
  assert.deepEqual(state.selectedSeatIds, []);
});

test("createSeatHold retries 503 with identical Idempotency-Key and does not retry 409", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const recordedCalls = [];
  let callIndex = 0;

  globalThis.fetch = async (url, init) => {
    callIndex += 1;
    recordedCalls.push({
      url,
      headers: init.headers,
      body: init.body,
    });

    if (callIndex === 1) {
      return new Response(
        JSON.stringify({
          error: { code: "SERVICE_UNAVAILABLE", message: "Temporary outage" },
          requestId: "req-503",
        }),
        { status: 503, headers: { "Content-Type": "application/json" } },
      );
    }

    return new Response(
      JSON.stringify({
        booking: {
          id: "8b04a1bc-af8f-4f20-86c4-542c4f910004",
          bookingCode: "CNM8A24B",
          showtimeId: SHOWTIME_ID,
          status: "held",
          seatIds: [DEMO_SEATS[0].id],
          combos: [],
          total: 80_000,
          currency: "VND",
          expiresAt: "2026-12-20T12:05:00Z",
          canCancel: true,
          createdAt: "2026-12-20T12:00:00Z",
        },
        guestToken: "opaque-demo-token",
      }),
      { status: 201, headers: { "Content-Type": "application/json" } },
    );
  };

  const key = generateIdempotencyKey();
  const res = await createSeatHold(
    {
      showtimeId: SHOWTIME_ID,
      seatIds: [DEMO_SEATS[0].id],
      idempotencyKey: key,
    },
    { retryDelayMs: 1 },
  );

  assert.equal(res.booking.bookingCode, "CNM8A24B");
  assert.equal(recordedCalls.length, 2);
  assert.equal(recordedCalls[0].headers["Idempotency-Key"], key);
  assert.equal(recordedCalls[1].headers["Idempotency-Key"], key);
  assert.equal(recordedCalls[0].headers.Authorization, undefined);
  assert.equal(recordedCalls[0].body, recordedCalls[1].body);

  // Kiểm tra 409 không retry
  let conflictCalls = 0;
  globalThis.fetch = async () => {
    conflictCalls += 1;
    return new Response(
      JSON.stringify({
        error: { code: "SEAT_UNAVAILABLE", message: "Taken" },
        requestId: "req-409",
      }),
      { status: 409, headers: { "Content-Type": "application/json" } },
    );
  };

  await assert.rejects(
    () =>
      createSeatHold(
        {
          showtimeId: SHOWTIME_ID,
          seatIds: [DEMO_SEATS[0].id],
          idempotencyKey: generateIdempotencyKey(),
        },
        { retryDelayMs: 1 },
      ),
    (err) => err.status === 409 && err.code === "SEAT_UNAVAILABLE",
  );
  assert.equal(conflictCalls, 1);
  assert.equal(parseRetryAfterSeconds("12"), 12);
});
