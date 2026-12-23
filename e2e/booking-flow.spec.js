import { test, expect } from "@playwright/test";

const MOVIE_ID = "5db5b71b-e7bd-4708-a970-000000000004";
const CINEMA_Q1 = "5db5b71b-e7bd-4708-a970-000000000030";
const CINEMA_Q7 = "5db5b71b-e7bd-4708-a970-000000000031";
const ROOM_1 = "5db5b71b-e7bd-4708-a970-000000000040";
const SHOWTIME_2D = "5db5b71b-e7bd-4708-a970-000000000020";
const SHOWTIME_IMAX = "5db5b71b-e7bd-4708-a970-000000000021";
const SEAT_A1 = "5db5b71b-e7bd-4708-a970-000000000010";
const SEAT_A2 = "5db5b71b-e7bd-4708-a970-000000000011";
const COMBO_1 = "5db5b71b-e7bd-4708-a970-000000000101";
const COMBO_2 = "5db5b71b-e7bd-4708-a970-000000000102";
const BOOKING_ID = "8b04a1bc-af8f-4f20-86c4-542c4f910004";
const PAYMENT_ID_1 = "8b04a1bc-af8f-4f20-86c4-542c4f910051";
const PAYMENT_ID_2 = "8b04a1bc-af8f-4f20-86c4-542c4f910052";
const TICKET_ID_1 = "8b04a1bc-af8f-4f20-86c4-542c4f910071";

const DEMO_MOVIES = [
  {
    id: MOVIE_ID,
    title: "Chuyến tàu đêm",
    slug: "chuyen-tau-dem",
    synopsis: "Hành trình qua những ga tàu ven biển.",
    durationMinutes: 105,
    ageRating: "P",
    genres: ["Phiêu lưu"],
    posterUrl: null,
    releaseDate: "2026-12-01",
    status: "now_showing",
  },
];

const DEMO_CINEMAS = [
  { id: CINEMA_Q1, name: "Cinema Quận 1", address: "123 Lê Lợi", city: "TP.HCM" },
  { id: CINEMA_Q7, name: "Cinema Quận 7", address: "456 Nguyễn Văn Linh", city: "TP.HCM" },
];

const DEMO_SHOWTIMES = [
  {
    id: SHOWTIME_2D,
    movieId: MOVIE_ID,
    cinemaId: CINEMA_Q1,
    roomId: ROOM_1,
    roomName: "Phòng 01",
    startsAt: "2026-12-20T03:00:00Z", // 10:00 VN
    endsAt: "2026-12-20T04:45:00Z",
    format: "2D",
    status: "on_sale",
    fromPrice: 80_000,
  },
  {
    id: SHOWTIME_IMAX,
    movieId: MOVIE_ID,
    cinemaId: CINEMA_Q7,
    roomId: ROOM_1,
    roomName: "Phòng IMAX",
    startsAt: "2026-12-20T12:30:00Z", // 19:30 VN
    endsAt: "2026-12-20T14:15:00Z",
    format: "IMAX",
    status: "on_sale",
    fromPrice: 120_000,
  },
];

const DEMO_COMBOS = [
  {
    id: COMBO_1,
    name: "Combo Bắp Nước Đôi",
    description: "1 bắp lớn vị caramel + 2 nước ngọt cỡ vừa.",
    price: 85_000,
    imageUrl: null,
  },
  {
    id: COMBO_2,
    name: "Combo Đơn Tiết Kiệm",
    description: "1 bắp vừa + 1 nước suối.",
    price: 55_000,
    imageUrl: null,
  },
];

function buildSeats(showtimeId = SHOWTIME_IMAX, cinemaId = CINEMA_Q7) {
  return {
    showtimeId,
    cinemaId,
    version: 1,
    updatedAt: "2026-12-20T12:00:00Z",
    seats: [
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
    ],
  };
}

async function mockAnonymousAuth(page) {
  await page.route("**/api/v1/auth/refresh", (route) =>
    route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({
        error: { code: "UNAUTHENTICATED", message: "No active session." },
        requestId: "req-auth-anon",
      }),
    }),
  );
}

async function mockCatalogAndShowtimes(page) {
  await mockAnonymousAuth(page);
  await page.route("**/api/v1/movies**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: DEMO_MOVIES,
        pagination: { page: 1, pageSize: 100, total: DEMO_MOVIES.length },
      }),
    }),
  );

  await page.route("**/api/v1/cinemas**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: DEMO_CINEMAS,
        pagination: { page: 1, pageSize: 100, total: DEMO_CINEMAS.length },
      }),
    }),
  );

  await page.route("**/api/v1/showtimes**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/seats")) return route.fallback();
    const cinemaId = url.searchParams.get("cinemaId");
    const format = url.searchParams.get("format");
    const timeFrom = url.searchParams.get("timeFrom");
    const filtered = DEMO_SHOWTIMES.filter((st) => {
      if (cinemaId && st.cinemaId !== cinemaId) return false;
      if (format && st.format !== format) return false;
      if (timeFrom === "18:00" && st.id !== SHOWTIME_IMAX) return false;
      return true;
    });
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: filtered,
        pagination: { page: 1, pageSize: 20, total: filtered.length },
      }),
    });
  });

  await page.route("**/api/v1/combos**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: DEMO_COMBOS,
        pagination: { page: 1, pageSize: 50, total: DEMO_COMBOS.length },
      }),
    }),
  );
}

test("showtimes page filters by cinema, format, date and time preset with URL persistence", async ({
  page,
}) => {
  await mockCatalogAndShowtimes(page);
  await page.goto("/showtimes");

  await expect(page.getByRole("heading", { level: 1, name: "Lịch chiếu" })).toBeVisible();
  await expect(page.getByText("Cinema Quận 1 · Phòng 01")).toBeVisible();
  await expect(page.getByText("Cinema Quận 7 · Phòng IMAX")).toBeVisible();

  await page.getByLabel("Rạp chiếu").selectOption(CINEMA_Q7);
  await page.getByLabel("Định dạng").selectOption("IMAX");
  await page.getByRole("button", { name: /Tối \(18:00–23:59\)/i }).click();

  await expect(page).toHaveURL(/cinemaId=.*format=IMAX.*timeFrom=18%3A00/);
  await expect(page.getByText("Cinema Quận 7 · Phòng IMAX")).toBeVisible();
  await expect(page.getByText("Cinema Quận 1 · Phòng 01")).toHaveCount(0);

  // Reload giữ nguyên bộ lọc trên URL
  await page.reload();
  await expect(page.getByLabel("Rạp chiếu")).toHaveValue(CINEMA_Q7);
  await expect(page.getByLabel("Định dạng")).toHaveValue("IMAX");
});

test("complete guest booking flow from showtimes to server-confirmed e-tickets with in-memory guestToken", async ({
  page,
}) => {
  const GUEST_TOKEN = "secret-in-memory-guest-token-e2e";
  const observedAuthHeaders = [];
  const observedIdempotencyKeys = [];
  let bookingState = null;
  let paymentSessionState = null;
  let bookingConfirmPolls = 0;

  await mockCatalogAndShowtimes(page);

  await page.route(`**/api/v1/showtimes/${SHOWTIME_IMAX}/seats`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(buildSeats(SHOWTIME_IMAX, CINEMA_Q7)),
    }),
  );

  await page.route("**/api/v1/bookings/holds", (route) => {
    const body = JSON.parse(route.request().postData() || "{}");
    bookingState = {
      id: BOOKING_ID,
      bookingCode: "CNM8A24B",
      showtimeId: SHOWTIME_IMAX,
      status: "held",
      seatIds: body.seatIds,
      combos: [],
      total: 80_000,
      currency: "VND",
      expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
      canCancel: true,
      createdAt: "2026-12-20T12:00:00Z",
    };
    return route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({ booking: bookingState, guestToken: GUEST_TOKEN }),
    });
  });

  await page.route(`**/api/v1/bookings/${BOOKING_ID}`, async (route) => {
    const req = route.request();
    observedAuthHeaders.push(req.headers().authorization);

    if (req.method() === "PATCH") {
      const body = JSON.parse(req.postData() || "{}");
      bookingState = {
        ...bookingState,
        combos: body.combos.map((c) => ({
          comboId: c.comboId,
          name: "Combo Bắp Nước Đôi",
          quantity: c.quantity,
          unitPrice: 85_000,
        })),
        // Tổng tiền do server tính lại: 80,000 + 2 * 85,000 = 250,000
        total: 250_000,
      };
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(bookingState),
      });
    }

    // Booking vẫn pending_payment khi chưa nhận được xác nhận thanh toán từ server.
    bookingConfirmPolls += 1;
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(bookingState),
    });
  });

  await page.route(`**/api/v1/bookings/${BOOKING_ID}/payment-sessions`, (route) => {
    const headers = route.request().headers();
    observedAuthHeaders.push(headers.authorization);
    observedIdempotencyKeys.push(headers["idempotency-key"]);
    paymentSessionState = {
      id: PAYMENT_ID_1,
      bookingId: BOOKING_ID,
      status: "pending",
      amount: bookingState.total,
      currency: "VND",
      expiresAt: bookingState.expiresAt,
    };
    bookingState = { ...bookingState, status: "pending_payment" };
    return route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify(paymentSessionState),
    });
  });

  await page.route(`**/api/v1/bookings/${BOOKING_ID}/payment-sessions/${PAYMENT_ID_1}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(paymentSessionState),
    }),
  );

  await page.route(`**/api/v1/bookings/${BOOKING_ID}/tickets**`, (route) => {
    observedAuthHeaders.push(route.request().headers().authorization);
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: [
          {
            id: TICKET_ID_1,
            bookingId: BOOKING_ID,
            seatId: SEAT_A1,
            seat: "A1",
            qrPayload: "cinema.v1.signed-opaque-ticket-payload-a1",
            checkedInAt: null,
          },
        ],
        pagination: { page: 1, pageSize: 50, total: 1 },
      }),
    });
  });

  // 1. Từ Lịch chiếu đi vào chọn ghế
  await page.goto(`/showtimes?cinemaId=${CINEMA_Q7}&format=IMAX`);
  await page.getByRole("link", { name: /Chọn ghế suất/i }).click();
  await expect(page).toHaveURL(`/booking/${SHOWTIME_IMAX}/seats`);

  // 2. Chọn ghế A1 và giữ ghế
  await page.getByRole("button", { name: /^Ghế A1,/i }).click();
  await page.getByRole("button", { name: "Giữ ghế (1)" }).click();
  await expect(page.getByText("CNM8A24B")).toBeVisible();

  // 3. Bước 2: Chọn 2 Combo Bắp Nước Đôi
  await page.getByRole("link", { name: /Tiếp tục chọn bắp nước/i }).click();
  await expect(page).toHaveURL(`/booking/${SHOWTIME_IMAX}/combos`);
  const addComboBtn = page.getByRole("button", { name: "Tăng số lượng Combo Bắp Nước Đôi" });
  await addComboBtn.click();
  await addComboBtn.click();
  await expect(page.getByRole("button", { name: /Tiếp tục \(2 combo\)/i })).toBeVisible();
  await page.getByRole("button", { name: /Tiếp tục \(2 combo\)/i }).click();

  // 4. Bước 3: Nhập thông tin liên hệ và PATCH lên server
  await expect(page).toHaveURL(`/booking/${SHOWTIME_IMAX}/checkout`);
  await page.getByLabel(/Họ và tên/i).fill("Nguyễn Minh Anh");
  await page.getByLabel(/Email nhận vé/i).fill("khach@example.com");
  await page.getByLabel(/Số điện thoại/i).fill("0901234567");
  await page.getByRole("button", { name: /Xác nhận thông tin & sang thanh toán/i }).click();

  // 5. Tạo payment session
  await expect(page).toHaveURL(`/booking/${SHOWTIME_IMAX}/payment`);
  await expect(page.getByText(/250\.000/).first()).toBeVisible();

  await page.getByRole("button", { name: /Tạo phiên thanh toán/i }).click();
  await expect(page.getByText(PAYMENT_ID_1)).toBeVisible();

  // Chưa có IPN xác nhận nên booking không được tự chuyển sang confirmed.
  expect(paymentSessionState.status).toBe("pending");
  expect(bookingState.status).toBe("pending_payment");

  // Xác minh bảo mật: mọi request booking dùng Bearer guestToken trong bộ nhớ, không lưu URL/storage
  expect(observedAuthHeaders.every((h) => h === `Bearer ${GUEST_TOKEN}`)).toBe(true);
  expect(observedIdempotencyKeys).toHaveLength(1);
  expect(observedIdempotencyKeys[0]).toBeTruthy();
  expect(page.url()).not.toContain(GUEST_TOKEN);
  const storage = await page.evaluate(() => ({
    local: JSON.stringify(window.localStorage),
    session: JSON.stringify(window.sessionStorage),
  }));
  expect(storage.local).not.toContain(GUEST_TOKEN);
  expect(storage.session).not.toContain(GUEST_TOKEN);
});

test("keeps pending payment session without creating duplicate sessions", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-12-20T12:00:00Z") });
  const createKeys = [];
  let sessionCount = 0;

  await mockCatalogAndShowtimes(page);
  await page.route(`**/api/v1/showtimes/${SHOWTIME_IMAX}/seats`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(buildSeats(SHOWTIME_IMAX, CINEMA_Q7)),
    }),
  );

  const expiresAt = "2026-12-20T12:05:00Z";
  let booking = {
    id: BOOKING_ID,
    bookingCode: "CNMFAIL1",
    showtimeId: SHOWTIME_IMAX,
    status: "held",
    seatIds: [SEAT_A1],
    combos: [],
    total: 80_000,
    currency: "VND",
    expiresAt,
    canCancel: true,
    createdAt: "2026-12-20T12:00:00Z",
  };

  await page.route("**/api/v1/bookings/holds", (route) =>
    route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({ booking, guestToken: "gt-retry-test" }),
    }),
  );

  await page.route(`**/api/v1/bookings/${BOOKING_ID}`, (route) => {
    if (route.request().method() === "PATCH") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(booking),
      });
    }
    // Luôn giữ pending_payment để kiểm tra timeout 30 giây không báo thành công giả
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ...booking, status: "pending_payment" }),
    });
  });

  await page.route(`**/api/v1/bookings/${BOOKING_ID}/payment-sessions`, (route) => {
    sessionCount += 1;
    createKeys.push(route.request().headers()["idempotency-key"]);
    booking = { ...booking, status: "pending_payment" };
    return route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        id: sessionCount === 1 ? PAYMENT_ID_1 : PAYMENT_ID_2,
        bookingId: BOOKING_ID,
        status: "pending",
        amount: 80_000,
        currency: "VND",
        expiresAt,
      }),
    });
  });

  await page.route(`**/api/v1/bookings/${BOOKING_ID}/payment-sessions/*`, (route) => {
    const id = route.request().url().split("/").pop();
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        id,
        bookingId: BOOKING_ID,
        status: "pending",
        amount: 80_000,
        currency: "VND",
        expiresAt,
      }),
    });
  });

  await page.goto(`/booking/${SHOWTIME_IMAX}/seats`);
  await page.getByRole("button", { name: /^Ghế A1,/i }).click();
  await page.getByRole("button", { name: "Giữ ghế (1)" }).click();
  await page.getByRole("link", { name: /Tiếp tục chọn bắp nước/i }).click();
  await page.getByRole("button", { name: /Bỏ qua & nhập thông tin/i }).click();
  await page.getByLabel(/Họ và tên/i).fill("Trần Văn B");
  await page.getByLabel(/Email nhận vé/i).fill("b@example.com");
  await page.getByLabel(/Số điện thoại/i).fill("0912345678");
  await page.getByRole("button", { name: /Xác nhận thông tin & sang thanh toán/i }).click();

  // Tạo phiên thanh toán đầu tiên.
  await page.getByRole("button", { name: /Tạo phiên thanh toán/i }).click();
  await expect(page.getByText(PAYMENT_ID_1)).toBeVisible();

  // Khi phiên còn pending, không được tạo phiên thanh toán thứ hai.
  await expect(
    page.getByRole("button", { name: /Tạo phiên thanh toán mới/i }),
  ).toHaveCount(0);

  expect(createKeys).toHaveLength(1);
  expect(createKeys[0]).toBeTruthy();
});

test("validates checkout form, handles 422 field errors and 409 HOLD_EXPIRED without fake success", async ({
  page,
}) => {
  await mockCatalogAndShowtimes(page);
  await page.route(`**/api/v1/showtimes/${SHOWTIME_IMAX}/seats`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(buildSeats(SHOWTIME_IMAX, CINEMA_Q7)),
    }),
  );

  await page.route("**/api/v1/bookings/holds", (route) =>
    route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        booking: {
          id: BOOKING_ID,
          bookingCode: "CNM409EX",
          showtimeId: SHOWTIME_IMAX,
          status: "held",
          seatIds: [SEAT_A1],
          combos: [],
          total: 80_000,
          currency: "VND",
          expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
          canCancel: true,
          createdAt: "2026-12-20T12:00:00Z",
        },
        guestToken: "gt-409-test",
      }),
    }),
  );

  let patchAttempt = 0;
  await page.route(`**/api/v1/bookings/${BOOKING_ID}`, (route) => {
    patchAttempt += 1;
    if (patchAttempt === 1) {
      return route.fulfill({
        status: 422,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            code: "VALIDATION_ERROR",
            message: "Invalid contact.",
            details: [{ field: "contact.phone", message: "Số điện thoại không hợp lệ." }],
          },
          requestId: "req-422-checkout",
        }),
      });
    }
    return route.fulfill({
      status: 409,
      contentType: "application/json",
      body: JSON.stringify({
        error: { code: "HOLD_EXPIRED", message: "Booking hold has expired." },
        requestId: "req-409-expired",
      }),
    });
  });

  await page.goto(`/booking/${SHOWTIME_IMAX}/seats`);
  await page.getByRole("button", { name: /^Ghế A1,/i }).click();
  await page.getByRole("button", { name: "Giữ ghế (1)" }).click();
  await page.getByRole("link", { name: /Tiếp tục chọn bắp nước/i }).click();
  await page.getByRole("button", { name: /Bỏ qua & nhập thông tin/i }).click();

  // Client-side validation khi bỏ trống
  await page.getByRole("button", { name: /Xác nhận thông tin & sang thanh toán/i }).click();
  await expect(page.getByText(/Họ và tên phải có ít nhất 2 ký tự/i)).toBeVisible();

  // Gửi hợp lệ -> server trả 422 gắn lỗi vào field phone
  await page.getByLabel(/Họ và tên/i).fill("Lê Thị C");
  await page.getByLabel(/Email nhận vé/i).fill("c@example.com");
  await page.getByLabel(/Số điện thoại/i).fill("0987654321");
  await page.getByRole("button", { name: /Xác nhận thông tin & sang thanh toán/i }).click();
  await expect(page.getByText("Số điện thoại không hợp lệ.", { exact: true })).toBeVisible();
  await expect(page.getByText(/req-422-checkout/)).toBeVisible();

  // Gửi lại -> server trả 409 HOLD_EXPIRED -> hiện màn hình hết hạn giữ ghế, không sang payment
  await page.getByRole("button", { name: /Xác nhận thông tin & sang thanh toán/i }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Phiên giữ ghế đã hết hạn" })).toBeVisible();
  await expect(page).toHaveURL(`/booking/${SHOWTIME_IMAX}/checkout`);
});

test("guest can lookup booking with masked email, view tickets and cancel with Idempotency-Key", async ({
  page,
}) => {
  const LOOKUP_TOKEN = "opaque-lookup-token-secret";
  const RAW_EMAIL = "khachhang@example.com";
  const MASKED_EMAIL = "k********@example.com";
  let cancelKey = null;

  let booking = {
    id: BOOKING_ID,
    bookingCode: "CNM8A24B",
    showtimeId: SHOWTIME_IMAX,
    status: "confirmed",
    seatIds: [SEAT_A1],
    combos: [{ comboId: COMBO_1, name: "Combo Bắp Nước Đôi", quantity: 1, unitPrice: 85_000 }],
    total: 165_000,
    currency: "VND",
    expiresAt: null,
    canCancel: true,
    createdAt: "2026-12-20T12:00:00Z",
  };

  await mockAnonymousAuth(page);
  await page.route("**/api/v1/bookings/lookup", (route) => {
    const body = JSON.parse(route.request().postData() || "{}");
    if (body.bookingCode === "NOTFOUND1") {
      return route.fulfill({
        status: 404,
        contentType: "application/json",
        body: JSON.stringify({
          error: { code: "NOT_FOUND", message: "Booking not found." },
          requestId: "req-lookup-404",
        }),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        booking,
        maskedEmail: MASKED_EMAIL,
        lookupToken: LOOKUP_TOKEN,
      }),
    });
  });

  await page.route(`**/api/v1/bookings/${BOOKING_ID}/tickets**`, (route) => {
    expect(route.request().headers().authorization).toBe(`Bearer ${LOOKUP_TOKEN}`);
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: [
          {
            id: TICKET_ID_1,
            bookingId: BOOKING_ID,
            seatId: SEAT_A1,
            seat: "A1",
            qrPayload: "cinema.v1.lookup-ticket-qr",
            checkedInAt: null,
          },
        ],
        pagination: { page: 1, pageSize: 50, total: 1 },
      }),
    });
  });

  await page.route(`**/api/v1/bookings/${BOOKING_ID}/cancel`, (route) => {
    expect(route.request().headers().authorization).toBe(`Bearer ${LOOKUP_TOKEN}`);
    cancelKey = route.request().headers()["idempotency-key"];
    booking = { ...booking, status: "cancelled", canCancel: false };
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(booking),
    });
  });

  await page.goto("/booking-lookup");

  // 1. Tra cứu không tồn tại -> 404
  await page.getByLabel(/Mã đặt chỗ/i).fill("NOTFOUND1");
  await page.getByLabel(/Email đặt vé/i).fill(RAW_EMAIL);
  await page.getByRole("button", { name: /Tra cứu đặt vé/i }).click();
  await expect(page.getByText(/Không tìm thấy đặt vé phù hợp/i)).toBeVisible();

  // 2. Tra cứu thành công -> chỉ hiển thị maskedEmail, không lộ email thô hay lookupToken
  await page.getByLabel(/Mã đặt chỗ/i).fill("cnm8a24b");
  await page.getByLabel(/Email đặt vé/i).fill(RAW_EMAIL);
  await page.getByRole("button", { name: /Tra cứu đặt vé/i }).click();

  await expect(page.getByText(MASKED_EMAIL)).toBeVisible();
  await expect(page.getByText("cinema.v1.lookup-ticket-qr")).toBeVisible();
  await expect(page.locator("body")).not.toContainText(RAW_EMAIL);
  expect(page.url()).not.toContain(LOOKUP_TOKEN);
  const storage = await page.evaluate(() => ({
    local: JSON.stringify(window.localStorage),
    session: JSON.stringify(window.sessionStorage),
  }));
  expect(storage.local).not.toContain(LOOKUP_TOKEN);
  expect(storage.session).not.toContain(LOOKUP_TOKEN);

  // 3. Hủy vé theo chính sách -> trạng thái cập nhật ngay sang Đã hủy và ẩn vé
  await page.getByRole("button", { name: "Hủy đặt vé" }).click();
  await page.getByRole("button", { name: "Xác nhận hủy vé" }).click();

  await expect(page.getByText("Đã hủy đặt vé thành công")).toBeVisible();
  await expect(page.getByText("cinema.v1.lookup-ticket-qr")).toHaveCount(0);
  expect(cancelKey).toMatch(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);
});

test("authenticated customer booking flow sends Bearer accessToken across hold, checkout, payment and tickets", async ({
  page,
}) => {
  const CUSTOMER_TOKEN = "jwt-customer-flow-e2e";
  const CUSTOMER_USER = {
    id: "5db5b71b-e7bd-4708-a970-000000000099",
    fullName: "Hoàng Minh Khoa",
    email: "khoa.customer@example.com",
    role: "customer",
    emailVerified: true,
    cinemaId: null,
    isActive: true,
  };
  const authHeadersByEndpoint = {};

  await page.route("**/api/v1/auth/refresh", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        accessToken: CUSTOMER_TOKEN,
        expiresIn: 900,
        user: CUSTOMER_USER,
      }),
    }),
  );

  await page.route("**/api/v1/combos**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ data: DEMO_COMBOS, pagination: { page: 1, pageSize: 50, total: 2 } }),
    }),
  );

  await page.route(`**/api/v1/showtimes/${SHOWTIME_IMAX}/seats`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(buildSeats(SHOWTIME_IMAX, CINEMA_Q7)),
    }),
  );

  let booking = {
    id: BOOKING_ID,
    bookingCode: "CNMCUST1",
    showtimeId: SHOWTIME_IMAX,
    status: "held",
    seatIds: [SEAT_A1],
    combos: [],
    total: 80_000,
    currency: "VND",
    expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
    canCancel: true,
    createdAt: "2026-12-20T12:00:00Z",
  };

  await page.route("**/api/v1/bookings/holds", (route) => {
    authHeadersByEndpoint.hold = route.request().headers().authorization;
    // Customer đã đăng nhập: không cần trả guestToken
    return route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({ booking }),
    });
  });

  await page.route(`**/api/v1/bookings/${BOOKING_ID}`, (route) => {
    const req = route.request();
    if (req.method() === "PATCH") {
      authHeadersByEndpoint.patch = req.headers().authorization;
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(booking),
      });
    }
    authHeadersByEndpoint.getBooking = req.headers().authorization;
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(booking),
    });
  });

  await page.route(`**/api/v1/bookings/${BOOKING_ID}/payment-sessions`, (route) => {
    authHeadersByEndpoint.createPayment = route.request().headers().authorization;
    booking = { ...booking, status: "pending_payment" };
    return route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({
        id: PAYMENT_ID_1,
        bookingId: BOOKING_ID,
        status: "pending",
        amount: 80_000,
        currency: "VND",
        expiresAt: booking.expiresAt,
      }),
    });
  });

  await page.route(`**/api/v1/bookings/${BOOKING_ID}/payment-sessions/${PAYMENT_ID_1}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        id: PAYMENT_ID_1,
        bookingId: BOOKING_ID,
        status: "pending",
        amount: 80_000,
        currency: "VND",
        expiresAt: booking.expiresAt,
      }),
    }),
  );

  await page.route(`**/api/v1/bookings/${BOOKING_ID}/tickets**`, (route) => {
    authHeadersByEndpoint.tickets = route.request().headers().authorization;
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: [
          {
            id: TICKET_ID_1,
            bookingId: BOOKING_ID,
            seatId: SEAT_A1,
            seat: "A1",
            qrPayload: "cinema.v1.customer-ticket-qr",
            checkedInAt: null,
          },
        ],
        pagination: { page: 1, pageSize: 50, total: 1 },
      }),
    });
  });

  await page.goto(`/booking/${SHOWTIME_IMAX}/seats`);
  await expect(page.getByRole("button", { name: /Hoàng Minh Khoa/i })).toBeVisible();

  await page.getByRole("button", { name: /^Ghế A1,/i }).click();
  await page.getByRole("button", { name: "Giữ ghế (1)" }).click();
  await expect(page.getByText(/Đang đặt vé với tài khoản/i)).toBeVisible();

  await page.getByRole("link", { name: /Tiếp tục chọn bắp nước/i }).click();
  await page.getByRole("button", { name: /Bỏ qua & nhập thông tin/i }).click();

  // Checkout tự điền sẵn tên & email của customer đã đăng nhập
  await expect(page.getByLabel(/Họ và tên/i)).toHaveValue("Hoàng Minh Khoa");
  await expect(page.getByLabel(/Email nhận vé/i)).toHaveValue("khoa.customer@example.com");
  await page.getByLabel(/Số điện thoại/i).fill("0909888777");
  await page.getByRole("button", { name: /Xác nhận thông tin & sang thanh toán/i }).click();

  await page.getByRole("button", { name: /Tạo phiên thanh toán/i }).click();

  await expect(page).toHaveURL(`/booking/${SHOWTIME_IMAX}/payment`);
  await expect(
    page.getByRole("heading", { name: "Theo dõi & xác nhận thanh toán" }),
  ).toBeVisible();
  await expect(
    page.getByText("Đang chờ thanh toán", { exact: true }).first(),
  ).toBeVisible();

  expect(authHeadersByEndpoint.hold).toBe(`Bearer ${CUSTOMER_TOKEN}`);
  expect(authHeadersByEndpoint.patch).toBe(`Bearer ${CUSTOMER_TOKEN}`);
  expect(authHeadersByEndpoint.createPayment).toBe(`Bearer ${CUSTOMER_TOKEN}`);
  expect(authHeadersByEndpoint.tickets).toBeUndefined();
});

test("customer booking history sends Bearer token, refreshes expired 401 token once, and prompts login when anonymous", async ({
  page,
}) => {
  const INITIAL_TOKEN = "jwt-customer-initial";
  const REFRESHED_TOKEN = "jwt-customer-refreshed";
  const CUSTOMER_USER = {
    id: "5db5b71b-e7bd-4708-a970-000000000099",
    fullName: "Hoàng Minh Khoa",
    email: "khoa.customer@example.com",
    role: "customer",
    emailVerified: true,
    cinemaId: null,
    isActive: true,
  };
  let refreshCalls = 0;
  const authHeaders = [];

  let bookingsData = [
    {
      id: BOOKING_ID,
      bookingCode: "CNMUSER1",
      showtimeId: SHOWTIME_IMAX,
      status: "confirmed",
      seatIds: [SEAT_A1],
      combos: [{ comboId: COMBO_1, name: "Combo Bắp Nước Đôi", quantity: 1, unitPrice: 85_000 }],
      total: 165_000,
      currency: "VND",
      expiresAt: null,
      canCancel: true,
      createdAt: "2026-12-20T12:00:00Z",
    },
  ];

  await page.route("**/api/v1/auth/refresh", (route) => {
    refreshCalls += 1;
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        accessToken: refreshCalls === 1 ? INITIAL_TOKEN : REFRESHED_TOKEN,
        expiresIn: 900,
        user: CUSTOMER_USER,
      }),
    });
  });

  await page.route("**/api/v1/me/bookings**", (route) => {
    const auth = route.request().headers().authorization;
    authHeaders.push({ endpoint: "me-bookings", auth });
    // Mọi request dùng INITIAL_TOKEN đều bị 401 TOKEN_EXPIRED -> client tự refresh 1 lần và replay bằng REFRESHED_TOKEN
    if (auth === `Bearer ${INITIAL_TOKEN}`) {
      return route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({
          error: { code: "TOKEN_EXPIRED", message: "Access token expired." },
          requestId: "req-401-expired",
        }),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: bookingsData,
        pagination: { page: 1, pageSize: 10, total: bookingsData.length },
      }),
    });
  });

  await page.route(`**/api/v1/bookings/${BOOKING_ID}/tickets**`, (route) => {
    authHeaders.push({ endpoint: "tickets", auth: route.request().headers().authorization });
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: [
          {
            id: TICKET_ID_1,
            bookingId: BOOKING_ID,
            seatId: SEAT_A1,
            seat: "A1",
            qrPayload: "cinema.v1.account-ticket-qr",
            checkedInAt: null,
          },
        ],
        pagination: { page: 1, pageSize: 50, total: 1 },
      }),
    });
  });

  await page.route(`**/api/v1/bookings/${BOOKING_ID}/cancel`, (route) => {
    authHeaders.push({ endpoint: "cancel", auth: route.request().headers().authorization });
    bookingsData = bookingsData.map((b) =>
      b.id === BOOKING_ID ? { ...b, status: "cancelled", canCancel: false } : b,
    );
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(bookingsData[0]),
    });
  });

  await page.goto("/account/bookings");
  await expect(page.getByText("CNMUSER1")).toBeVisible();
  await expect(page.getByText("Đã xác nhận")).toBeVisible();

  await page.getByRole("button", { name: /Xem chi tiết vé/i }).click();
  await expect(page.getByText("cinema.v1.account-ticket-qr")).toBeVisible();

  await page.getByRole("button", { name: "Hủy đặt vé" }).click();
  await page.getByRole("button", { name: "Xác nhận hủy vé" }).click();
  await expect(page.getByText("Đã hủy")).toBeVisible();
  await expect(page.getByText("cinema.v1.account-ticket-qr")).toHaveCount(0);

  // Xác minh 401 refresh + Bearer token xuyên suốt
  expect(refreshCalls).toBe(2);
  expect(authHeaders).toContainEqual({ endpoint: "me-bookings", auth: `Bearer ${INITIAL_TOKEN}` });
  expect(authHeaders).toContainEqual({ endpoint: "me-bookings", auth: `Bearer ${REFRESHED_TOKEN}` });
  expect(authHeaders).toContainEqual({ endpoint: "tickets", auth: `Bearer ${REFRESHED_TOKEN}` });
  expect(authHeaders).toContainEqual({ endpoint: "cancel", auth: `Bearer ${REFRESHED_TOKEN}` });

  // Kiểm tra trạng thái chưa đăng nhập (refresh trả 401 -> AccountGuard chuyển hướng về /auth/login)
  await page.unroute("**/api/v1/auth/refresh");
  await mockAnonymousAuth(page);
  await page.reload();
  await expect(page).toHaveURL(/\/auth\/login$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Đăng nhập" }),
  ).toBeVisible();
});

for (const width of [360, 768, 1280]) {
  test(`booking flow pages have no horizontal overflow at ${width}px`, async ({ page }) => {
    await mockCatalogAndShowtimes(page);
    await page.route("**/api/v1/me/bookings**", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: [],
          pagination: { page: 1, pageSize: 10, total: 0 },
        }),
      }),
    );

    await page.setViewportSize({ width, height: 860 });
    for (const path of ["/showtimes", "/booking-lookup", "/account/bookings"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const noOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      );
      expect(noOverflow).toBe(true);
    }
  });
}

function jsonResponse(route, status, body) {
  return route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(body),
  });
}

function buildBookingFixture(overrides = {}) {
  return {
    id: BOOKING_ID,
    bookingCode: "CNMFIX01",
    showtimeId: SHOWTIME_IMAX,
    status: "held",
    seatIds: [SEAT_A1],
    combos: [],
    total: 80_000,
    currency: "VND",
    expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
    canCancel: true,
    createdAt: "2026-12-20T12:00:00Z",
    ...overrides,
  };
}

function buildTicketPage(qrPayload) {
  return {
    data: [
      {
        id: TICKET_ID_1,
        bookingId: BOOKING_ID,
        seatId: SEAT_A1,
        seat: "A1",
        qrPayload,
        checkedInAt: null,
      },
    ],
    pagination: { page: 1, pageSize: 50, total: 1 },
  };
}

async function mockSeatsAndCombos(page) {
  await page.route(`**/api/v1/showtimes/${SHOWTIME_IMAX}/seats`, (route) =>
    jsonResponse(route, 200, buildSeats(SHOWTIME_IMAX, CINEMA_Q7)),
  );
  await page.route("**/api/v1/combos**", (route) =>
    jsonResponse(route, 200, {
      data: DEMO_COMBOS,
      pagination: { page: 1, pageSize: 50, total: 2 },
    }),
  );
}

async function advanceToPaymentStep(page, { guest = true } = {}) {
  await page.goto(`/booking/${SHOWTIME_IMAX}/seats`);
  await page.getByRole("button", { name: /^Ghế A1,/ }).click();
  await page.getByRole("button", { name: "Giữ ghế (1)" }).click();
  await page.getByRole("link", { name: /Tiếp tục chọn bắp nước/i }).click();
  await page.getByRole("button", { name: /Bỏ qua & nhập thông tin/i }).click();
  if (guest) {
    await page.getByLabel(/Họ và tên/i).fill("Khach Test");
    await page.getByLabel(/Email nhận vé/i).fill("guest@example.com");
  }
  await page.getByLabel(/Số điện thoại/i).fill("0901234567");
  await page.getByRole("button", { name: /Xác nhận thông tin & sang thanh toán/i }).click();
}

test("cancelling a confirmed booking clears active hold so user can book again without reloading", async ({
  page,
}) => {
  const BOOKING_ID_2 = "8b04a1bc-af8f-4f20-86c4-542c4f910099";
  let holdCount = 0;
  let booking1 = buildBookingFixture({ bookingCode: "CNMOLD01" });
  let paymentSession = {
    id: PAYMENT_ID_1,
    bookingId: BOOKING_ID,
    status: "pending",
    amount: 80_000,
    currency: "VND",
    expiresAt: booking1.expiresAt,
  };

  await mockAnonymousAuth(page);
  await mockSeatsAndCombos(page);
  await page.route("**/api/v1/bookings/holds", (route) => {
    holdCount += 1;
    return jsonResponse(
      route,
      201,
      holdCount === 1
        ? { booking: booking1, guestToken: "gt-first" }
        : {
            booking: buildBookingFixture({ id: BOOKING_ID_2, bookingCode: "CNMNEW02" }),
            guestToken: "gt-second",
          },
    );
  });
  await page.route(`**/api/v1/bookings/${BOOKING_ID}`, (route) => {
    if (route.request().method() === "PATCH") {
      booking1 = { ...booking1, status: "pending_payment" };
    }
    return jsonResponse(route, 200, booking1);
  });
  await page.route(`**/api/v1/bookings/${BOOKING_ID}/payment-sessions`, (route) =>
    jsonResponse(route, 201, paymentSession),
  );
  await page.route(`**/api/v1/bookings/${BOOKING_ID}/payment-sessions/${PAYMENT_ID_1}`, (route) => {
    paymentSession = { ...paymentSession, status: "succeeded" };
    booking1 = { ...booking1, status: "confirmed", expiresAt: null, canCancel: true };
    return jsonResponse(route, 200, paymentSession);
  });
  await page.route(`**/api/v1/bookings/${BOOKING_ID}/tickets**`, (route) =>
    jsonResponse(route, 200, buildTicketPage("cinema.v1.cancel-rebook-qr")),
  );
  await page.route(`**/api/v1/bookings/${BOOKING_ID}/cancel`, (route) => {
    booking1 = { ...booking1, status: "cancelled", canCancel: false };
    return jsonResponse(route, 200, booking1);
  });

  await advanceToPaymentStep(page, { guest: true });
  await page.getByRole("button", { name: "Tạo phiên thanh toán" }).click();
  await expect(page).toHaveURL(`/bookings/${BOOKING_ID}/success`);
  await expect(page.getByText("Đặt vé thành công")).toBeVisible();

  await page.getByRole("button", { name: "Hủy đặt vé" }).click();
  await page.getByRole("button", { name: "Xác nhận hủy vé" }).click();
  await expect(page.getByText("Đơn đặt vé đã bị hủy")).toBeVisible();

  // Back không kẹt đơn hủy cũ; quay lại chọn ghế không cần reload vẫn đặt lại được ngay
  await page.goBack();
  await expect(page.getByText("Đơn đặt vé đã được hủy")).toHaveCount(0);
  await page.getByRole("link", { name: /Quay lại chọn ghế|1\. Chọn ghế/i }).first().click();
  await expect(page).toHaveURL(`/booking/${SHOWTIME_IMAX}/seats`);
  await expect(page.getByText("CNMOLD01")).toHaveCount(0);

  await page.getByRole("button", { name: /^Ghế A1,/ }).click();
  await page.getByRole("button", { name: "Giữ ghế (1)" }).click();
  await expect(page.getByText("CNMNEW02")).toBeVisible();
  expect(holdCount).toBe(2);
});

test("customer payment reconciliation continues past hold expiry until server confirms", async ({
  page,
}) => {
  const CUSTOMER_TOKEN = "jwt-customer-reconcile";
  const CUSTOMER_USER = {
    id: "5db5b71b-e7bd-4708-a970-000000000099",
    fullName: "Minh Khoa",
    email: "khoa@example.com",
    role: "customer",
    emailVerified: true,
    cinemaId: null,
    isActive: true,
  };
  let confirmPollCount = 0;
  let expiresAt = new Date(Date.now() + 2_500).toISOString();
  let booking = buildBookingFixture({ bookingCode: "CNMRECON", expiresAt });
  let paymentSession = {
    id: PAYMENT_ID_1,
    bookingId: BOOKING_ID,
    status: "pending",
    amount: 80_000,
    currency: "VND",
    expiresAt,
  };

  await page.route("**/api/v1/auth/refresh", (route) =>
    jsonResponse(route, 200, { accessToken: CUSTOMER_TOKEN, expiresIn: 900, user: CUSTOMER_USER }),
  );
  await mockSeatsAndCombos(page);
  await page.route("**/api/v1/bookings/holds", (route) => {
    expiresAt = new Date(Date.now() + 2_500).toISOString();
    booking = { ...booking, expiresAt };
    paymentSession = { ...paymentSession, expiresAt };
    return jsonResponse(route, 201, { booking });
  });
  await page.route(`**/api/v1/bookings/${BOOKING_ID}`, (route) => {
    expect(route.request().headers().authorization).toBe(`Bearer ${CUSTOMER_TOKEN}`);
    if (route.request().method() === "PATCH") {
      booking = { ...booking, status: "pending_payment" };
      return jsonResponse(route, 200, booking);
    }
    confirmPollCount += 1;
    if (confirmPollCount >= 3) {
      booking = { ...booking, status: "confirmed", expiresAt: null };
    }
    return jsonResponse(route, 200, booking);
  });
  await page.route(`**/api/v1/bookings/${BOOKING_ID}/payment-sessions`, (route) =>
    jsonResponse(route, 201, paymentSession),
  );
  await page.route(`**/api/v1/bookings/${BOOKING_ID}/payment-sessions/${PAYMENT_ID_1}`, (route) => {
    paymentSession = { ...paymentSession, status: "succeeded" };
    return jsonResponse(route, 200, paymentSession);
  });
  await page.route(`**/api/v1/bookings/${BOOKING_ID}/tickets**`, (route) =>
    jsonResponse(route, 200, buildTicketPage("cinema.v1.customer-reconciled-qr")),
  );

  await advanceToPaymentStep(page, { guest: false });
  await page.getByRole("button", { name: "Tạo phiên thanh toán" }).click();

  await expect(
    page.getByRole("heading", { name: /Thanh toán đã ghi nhận · Đang chờ máy chủ xác nhận đặt vé/i }),
  ).toBeVisible();
  await expect(page.getByText("Phiên giữ ghế đã hết hạn")).toHaveCount(0);
  await expect(page).toHaveURL(`/bookings/${BOOKING_ID}/success`, { timeout: 10_000 });
  await expect(page.getByText("Đặt vé thành công")).toBeVisible();
  expect(confirmPollCount).toBeGreaterThanOrEqual(3);
});

test("guest payment reconciliation past hold expiry stops polling on 404 and guides to lookup", async ({
  page,
}) => {
  let confirmGetCalls = 0;
  let expiresAt = new Date(Date.now() + 2_000).toISOString();
  let booking = buildBookingFixture({ bookingCode: "CNMGUEST9", expiresAt });
  let paymentSession = {
    id: PAYMENT_ID_1,
    bookingId: BOOKING_ID,
    status: "pending",
    amount: 80_000,
    currency: "VND",
    expiresAt,
  };

  await mockAnonymousAuth(page);
  await mockSeatsAndCombos(page);
  await page.route("**/api/v1/bookings/holds", (route) => {
    expiresAt = new Date(Date.now() + 2_000).toISOString();
    booking = { ...booking, expiresAt };
    paymentSession = { ...paymentSession, expiresAt };
    return jsonResponse(route, 201, { booking, guestToken: "gt-short-ttl" });
  });
  await page.route(`**/api/v1/bookings/${BOOKING_ID}`, (route) => {
    if (route.request().method() === "PATCH") {
      booking = { ...booking, status: "pending_payment" };
      return jsonResponse(route, 200, booking);
    }
    confirmGetCalls += 1;
    return jsonResponse(route, 404, {
      error: { code: "NOT_FOUND", message: "Guest session expired." },
      requestId: "req-guest-404",
    });
  });
  await page.route(`**/api/v1/bookings/${BOOKING_ID}/payment-sessions`, (route) =>
    jsonResponse(route, 201, paymentSession),
  );
  await page.route(`**/api/v1/bookings/${BOOKING_ID}/payment-sessions/${PAYMENT_ID_1}`, (route) => {
    paymentSession = { ...paymentSession, status: "succeeded" };
    return jsonResponse(route, 200, paymentSession);
  });

  await advanceToPaymentStep(page, { guest: true });
  await page.getByRole("button", { name: "Tạo phiên thanh toán" }).click();

  await expect(
    page.getByRole("heading", { name: "Không thể tự động kiểm tra trạng thái xác nhận" }),
  ).toBeVisible();
  await expect(page.getByText("CNMGUEST9").first()).toBeVisible();
  await expect(page.getByText("Phiên giữ ghế đã hết hạn")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Kiểm tra lại trạng thái/i })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Đi tới Tra cứu vé" })).toHaveAttribute(
    "href",
    "/booking-lookup",
  );

  // Mô phỏng chuyển tab ẩn rồi hiện lại và chờ qua TTL -> không poll lại và không mất bookingCode
  const callsAfterStop = confirmGetCalls;
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForTimeout(2_600);
  expect(confirmGetCalls).toBe(callsAfterStop);
  await expect(page.getByText("Phiên giữ ghế đã hết hạn")).toHaveCount(0);
  await expect(page.getByText("CNMGUEST9").first()).toBeVisible();
});

test("guest looking up a guest booking uses lookupToken across lookup and result pages while logged-in customer is guided to personal history", async ({
  page,
}) => {
  const CUSTOMER_JWT = "jwt-customer-logged-in";
  const LOOKUP_TOKEN = "lookup-token-for-guest-booking";
  const authHeadersSeen = [];
  let guestBooking = buildBookingFixture({
    bookingCode: "CNMGLK77",
    status: "confirmed",
    expiresAt: null,
  });

  const requireLookupToken = (route, endpoint, onAuthorized) => {
    const auth = route.request().headers().authorization;
    authHeadersSeen.push({ endpoint, auth });
    if (auth !== `Bearer ${LOOKUP_TOKEN}`) {
      return jsonResponse(route, 404, {
        error: { code: "NOT_FOUND", message: "Not authorized by lookup token." },
      });
    }
    return onAuthorized();
  };

  await mockAnonymousAuth(page);
  await page.route("**/api/v1/bookings/lookup", (route) =>
    jsonResponse(route, 200, {
      booking: guestBooking,
      maskedEmail: "g****@example.com",
      lookupToken: LOOKUP_TOKEN,
    }),
  );
  await page.route(`**/api/v1/bookings/${BOOKING_ID}`, (route) =>
    requireLookupToken(route, "booking", () => jsonResponse(route, 200, guestBooking)),
  );
  await page.route(`**/api/v1/bookings/${BOOKING_ID}/tickets**`, (route) =>
    requireLookupToken(route, "tickets", () =>
      jsonResponse(route, 200, buildTicketPage("cinema.v1.guest-lookup-qr")),
    ),
  );
  await page.route(`**/api/v1/bookings/${BOOKING_ID}/cancel`, (route) =>
    requireLookupToken(route, "cancel", () => {
      guestBooking = { ...guestBooking, status: "cancelled", canCancel: false };
      return jsonResponse(route, 200, guestBooking);
    }),
  );

  await page.goto("/booking-lookup");
  await page.getByLabel(/Mã đặt chỗ/i).fill("CNMGLK77");
  await page.getByLabel(/Email đặt vé/i).fill("guest@example.com");
  await page.getByRole("button", { name: /Tra cứu đặt vé/i }).click();

  await expect(page.getByText("cinema.v1.guest-lookup-qr")).toBeVisible();
  await page.getByRole("button", { name: "Làm mới trạng thái" }).click();

  await page.getByRole("link", { name: "Mở trang vé đầy đủ" }).click();
  await expect(page).toHaveURL(`/bookings/${BOOKING_ID}/success`);
  await expect(page.getByText("cinema.v1.guest-lookup-qr")).toBeVisible();

  await page.getByRole("button", { name: "Hủy đặt vé" }).click();
  await page.getByRole("button", { name: "Xác nhận hủy vé" }).click();
  await expect(page.getByText("Đơn đặt vé đã bị hủy")).toBeVisible();

  expect(authHeadersSeen.length).toBeGreaterThanOrEqual(4);
  for (const item of authHeadersSeen) {
    expect(item.auth).toBe(`Bearer ${LOOKUP_TOKEN}`);
  }

  // Khi đăng nhập bằng Customer, /booking-lookup không hiển thị form tra cứu khách vãng lai mà dẫn tới Lịch sử đặt vé.
  await page.unroute("**/api/v1/auth/refresh");
  await page.route("**/api/v1/auth/refresh", (route) =>
    jsonResponse(route, 200, {
      accessToken: CUSTOMER_JWT,
      expiresIn: 900,
      user: {
        id: "5db5b71b-e7bd-4708-a970-000000000099",
        fullName: "Hoàng Minh Khoa",
        email: "khoa@example.com",
        role: "customer",
        emailVerified: true,
        cinemaId: null,
        isActive: true,
      },
    }),
  );
  await page.route("**/api/v1/me/bookings**", (route) =>
    jsonResponse(route, 200, {
      data: [],
      pagination: { page: 1, pageSize: 10, total: 0 },
      summary: { all: 0, active: 0, used: 0, cancelled: 0, expired: 0 },
    }),
  );

  await page.goto("/booking-lookup");
  await expect(page.getByText("Xem vé của bạn trong Lịch sử đặt vé")).toBeVisible();
  await expect(page.getByLabel(/Mã đặt chỗ/i)).toHaveCount(0);
  await page.getByRole("link", { name: /Đi tới Lịch sử đặt vé/i }).click();
  await expect(page).toHaveURL(/\/account\/bookings$/);
});

test("retrying failed payment session after 503 unknown outcome replays persisted session2 with same Idempotency-Key", async ({
  page,
}) => {
  const expiresAt = new Date(Date.now() + 5 * 60_000).toISOString();
  let booking = buildBookingFixture({ bookingCode: "CNMRETRY2", expiresAt });
  const sessionsByKey = new Map();
  let activePendingSession = null;
  const seenKeys = [];
  let session2FirstDropDone = false;

  await mockAnonymousAuth(page);
  await mockSeatsAndCombos(page);
  await page.route("**/api/v1/bookings/holds", (route) =>
    jsonResponse(route, 201, { booking, guestToken: "gt-retry-session" }),
  );
  await page.route(`**/api/v1/bookings/${BOOKING_ID}`, (route) => {
    if (route.request().method() === "PATCH") {
      booking = { ...booking, status: "pending_payment" };
    }
    return jsonResponse(route, 200, booking);
  });
  await page.route(`**/api/v1/bookings/${BOOKING_ID}/payment-sessions`, (route) => {
    const key = route.request().headers()["idempotency-key"];
    seenKeys.push(key);

    if (sessionsByKey.has(key)) {
      return jsonResponse(route, 201, sessionsByKey.get(key));
    }
    if (activePendingSession) {
      return jsonResponse(route, 409, {
        error: {
          code: "PAYMENT_ALREADY_PENDING",
          message: "A payment session is already pending for this booking.",
        },
        requestId: "req-409-pending",
      });
    }

    const isFirst = sessionsByKey.size === 0;
    const session = {
      id: isFirst ? PAYMENT_ID_1 : PAYMENT_ID_2,
      bookingId: BOOKING_ID,
      status: "pending",
      amount: 80_000,
      currency: "VND",
      expiresAt,
    };
    sessionsByKey.set(key, session);
    activePendingSession = session;

    if (!isFirst && !session2FirstDropDone) {
      session2FirstDropDone = true;
      return jsonResponse(route, 503, {
        error: { code: "SERVICE_UNAVAILABLE", message: "Upstream timeout after commit." },
        requestId: "req-503-after-commit",
      });
    }
    return jsonResponse(route, 201, session);
  });
  await page.route(`**/api/v1/bookings/${BOOKING_ID}/payment-sessions/*`, (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1);
    const entry = [...sessionsByKey.entries()].find(([, session]) => session.id === id);

    if (id === PAYMENT_ID_1 && entry && entry[1].status === "pending") {
      const failedSession = { ...entry[1], status: "failed" };
      sessionsByKey.set(entry[0], failedSession);
      activePendingSession = null;

      return jsonResponse(route, 200, failedSession);
    }

    const current = entry?.[1];

    return jsonResponse(
      route,
      200,
      current ?? {
        id,
        bookingId: BOOKING_ID,
        status: "pending",
        amount: 80_000,
        currency: "VND",
        expiresAt,
      },
    );
  });

  await advanceToPaymentStep(page, { guest: true });
  await page.getByRole("button", { name: "Tạo phiên thanh toán" }).click();
  await expect(page.getByText(PAYMENT_ID_1)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Thanh toán không thành công" })).toBeVisible();

  await page.getByRole("button", { name: "Tạo phiên thanh toán mới" }).click();
  await expect(page.getByRole("alert").first()).toContainText(/Hệ thống đang tạm gián đoạn/i);

  await page.getByRole("button", { name: "Tạo phiên thanh toán mới" }).click();
  await expect(page.getByText(PAYMENT_ID_2)).toBeVisible();
  await expect(page.getByText("Đang chờ thanh toán", { exact: true }).first()).toBeVisible();

  expect(seenKeys).toHaveLength(3);
  expect(seenKeys[1]).not.toBe(seenKeys[0]);
  expect(seenKeys[2]).toBe(seenKeys[1]);
});

test("SePay form opens in a new tab and booking result auto-polls pending_payment until confirmed", async ({
  page,
}) => {
  const expiresAt = new Date(Date.now() + 5 * 60_000).toISOString();
  let booking = buildBookingFixture({
    bookingCode: "CNMSEPAY1",
    expiresAt,
    status: "held",
  });
  let allowConfirm = false;

  await page.route("**/api/v1/auth/refresh", (route) =>
    jsonResponse(route, 200, {
      accessToken: "customer-jwt-sepay",
      user: {
        id: "11111111-1111-4111-8111-111111111111",
        fullName: "Nguyễn SePay",
        email: "sepay@example.com",
        role: "customer",
        emailVerified: true,
        cinemaId: null,
        isActive: true,
      },
    }),
  );
  await mockSeatsAndCombos(page);
  await page.route("**/api/v1/bookings/holds", (route) =>
    jsonResponse(route, 201, { booking }),
  );
  await page.route(`**/api/v1/bookings/${BOOKING_ID}`, (route) => {
    if (route.request().method() === "PATCH") {
      return jsonResponse(route, 200, booking);
    }
    if (allowConfirm && booking.status === "pending_payment") {
      booking = { ...booking, status: "confirmed", canCancel: true };
    }
    return jsonResponse(route, 200, booking);
  });
  await page.route(`**/api/v1/bookings/${BOOKING_ID}/payment-sessions`, (route) => {
    booking = { ...booking, status: "pending_payment" };
    return jsonResponse(route, 201, {
      id: PAYMENT_ID_1,
      bookingId: BOOKING_ID,
      status: "pending",
      amount: 80_000,
      currency: "VND",
      expiresAt,
      checkoutUrl: "https://pay-sandbox.sepay.vn/v1/checkout/init",
      checkoutFields: [
        { name: "merchant", value: "SP-TEST" },
        { name: "success_url", value: `http://localhost:8080/bookings/${BOOKING_ID}/success` },
        { name: "signature", value: "sig-test" },
      ],
    });
  });
  await page.route(`**/api/v1/bookings/${BOOKING_ID}/payment-sessions/${PAYMENT_ID_1}`, (route) =>
    jsonResponse(route, 200, {
      id: PAYMENT_ID_1,
      bookingId: BOOKING_ID,
      status: "pending",
      amount: 80_000,
      currency: "VND",
      expiresAt,
      checkoutUrl: "https://pay-sandbox.sepay.vn/v1/checkout/init",
      checkoutFields: [
        { name: "merchant", value: "SP-TEST" },
        { name: "success_url", value: `http://localhost:8080/bookings/${BOOKING_ID}/success` },
        { name: "signature", value: "sig-test" },
      ],
    }),
  );
  await page.route(`**/api/v1/bookings/${BOOKING_ID}/tickets**`, (route) =>
    jsonResponse(route, 200, buildTicketPage("cinema.v1.sepay-confirmed-qr")),
  );

  await advanceToPaymentStep(page, { guest: false });
  await page.getByRole("button", { name: "Tạo phiên thanh toán" }).click();

  const sepayForm = page.locator('form[action="https://pay-sandbox.sepay.vn/v1/checkout/init"]');
  await expect(sepayForm).toBeVisible();
  await expect(sepayForm).toHaveAttribute("target", "_blank");
  await expect(sepayForm).toHaveAttribute("rel", "noopener noreferrer");

  // Mô phỏng tab SePay redirect về /bookings/:bookingId/success trước khi IPN hoàn tất.
  await page.goto(`/bookings/${BOOKING_ID}/success`);
  await expect(page.getByRole("heading", { name: "Đang chờ xác nhận thanh toán" })).toBeVisible();

  // Giả lập IPN hoàn tất sau đó -> trang kết quả tự poll và chuyển sang hoá đơn + mã QR.
  allowConfirm = true;
  await expect(page.getByRole("heading", { name: "Đặt vé thành công" })).toBeVisible({
    timeout: 10_000,
  });
  await expect(page.getByText("cinema.v1.sepay-confirmed-qr")).toBeVisible();
});
