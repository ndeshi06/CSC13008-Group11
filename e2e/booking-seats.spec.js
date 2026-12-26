import { test, expect } from "@playwright/test";

const SHOWTIME_ID = "5db5b71b-e7bd-4708-a970-000000000020";
const PAIR_ID = "5db5b71b-e7bd-4708-a970-000000000005";

const SEAT_A1 = "5db5b71b-e7bd-4708-a970-000000000010";
const SEAT_A2 = "5db5b71b-e7bd-4708-a970-000000000011";
const SEAT_B1 = "5db5b71b-e7bd-4708-a970-000000000012";
const SEAT_B2 = "5db5b71b-e7bd-4708-a970-000000000013";

function buildDemoSeats() {
  return [
    {
      id: SEAT_A1,
      row: "A",
      number: 1,
      type: "standard",
      pairId: null,
      status: "available",
      price: 80_000,
    },
    {
      id: SEAT_A2,
      row: "A",
      number: 2,
      type: "vip",
      pairId: null,
      status: "available",
      price: 95_000,
    },
    {
      id: SEAT_B1,
      row: "B",
      number: 1,
      type: "couple",
      pairId: PAIR_ID,
      status: "available",
      price: 110_000,
    },
    {
      id: SEAT_B2,
      row: "B",
      number: 2,
      type: "couple",
      pairId: PAIR_ID,
      status: "available",
      price: 110_000,
    },
    ...Array.from({ length: 8 }, (_, idx) => {
      const number = idx + 1;
      let status = "available";
      if (number === 6) status = "held";
      if (number === 7) status = "booked";
      if (number === 8) status = "unavailable";
      return {
        id: `5db5b71b-e7bd-4708-a970-${String(70 + idx).padStart(12, "0")}`,
        row: "C",
        number,
        type: "standard",
        pairId: null,
        status,
        price: 80_000,
      };
    }),
  ];
}

function buildSeatMapPayload(seats = buildDemoSeats(), version = 1) {
  return {
    showtimeId: SHOWTIME_ID,
    cinemaId: "5db5b71b-e7bd-4708-a970-000000000002",
    version,
    updatedAt: "2026-12-20T12:00:00Z",
    seats,
  };
}

test("scopes combos to the screening cinema and reuses the payment idempotency key after a 503", async ({ page }) => {
  const bookingId = "8b04a1bc-af8f-4f20-86c4-542c4f910004";
  const sessionId = "8b04a1bc-af8f-4f20-86c4-542c4f910005";
  const retrySessionId = "8b04a1bc-af8f-4f20-86c4-542c4f910006";
  const cinemaId = "5db5b71b-e7bd-4708-a970-000000000002";
  const comboRequests = [];
  const paymentKeys = [];
  let createAttempts = 0;
  let paymentStatus = "pending";

  await page.route(`**/api/v1/showtimes/${SHOWTIME_ID}/seats`, (route) => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify(buildSeatMapPayload()),
  }));
  await page.route("**/api/v1/bookings/holds", (route) => route.fulfill({
    status: 201, contentType: "application/json", body: JSON.stringify({
      booking: { id: bookingId, bookingCode: "CINEMA8A24", showtimeId: SHOWTIME_ID, status: "held", seatIds: [SEAT_A1], combos: [], total: 80_000, currency: "VND", expiresAt: new Date(Date.now() + 300_000).toISOString(), canCancel: true, createdAt: new Date().toISOString() },
      guestToken: "e2e-guest-token",
    }),
  }));
  await page.route("**/api/v1/combos**", (route) => {
    const url = new URL(route.request().url());
    comboRequests.push(url.searchParams.get("cinemaId"));
    const data = url.searchParams.get("cinemaId") === cinemaId
      ? [{ id: "combo-cinema-one", name: "Combo rạp Một", description: "Dành cho rạp Một", price: 50_000 }]
      : [{ id: "combo-cinema-two", name: "Combo rạp Hai", description: "Dành cho rạp Hai", price: 60_000 }];
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data, pagination: { page: 1, pageSize: 50, total: 1 } }) });
  });
  await page.route(`**/api/v1/bookings/${bookingId}`, (route) => {
    if (route.request().method() === "PATCH") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: bookingId, bookingCode: "CINEMA8A24", showtimeId: SHOWTIME_ID, status: "pending_payment", seatIds: [SEAT_A1], total: 80_000, currency: "VND", expiresAt: new Date(Date.now() + 300_000).toISOString() }) });
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: bookingId, status: "pending_payment" }) });
  });
  await page.route(`**/api/v1/bookings/${bookingId}/payment-sessions`, (route) => {
    paymentKeys.push(route.request().headers()["idempotency-key"]);
    createAttempts += 1;
    if (createAttempts === 1) {
      // Core committed this pending session before its downstream call timed out.
      paymentStatus = "pending";
      return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: { code: "SERVICE_UNAVAILABLE", message: "Try again" } }) });
    }
    const currentSessionId = createAttempts === 3 ? retrySessionId : sessionId;
    paymentStatus = "pending";
    return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ id: currentSessionId, status: "pending", amount: 80_000, currency: "VND" }) });
  });
  await page.route(`**/api/v1/bookings/${bookingId}/payment-sessions/*`, (route) => {
    const path = new URL(route.request().url()).pathname;
    const id = path.split("/").at(-1);
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id, status: paymentStatus, amount: 80_000, currency: "VND" }) });
  });

  await page.goto(`/booking/${SHOWTIME_ID}/seats`);
  await page.getByRole("button", { name: /^Ghế A1,/ }).click();
  await page.getByRole("button", { name: "Giữ ghế (1)" }).click();
  await page.getByRole("link", { name: /Tiếp tục chọn bắp nước/i }).click();
  await expect(page.getByRole("heading", { name: "Combo rạp Một" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Combo rạp Hai" })).toHaveCount(0);
  expect(comboRequests).toEqual([cinemaId]);
  await page.getByRole("button", { name: /Bỏ qua & nhập thông tin/i }).click();
  await page.getByLabel("Họ và tên").fill("Test Customer");
  await page.getByLabel("Email nhận vé").fill("customer@example.test");
  await page.getByLabel("Số điện thoại").fill("0900000000");
  await page.getByRole("button", { name: "Xác nhận thông tin & sang thanh toán" }).click();
  await page.getByRole("button", { name: "Tạo phiên thanh toán" }).click();
  await expect(page.getByRole("alert").first()).toContainText("Hệ thống đang tạm gián đoạn");
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Thanh toán", exact: true })).toBeVisible();
  const storedPaymentAttempt = await page.evaluate(() => {
    const key = Array.from({ length: window.sessionStorage.length }, (_, index) => window.sessionStorage.key(index))
      .find((item) => item?.startsWith("cinema:payment-idempotency:"));
    return key ? window.sessionStorage.getItem(key) : null;
  });
  expect(storedPaymentAttempt).toContain(paymentKeys[0]);
  expect(storedPaymentAttempt).not.toContain("e2e-guest-token");

  await page.getByRole("button", { name: "Tạo phiên thanh toán" }).click();
  await expect(page.getByRole("heading", { name: "Theo dõi & xác nhận thanh toán" })).toBeVisible();
  await expect(page.getByText("Đang chờ thanh toán", { exact: true }).first()).toBeVisible();

  expect(paymentKeys).toHaveLength(2);
  expect(paymentKeys[0]).toMatch(/^[0-9a-f-]{36}$/i);
  expect(paymentKeys[1]).toBe(paymentKeys[0]);

  // Phiên vẫn pending nên không được tạo thêm phiên thanh toán.
  await expect(
    page.getByRole("button", { name: "Tạo phiên thanh toán mới" }),
  ).toHaveCount(0);

  expect(paymentKeys).toHaveLength(2);
  expect(paymentKeys[0]).toMatch(/^[0-9a-f-]{36}$/i);
  expect(paymentKeys[1]).toBe(paymentKeys[0]);
});

test("renders API seat statuses, toggles multiple & couple seats, blocks unavailable seats and holds with Idempotency-Key", async ({
  page,
}) => {
  let seatsState = buildDemoSeats();
  let version = 1;
  const holdRequests = [];

  await page.route(`**/api/v1/showtimes/${SHOWTIME_ID}/seats`, async (route) => {
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(buildSeatMapPayload(seatsState, version)),
    });
  });

  await page.route("**/api/v1/bookings/holds", async (route) => {
    const req = route.request();
    const headers = req.headers();
    const body = JSON.parse(req.postData() || "{}");
    holdRequests.push({ headers, body });

    version += 1;
    seatsState = seatsState.map((seat) =>
      body.seatIds.includes(seat.id) ? { ...seat, status: "held" } : seat,
    );

    const expiresAt = new Date(Date.now() + 5 * 60_000).toISOString();
    return route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        booking: {
          id: "8b04a1bc-af8f-4f20-86c4-542c4f910004",
          bookingCode: "CNM8A24B",
          showtimeId: SHOWTIME_ID,
          status: "held",
          seatIds: body.seatIds,
          combos: [],
          total: 315_000,
          currency: "VND",
          expiresAt,
          canCancel: true,
          createdAt: new Date().toISOString(),
        },
        guestToken: "secret-guest-token-demo",
      }),
    });
  });

  await page.route("**/api/v1/combos**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: [],
        pagination: { page: 1, pageSize: 50, total: 0 },
      }),
    }),
  );

  await page.goto(`/booking/${SHOWTIME_ID}/seats`);

  await expect(
    page.getByRole("heading", { level: 1, name: "Chọn ghế" }),
  ).toBeVisible();
  await expect(page.getByText(/Còn trống\s*9\s*\/\s*12\s*ghế/i)).toBeVisible();

  // Ghế không khả dụng (held, booked, unavailable) bị vô hiệu hóa
  await expect(page.getByRole("button", { name: /Ghế C6,.*Đang được giữ/i })).toBeDisabled();
  await expect(page.getByRole("button", { name: /Ghế C7,.*Đã đặt/i })).toBeDisabled();
  await expect(page.getByRole("button", { name: /Ghế C8,.*Không khả dụng/i })).toBeDisabled();

  // Chọn ghế VIP A2 và cặp ghế đôi B1-B2
  const seatA2 = page.getByRole("button", { name: /^Ghế A2,/i });
  const seatB1 = page.getByRole("button", { name: /^Ghế B1\b/i });
  const seatB2 = page.getByRole("button", { name: /^Ghế B2\b/i });

  await seatA2.click();
  await expect(seatA2).toHaveAttribute("aria-pressed", "true");

  await seatB1.click();
  await expect(seatB1).toHaveAttribute("aria-pressed", "true");
  await expect(seatB2).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("3 / 8 ghế")).toBeVisible();

  // Bỏ chọn rồi chọn lại để xác nhận toggle hai chiều
  await seatA2.click();
  await expect(seatA2).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByText("2 / 8 ghế")).toBeVisible();
  await seatA2.click();
  await expect(page.getByText("3 / 8 ghế")).toBeVisible();

  // Gửi yêu cầu giữ ghế
  await page.getByRole("button", { name: "Giữ ghế (3)" }).click();

  await expect(
    page.getByRole("heading", { level: 2, name: "Giữ ghế thành công" }),
  ).toBeVisible();
  await expect(page.getByText("CNM8A24B")).toBeVisible();
  await expect(page.getByText("315.000 ₫", { exact: true })).toBeVisible();
  await expect(page.locator(".booking-step-item.is-current a")).toHaveCSS("background-color", "rgb(229, 9, 20)");
  await expect(page.getByLabel(/Thời gian giữ ghế còn lại/i)).toBeVisible();

  // Kiểm tra contract header & body
  expect(holdRequests).toHaveLength(1);
  expect(holdRequests[0].headers["idempotency-key"]).toMatch(
    /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i,
  );
  expect(holdRequests[0].headers.authorization).toBeUndefined();
  expect(holdRequests[0].body).toEqual({
    showtimeId: SHOWTIME_ID,
    seatIds: [SEAT_A2, SEAT_B1, SEAT_B2],
  });

  // Đảm bảo guestToken không bị lưu vào URL, localStorage hay sessionStorage
  expect(page.url()).not.toContain("secret-guest-token-demo");
  const storageSnapshot = await page.evaluate(() => ({
    local: JSON.stringify(window.localStorage),
    session: JSON.stringify(window.sessionStorage),
  }));
  expect(storageSnapshot.local).not.toContain("secret-guest-token-demo");
  expect(storageSnapshot.session).not.toContain("secret-guest-token-demo");

  // Chuyển sang bước 2 rồi quay lại bước 1 vẫn giữ được trạng thái activeHold trong bộ nhớ
  await page.getByRole("link", { name: /Tiếp tục chọn bắp nước/i }).click();
  await expect(page).toHaveURL(`/booking/${SHOWTIME_ID}/combos`);
  await page.getByRole("link", { name: "Quay lại chọn ghế" }).first().click();
  await expect(page.getByText("CNM8A24B")).toBeVisible();
});

test("handles 409 Conflict by refreshing seat map, pruning taken seat and succeeding on re-selection", async ({
  page,
}) => {
  let seatsState = buildDemoSeats();
  let version = 1;
  let holdAttempt = 0;
  const usedIdempotencyKeys = [];

  await page.route(`**/api/v1/showtimes/${SHOWTIME_ID}/seats`, async (route) => {
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(buildSeatMapPayload(seatsState, version)),
    });
  });

  await page.route("**/api/v1/bookings/holds", async (route) => {
    holdAttempt += 1;
    const req = route.request();
    usedIdempotencyKeys.push(req.headers()["idempotency-key"]);
    const body = JSON.parse(req.postData() || "{}");

    if (holdAttempt === 1) {
      // Giả lập A1 vừa bị người khác đặt trước đó vài mili-giây
      version = 2;
      seatsState = seatsState.map((seat) =>
        seat.id === SEAT_A1 ? { ...seat, status: "booked" } : seat,
      );
      return route.fulfill({
        status: 409,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            code: "SEAT_UNAVAILABLE",
            message: "Một hoặc nhiều ghế vừa được chọn.",
          },
          requestId: "req-conflict-409",
        }),
      });
    }

    version = 3;
    seatsState = seatsState.map((seat) =>
      body.seatIds.includes(seat.id) ? { ...seat, status: "held" } : seat,
    );
    return route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        booking: {
          id: "8b04a1bc-af8f-4f20-86c4-542c4f910099",
          bookingCode: "CNM99999",
          showtimeId: SHOWTIME_ID,
          status: "held",
          seatIds: body.seatIds,
          combos: [],
          total: 95_000,
          currency: "VND",
          expiresAt: null,
          canCancel: true,
          createdAt: "2026-12-20T12:00:00Z",
        },
        guestToken: "guest-token-after-409",
      }),
    });
  });

  await page.goto(`/booking/${SHOWTIME_ID}/seats`);

  await page.getByRole("button", { name: /Ghế A1,/i }).click();
  await page.getByRole("button", { name: /Ghế A2,/i }).click();
  await page.getByRole("button", { name: "Giữ ghế (2)" }).click();

  // Hiển thị thông báo xung đột 409 và sơ đồ ghế đã cập nhật A1 sang Đã đặt
  await expect(
    page.getByRole("heading", { level: 2, name: "Ghế vừa được khách khác chọn" }),
  ).toBeVisible();
  await expect(page.getByText(/req-conflict-409/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Ghế A1,.*Đã đặt/i })).toBeDisabled();

  // A2 vẫn còn trống nên không bị mất lựa chọn của người dùng
  await expect(page.getByRole("button", { name: /Ghế A2,/i })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("button", { name: "Giữ ghế (1)" })).toBeEnabled();

  // Gửi lại với lựa chọn mới dùng Idempotency-Key mới và thành công (kể cả khi expiresAt = null)
  await page.getByRole("button", { name: "Giữ ghế (1)" }).click();
  await expect(page.getByText("CNM99999")).toBeVisible();
  expect(usedIdempotencyKeys).toHaveLength(2);
  expect(usedIdempotencyKeys[0]).not.toEqual(usedIdempotencyKeys[1]);
});

test("polls seat status without overwriting user selection and stops polling when tab is hidden or route changes", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-12-20T12:00:00Z") });

  let requestCount = 0;
  let scenario = "initial";

  await page.route(`**/api/v1/showtimes/${SHOWTIME_ID}/seats`, async (route) => {
    requestCount += 1;

    if (scenario === "c5-held") {
      const updated = buildDemoSeats().map((seat) =>
        seat.row === "C" && seat.number === 5 ? { ...seat, status: "held" } : seat,
      );
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(buildSeatMapPayload(updated, 2)),
      });
    }

    if (scenario === "stale-v1") {
      // Bản tin trễ có version = 1 (< version = 2 đang lưu) không được phép ghi đè C5 về available
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(buildSeatMapPayload(buildDemoSeats(), 1)),
      });
    }

    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(buildSeatMapPayload(buildDemoSeats(), 1)),
    });
  });

  await page.route("**/api/v1/movies**", async (route) => {
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: [],
        pagination: { page: 1, pageSize: 12, total: 0 },
      }),
    });
  });

  await page.goto(`/booking/${SHOWTIME_ID}/seats`);
  const seatA1 = page.getByRole("button", { name: /^Ghế A1,/i });
  await expect(seatA1).toBeVisible();

  // Người dùng chọn ghế A1 trước khi kỳ polling 5 giây diễn ra
  await seatA1.click();
  await expect(seatA1).toHaveAttribute("aria-pressed", "true");

  // Kỳ polling tiếp theo: C5 chuyển sang held nhưng KHÔNG được ghi đè ghế A1 người dùng đang chọn
  const countBeforePoll = requestCount;
  scenario = "c5-held";
  await page.clock.runFor(5_200);
  await expect.poll(() => requestCount).toBeGreaterThan(countBeforePoll);
  await expect(page.getByRole("button", { name: /^Ghế C5,.*Đang được giữ/i })).toBeDisabled();
  await expect(seatA1).toHaveAttribute("aria-pressed", "true");

  // Kỳ polling kế tiếp trả version cũ (1 < 2): không được ghi đè C5 về lại available
  const countBeforeStalePoll = requestCount;
  scenario = "stale-v1";
  await page.clock.runFor(5_200);
  await expect.poll(() => requestCount).toBeGreaterThan(countBeforeStalePoll);
  await expect(page.getByRole("button", { name: /^Ghế C5,.*Đang được giữ/i })).toBeDisabled();
  await expect(seatA1).toHaveAttribute("aria-pressed", "true");

  // Ẩn tab -> polling phải dừng hoàn toàn
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "hidden",
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(page.getByText("Tạm dừng đồng bộ (tab ẩn)")).toBeVisible();

  const countWhileHidden = requestCount;
  await page.clock.runFor(16_000);
  expect(requestCount).toBe(countWhileHidden);

  // Hiện lại tab -> đồng bộ lại, sau đó rời route -> polling dừng hoàn toàn
  scenario = "c5-held";
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "visible",
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(page.getByText(/Tự động đồng bộ mỗi 5 giây|Đang đồng bộ/)).toBeVisible();

  await page
    .getByRole("navigation", { name: "Điều hướng chính" })
    .getByRole("link", { name: "Phim", exact: true })
    .click();
  await expect(page).toHaveURL(/\/movies$/);

  const countAfterLeave = requestCount;
  await page.clock.runFor(16_000);
  expect(requestCount).toBe(countAfterLeave);
});

test("supports keyboard arrow navigation and handles invalid UUID, empty, 404 and 500 error recovery", async ({
  page,
}) => {
  const apiCalls = [];
  page.on("request", (req) => {
    if (req.url().includes("/api/v1/showtimes/")) {
      apiCalls.push(req.url());
    }
  });

  // 1. Invalid UUID không gọi API
  await page.goto("/booking/not-a-valid-uuid/seats");
  await expect(
    page.getByRole("heading", { level: 2, name: "Mã suất chiếu không hợp lệ" }),
  ).toBeVisible();
  expect(apiCalls).toEqual([]);

  // 2. 404 Not Found
  const missingId = "00000000-0000-0000-0000-000000000000";
  await page.route(`**/api/v1/showtimes/${missingId}/seats`, (route) =>
    route.fulfill({
      status: 404,
      contentType: "application/json",
      body: JSON.stringify({
        error: { code: "NOT_FOUND", message: "Showtime not found." },
        requestId: "req-404-seat",
      }),
    }),
  );
  await page.goto(`/booking/${missingId}/seats`);
  await expect(
    page.getByRole("heading", { level: 2, name: "Không tìm thấy suất chiếu" }),
  ).toBeVisible();

  // 3. 500 error rồi bấm Thử lại thành công, sau đó kiểm tra empty state & keyboard navigation
  const emptyShowtimeId = "5db5b71b-e7bd-4708-a970-000000000029";
  await page.route(`**/api/v1/showtimes/${emptyShowtimeId}/seats`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        showtimeId: emptyShowtimeId,
        version: 1,
        updatedAt: "2026-12-20T12:00:00Z",
        seats: [],
      }),
    }),
  );
  await page.goto(`/booking/${emptyShowtimeId}/seats`);
  await expect(
    page.getByRole("heading", {
      level: 2,
      name: "Chưa có sơ đồ ghế cho suất chiếu này",
    }),
  ).toBeVisible();

  let shouldFail = true;
  await page.route(`**/api/v1/showtimes/${SHOWTIME_ID}/seats`, (route) => {
    if (shouldFail) {
      return route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({
          error: { code: "INTERNAL_ERROR", message: "Server error" },
          requestId: "req-500-seat",
        }),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(buildSeatMapPayload()),
    });
  });

  await page.goto(`/booking/${SHOWTIME_ID}/seats`);
  await expect(
    page.getByRole("heading", { level: 2, name: "Không thể tải sơ đồ ghế" }),
  ).toBeVisible();

  shouldFail = false;
  await page.getByRole("button", { name: /Thử lại/i }).click();

  const seatC1 = page.getByRole("button", { name: /Ghế C1,/i });
  const seatC2 = page.getByRole("button", { name: /Ghế C2,/i });
  await expect(seatC1).toBeVisible();

  // Điều hướng bằng bàn phím: focus C1 -> ArrowRight sang C2 -> Space để chọn -> cảnh báo ghế lẻ C1
  await seatC1.focus();
  await expect(seatC1).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(seatC2).toBeFocused();
  await page.keyboard.press("Space");
  await expect(seatC2).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(/để trống 1 ghế lẻ/i)).toBeVisible();
});

test("prevents duplicate hold on double submit while in flight and reuses Idempotency-Key on retry", async ({
  page,
}) => {
  const holdCalls = [];
  let releaseFirstRequest;
  const firstRequestGate = new Promise((resolve) => {
    releaseFirstRequest = resolve;
  });

  await page.route(`**/api/v1/showtimes/${SHOWTIME_ID}/seats`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(buildSeatMapPayload()),
    }),
  );

  await page.route("**/api/v1/bookings/holds", async (route) => {
    const req = route.request();
    const callNumber = holdCalls.length + 1;
    holdCalls.push({
      idempotencyKey: req.headers()["idempotency-key"],
      body: JSON.parse(req.postData() || "{}"),
    });

    // Giữ request đầu tiên đang bay để kiểm tra chặn bấm đúp trên nút Giữ ghế
    if (callNumber === 1) {
      await firstRequestGate;
    }

    // Lần bấm đầu (gồm 1 lần chính + 2 lần tự retry = 3 request) trả 503 tạm thời
    if (callNumber <= 3) {
      return route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          error: { code: "SERVICE_UNAVAILABLE", message: "Service busy" },
          requestId: `req-503-${callNumber}`,
        }),
      });
    }

    // Lần bấm thứ 2 của người dùng thành công với đúng Idempotency-Key cũ
    return route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        booking: {
          id: "8b04a1bc-af8f-4f20-86c4-542c4f910055",
          bookingCode: "CNM2ND01",
          showtimeId: SHOWTIME_ID,
          status: "held",
          seatIds: [SEAT_A1],
          combos: [],
          total: 80_000,
          currency: "VND",
          expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
          canCancel: true,
          createdAt: new Date().toISOString(),
        },
        guestToken: "guest-token-double-submit",
      }),
    });
  });

  await page.goto(`/booking/${SHOWTIME_ID}/seats`);
  await page.getByRole("button", { name: /^Ghế A1,/i }).click();

  const submitBtn = page.getByRole("button", { name: "Giữ ghế (1)" });
  await submitBtn.click();

  // Lớp 1: Ngay khi request đầu đang bay, nút bị disable thành "Đang giữ ghế…"
  const loadingBtn = page.getByRole("button", { name: "Đang giữ ghế…" });
  await expect(loadingBtn).toBeDisabled();
  await loadingBtn.click({ force: true });
  expect(holdCalls).toHaveLength(1);

  // Mở cổng cho lần bấm 1 kết thúc với 503 sau khi đã tự retry tối đa 2 lần
  releaseFirstRequest();
  await expect(
    page.getByRole("heading", { level: 2, name: "Không thể hoàn tất yêu cầu" }),
  ).toBeVisible();
  expect(holdCalls).toHaveLength(3);

  // Lớp 2: Người dùng bấm submit lần 2 cho cùng ghế A1 -> tái dùng đúng Idempotency-Key UUID cũ
  await expect(submitBtn).toBeEnabled();
  await submitBtn.click();

  await expect(page.getByText("CNM2ND01")).toBeVisible();
  expect(holdCalls).toHaveLength(4);
  const uniqueKeys = new Set(holdCalls.map((call) => call.idempotencyKey));
  expect(uniqueKeys.size).toBe(1);
});

for (const width of [360, 768, 1280]) {
  test(`wide auditorium seat map layout has no horizontal overflow at ${width}px`, async ({
    page,
  }) => {
    const wideSeats = ["A", "B", "C", "D"].flatMap((row, rIdx) =>
      Array.from({ length: 12 }, (_, idx) => ({
        id: `5db5b71b-e7bd-4708-a970-${String(200 + rIdx * 20 + idx).padStart(12, "0")}`,
        row,
        number: idx >= 6 ? idx + 2 : idx + 1, // chừa lối đi ở giữa
        type: rIdx >= 2 ? "vip" : "standard",
        pairId: null,
        status: idx === 10 ? "booked" : "available",
        price: rIdx >= 2 ? 105_000 : 85_000,
      })),
    );

    await page.route(`**/api/v1/showtimes/${SHOWTIME_ID}/seats`, (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(buildSeatMapPayload(wideSeats, 1)),
      }),
    );

    await page.setViewportSize({ width, height: 860 });
    await page.goto(`/booking/${SHOWTIME_ID}/seats`);
    await expect(
      page.getByRole("heading", { level: 1, name: "Chọn ghế" }),
    ).toBeVisible();

    await page.getByRole("button", { name: /^Ghế A1,/i }).click();
    await expect(page.getByRole("button", { name: "Giữ ghế (1)" })).toBeVisible();

    const noDocumentOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    );
    expect(noDocumentOverflow).toBe(true);
  });
}

const HELD_BOOKING_ID = "8b04a1bc-af8f-4f20-86c4-542c4f910004";
const SHOWTIME = {
  id: SHOWTIME_ID,
  movieId: "5db5b71b-e7bd-4708-a970-000000000001",
  movieTitle: "Chuyến tàu đêm",
  posterUrl: null,
  ageRating: "T13",
  cinemaId: "5db5b71b-e7bd-4708-a970-000000000002",
  cinemaName: "CINEMA Quận 1",
  city: "TP.HCM",
  roomId: "5db5b71b-e7bd-4708-a970-000000000003",
  roomName: "Phòng 1",
  startsAt: "2026-12-30T12:30:00.000Z",
  endsAt: "2026-12-30T14:30:00.000Z",
  format: "2D",
};

function buildHeldBooking(overrides = {}) {
  return {
    id: HELD_BOOKING_ID,
    bookingCode: "CNM8A24B",
    showtimeId: SHOWTIME_ID,
    status: "held",
    seatIds: [SEAT_A1, SEAT_A2],
    combos: [],
    total: 175_000,
    currency: "VND",
    expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
    canCancel: true,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

const json = (route, status, body) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

test("opening a seat link directly shows the screening, and reselecting releases the held seats on the server", async ({
  page,
}) => {
  let heldIds = [];
  const cancelRequests = [];
  let cancelFails = true;
  await page.route(`**/api/v1/showtimes/${SHOWTIME_ID}/seats`, (route) =>
    json(route, 200, {
      ...buildSeatMapPayload(
        buildDemoSeats().map((seat) =>
          heldIds.includes(seat.id) ? { ...seat, status: "held" } : seat,
        ),
        1 + heldIds.length + cancelRequests.length * 10,
      ),
      showtime: SHOWTIME,
    }),
  );
  await page.route("**/api/v1/bookings/holds", (route) => {
    heldIds = [SEAT_A1, SEAT_A2];
    return json(route, 201, { booking: buildHeldBooking(), guestToken: "release-guest-token" });
  });
  await page.route(`**/api/v1/bookings/${HELD_BOOKING_ID}/cancel`, (route) => {
    cancelRequests.push(route.request().headers());
    expect(route.request().postDataJSON()).toEqual({ onlyHold: true });
    if (cancelFails) {
      return json(route, 503, { code: "SERVICE_UNAVAILABLE", message: "down", details: [], requestId: "r1" });
    }
    heldIds = [];
    return json(route, 200, buildHeldBooking({ status: "cancelled", canCancel: false }));
  });

  await page.goto(`/booking/${SHOWTIME_ID}/seats`);
  await expect(page.getByText("Chuyến tàu đêm")).toBeVisible();
  await expect(page.getByText(/CINEMA Quận 1 · Phòng 1 · 2D/)).toBeVisible();
  await expect(page.getByText(/19:30/)).toBeVisible();
  await expect(page).toHaveTitle("Chọn ghế · CINEMA");

  await page.getByRole("button", { name: /^Ghế A1,/ }).click();
  await page.getByRole("button", { name: /^Ghế A2,/ }).click();
  await page.getByRole("button", { name: "Giữ ghế (2)" }).click();
  await expect(page.getByRole("heading", { name: "Giữ ghế thành công" })).toBeVisible();

  // Server lỗi: vẫn giữ đơn, không giả vờ đã trả ghế.
  await page.getByRole("button", { name: "Chọn lại ghế khác" }).click();
  await expect(page.getByRole("heading", { name: "Chưa trả được ghế" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Giữ ghế thành công" })).toBeVisible();

  cancelFails = false;
  await page.getByRole("button", { name: "Chọn lại ghế khác" }).click();
  await expect(page.getByRole("button", { name: /^Ghế A1,/ })).toBeEnabled();
  await expect(page.getByRole("button", { name: /^Ghế A2,/ })).toBeEnabled();
  expect(cancelRequests.at(-1).authorization).toBe("Bearer release-guest-token");
  expect(new Set(cancelRequests.map((headers) => headers["idempotency-key"])).size).toBe(1);
});

test("a signed-in customer gets the active hold back after a reload", async ({ page }) => {
  await page.route("**/api/v1/auth/refresh", (route) =>
    json(route, 200, {
      accessToken: "customer-token",
      expiresIn: 900,
      user: {
        id: "5db5b71b-e7bd-4708-a970-000000000099",
        fullName: "Test Customer",
        email: "customer@example.test",
        role: "customer",
        emailVerified: true,
        cinemaId: null,
        isActive: true,
      },
    }),
  );
  await page.route("**/api/v1/combos**", (route) =>
    json(route, 200, { data: [], pagination: { page: 1, pageSize: 50, total: 0 } }),
  );
  await page.route(`**/api/v1/showtimes/${SHOWTIME_ID}/seats`, (route) =>
    json(route, 200, { ...buildSeatMapPayload(), showtime: SHOWTIME }),
  );
  await page.route("**/api/v1/me/bookings**", (route) =>
    json(route, 200, {
      data: [buildHeldBooking({ showtime: SHOWTIME })],
      pagination: { page: 1, pageSize: 50, total: 1 },
    }),
  );

  await page.goto(`/booking/${SHOWTIME_ID}/combos`);
  await expect(page.getByText("A1, A2")).toBeVisible();
  await page.reload();
  await expect(page.getByText("A1, A2")).toBeVisible();
  await expect(page.getByText("Chuyến tàu đêm")).toBeVisible();
});

test("on a phone the seat map can be swiped and the hold button stays reachable", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const wideRow = Array.from({ length: 14 }, (_, index) => ({
    id: `5db5b71b-e7bd-4708-a970-${String(200 + index).padStart(12, "0")}`,
    row: "D",
    number: index + 1,
    type: "standard",
    pairId: null,
    status: "available",
    price: 80_000,
  }));
  await page.route(`**/api/v1/showtimes/${SHOWTIME_ID}/seats`, (route) =>
    json(route, 200, buildSeatMapPayload(wideRow)),
  );

  await page.goto(`/booking/${SHOWTIME_ID}/seats`);
  await expect(page.getByText("Vuốt ngang để xem hết các ghế")).toBeVisible();
  await page.getByRole("button", { name: /^Ghế D1,/ }).click();
  const quickBar = page.getByRole("region", { name: "Thao tác nhanh với ghế" });
  await expect(quickBar.getByRole("button", { name: "Giữ ghế" })).toBeInViewport();

  await page.getByRole("button", { name: /^Ghế D3,/ }).click();
  await expect(quickBar.getByText("Đang để lẻ ghế D2")).toBeVisible();
  await expect(quickBar.getByRole("button", { name: "Giữ ghế" })).toBeDisabled();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
});

test("releasing a hold that was just paid keeps the tickets and links to them", async ({ page }) => {
  let paid = false;
  await page.route(`**/api/v1/showtimes/${SHOWTIME_ID}/seats`, (route) =>
    json(route, 200, { ...buildSeatMapPayload(), showtime: SHOWTIME }),
  );
  await page.route("**/api/v1/bookings/holds", (route) =>
    json(route, 201, { booking: buildHeldBooking(), guestToken: "release-guest-token" }),
  );
  await page.route(`**/api/v1/bookings/${HELD_BOOKING_ID}`, (route) =>
    json(route, 200, buildHeldBooking({ status: paid ? "confirmed" : "held" })),
  );
  await page.route(`**/api/v1/bookings/${HELD_BOOKING_ID}/cancel`, (route) => {
    paid = true;
    return json(route, 409, {
      code: "BOOKING_ALREADY_CONFIRMED",
      message: "paid",
      details: [],
      requestId: "r2",
    });
  });

  await page.goto(`/booking/${SHOWTIME_ID}/seats`);
  await page.getByRole("button", { name: /^Ghế A1,/ }).click();
  await page.getByRole("button", { name: /^Ghế A2,/ }).click();
  await page.getByRole("button", { name: "Giữ ghế (2)" }).click();
  await page.getByRole("button", { name: "Chọn lại ghế khác" }).click();
  await expect(page.getByRole("heading", { name: "Đơn đã được thanh toán" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Xem vé của bạn" })).toHaveAttribute(
    "href",
    `/bookings/${HELD_BOOKING_ID}/success`,
  );
});
