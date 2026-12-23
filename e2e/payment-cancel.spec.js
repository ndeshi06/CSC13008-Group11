import { test, expect } from "@playwright/test";

const SHOWTIME = "5db5b71b-e7bd-4708-a970-000000000021";
const SEAT = "5db5b71b-e7bd-4708-a970-000000000010";
const BOOKING_ID = "8b04a1bc-af8f-4f20-86c4-542c4f910004";
const SESSION_IDS = [
  "8b04a1bc-af8f-4f20-86c4-542c4f910051",
  "8b04a1bc-af8f-4f20-86c4-542c4f910052",
];

async function openPendingPayment(page, { statusAfterCancel = "failed" } = {}) {
  const expiresAt = new Date(Date.now() + 5 * 60_000).toISOString();
  const calls = { create: 0, cancel: 0, poll: 0, returnCancel: [] };
  let status = "pending";
  calls.setStatus = (value) => {
    status = value;
  };
  const booking = {
    id: BOOKING_ID,
    bookingCode: "CNMCANCEL",
    showtimeId: SHOWTIME,
    status: "held",
    seatIds: [SEAT],
    combos: [],
    total: 80_000,
    currency: "VND",
    expiresAt,
    canCancel: true,
    createdAt: new Date().toISOString(),
  };
  const session = () => ({
    id: SESSION_IDS[calls.create - 1],
    bookingId: BOOKING_ID,
    status,
    amount: 80_000,
    currency: "VND",
    expiresAt,
    checkoutUrl: "https://pay-sandbox.sepay.vn/v1/checkout/init",
    checkoutFields: [{ name: "order_amount", value: "80000" }],
  });

  await page.context().route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname.replace("/api/v1", "");
    if (path === "/auth/refresh") {
      return route.fulfill({ status: 401, json: { error: { code: "UNAUTHENTICATED" } } });
    }
    if (path === `/showtimes/${SHOWTIME}/seats`) {
      return route.fulfill({
        json: {
          showtimeId: SHOWTIME,
          version: 1,
          updatedAt: new Date().toISOString(),
          seats: [{ id: SEAT, row: "A", number: 1, type: "standard", pairId: null, status: "available", price: 80_000 }],
        },
      });
    }
    if (path === "/bookings/holds") {
      return route.fulfill({ status: 201, json: { booking, guestToken: "gt-cancel-test" } });
    }
    if (path === `/bookings/${BOOKING_ID}`) return route.fulfill({ json: booking });
    if (path === `/bookings/${BOOKING_ID}/payment-sessions`) {
      calls.create += 1;
      status = "pending";
      return route.fulfill({ status: 201, json: session() });
    }
    if (path.endsWith("/cancel-return")) {
      const requestedSessionId = path.split("/").at(-2);
      calls.returnCancel.push(requestedSessionId);
      if (requestedSessionId === SESSION_IDS[calls.create - 1]) {
        status = statusAfterCancel;
      }
      return route.fulfill({ json: { accepted: true } });
    }
    if (path.endsWith("/cancel")) {
      calls.cancel += 1;
      status = statusAfterCancel;
      return route.fulfill({ json: session() });
    }
    if (path.startsWith(`/bookings/${BOOKING_ID}/payment-sessions/`)) {
      calls.poll += 1;
      return route.fulfill({ json: session() });
    }
    return route.fulfill({ json: { data: [], pagination: { page: 1, pageSize: 50, total: 0 } } });
  });

  await page.goto(`/booking/${SHOWTIME}/seats`);
  await page.getByRole("button", { name: /^Ghế A1,/i }).click();
  await page.getByRole("button", { name: "Giữ ghế (1)" }).click();
  await page.getByRole("link", { name: /Tiếp tục chọn bắp nước/i }).click();
  await page.getByRole("button", { name: /Bỏ qua & nhập thông tin/i }).click();
  await page.getByLabel(/Họ và tên/i).fill("Trần Văn B");
  await page.getByLabel(/Email nhận vé/i).fill("b@example.com");
  await page.getByLabel(/Số điện thoại/i).fill("0912345678");
  await page.getByRole("button", { name: /Xác nhận thông tin & sang thanh toán/i }).click();
  await page.getByRole("button", { name: /Tạo phiên thanh toán/i }).click();
  await expect(page.getByText(SESSION_IDS[0])).toBeVisible();

  return calls;
}

const failedHeading = (page) =>
  page.getByRole("heading", { name: "Thanh toán không thành công" });

test("cancel button shows the failure, stops polling and allows a retry", async ({ page }) => {
  const calls = await openPendingPayment(page);

  await page.getByRole("button", { name: "Hủy phiên thanh toán này" }).click();
  await expect(failedHeading(page)).toBeVisible();

  const polls = calls.poll;
  await page.waitForTimeout(4_500);
  expect(calls.poll).toBe(polls);

  await page.getByRole("button", { name: /Tạo phiên thanh toán mới/i }).click();
  await expect(page.getByText(SESSION_IDS[1])).toBeVisible();
});

test("cancel redirect in another tab cancels the pending session", async ({ page }) => {
  const calls = await openPendingPayment(page);
  const checkoutTab = await page.context().newPage();

  await checkoutTab.goto(
    `http://localhost:5173/bookings/${BOOKING_ID}/success?checkout=cancelled&paymentSessionId=${SESSION_IDS[0]}&paymentReturnExpiresAt=1893456000&paymentReturnSignature=${"a".repeat(64)}`,
  );

  await expect(failedHeading(page)).toBeVisible();
  expect(calls.returnCancel).toContain(SESSION_IDS[0]);
  expect(calls.cancel).toBe(0);
});

test("late redirect from an old session cannot cancel the new session across origins", async ({ page }) => {
  const calls = await openPendingPayment(page);

  await page.getByRole("button", { name: "Hủy phiên thanh toán này" }).click();
  await expect(failedHeading(page)).toBeVisible();
  await page.getByRole("button", { name: /Tạo phiên thanh toán mới/i }).click();
  await expect(page.getByText(SESSION_IDS[1])).toBeVisible();

  const checkoutTab = await page.context().newPage();
  await checkoutTab.goto(
    `http://localhost:5173/bookings/${BOOKING_ID}/success?checkout=cancelled&paymentSessionId=${SESSION_IDS[0]}&paymentReturnExpiresAt=1893456000&paymentReturnSignature=${"b".repeat(64)}`,
  );

  await expect.poll(() => calls.returnCancel).toContain(SESSION_IDS[0]);
  await expect(page.getByText(SESSION_IDS[1])).toBeVisible();
  expect(calls.cancel).toBe(1);
  await expect(failedHeading(page)).toHaveCount(0);
});

test("late cancel redirect does not hide a succeeded payment", async ({ page }) => {
  await openPendingPayment(page, { statusAfterCancel: "succeeded" });
  const checkoutTab = await page.context().newPage();

  await checkoutTab.goto(
    `/bookings/${BOOKING_ID}/success?checkout=cancelled&paymentSessionId=${SESSION_IDS[0]}&paymentReturnExpiresAt=1893456000&paymentReturnSignature=${"c".repeat(64)}`,
  );

  await expect(page.getByText(/Thanh toán đã ghi nhận/)).toBeVisible();
  await expect(failedHeading(page)).toHaveCount(0);
});

async function setVisibility(page, state) {
  await page.evaluate((value) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => value });
    document.dispatchEvent(new Event("visibilitychange"));
  }, state);
}

test("shows an expired payment session", async ({ page }) => {
  const calls = await openPendingPayment(page);

  calls.setStatus("expired");

  await expect(page.getByRole("heading", { name: "Phiên thanh toán đã hết hạn" })).toBeVisible();
});

test("returning to the booking tab loads the latest status", async ({ page }) => {
  const calls = await openPendingPayment(page);
  await setVisibility(page, "hidden");
  calls.setStatus("failed");
  const polls = calls.poll;
  await page.waitForTimeout(2_500);
  expect(calls.poll).toBe(polls);

  await setVisibility(page, "visible");

  await expect(failedHeading(page)).toBeVisible();
});

test("success redirect tab tells the customer to return to the booking tab", async ({ page }) => {
  await page.goto(`/bookings/${BOOKING_ID}/success?checkout=success`);

  await expect(page.getByRole("heading", { name: "Đã hoàn tất bước thanh toán" })).toBeVisible();
  await expect(page.getByText(/Bạn có thể đóng tab này/)).toBeVisible();
});
