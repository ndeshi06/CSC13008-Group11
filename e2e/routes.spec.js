import { test, expect } from "@playwright/test";
import {
  customerPages,
  adminPages,
  managerPages,
  staffPages,
} from "../apps/web/src/app/routes.js";

const DEMO_MOVIE_ID = "5db5b71b-e7bd-4708-a970-000000000004";
const SECOND_MOVIE_ID = "5db5b71b-e7bd-4708-a970-000000000006";
const ENDED_MOVIE_ID = "5db5b71b-e7bd-4708-a970-000000000007";
const DEMO_SHOWTIME_ID = "5db5b71b-e7bd-4708-a970-000000000020";
const DEMO_CINEMA_ID = "5db5b71b-e7bd-4708-a970-000000000030";
const DEMO_PAIR_ID = "5db5b71b-e7bd-4708-a970-000000000005";

const DEMO_POSTER_SVG =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900"><rect width="100%" height="100%" fill="#183e39"/><text x="50%" y="50%" fill="#f8f9f5" font-size="36" text-anchor="middle" font-family="sans-serif">CINEMA</text></svg>',
  );

async function mockApplicationApi(page) {
  await page.route("**/api/v1/**", async (route) => {
    const requestUrl = new URL(route.request().url());
    const routePath = new URL(page.url()).pathname;
    const role = routePath.startsWith("/admin")
      ? "admin"
      : routePath.startsWith("/manager")
        ? "manager"
        : routePath.startsWith("/staff")
          ? "staff"
          : "customer";
    const user = {
      id: "5db5b71b-e7bd-4708-a970-000000000001",
      fullName: "E2E Customer",
      email: "e2e@example.test",
      role,
      cinemaId: role === "manager" || role === "staff"
        ? "5db5b71b-e7bd-4708-a970-000000000002"
        : null,
      emailVerified: true,
    };
    let body = {
      data: [],
      pagination: {
        page: Number(requestUrl.searchParams.get("page") ?? 1),
        pageSize: Number(requestUrl.searchParams.get("pageSize") ?? 20),
        total: 0,
      },
    };

    if (requestUrl.pathname === "/api/v1/auth/refresh") {
      body = { accessToken: "e2e-access-token", expiresIn: 900, user };
    } else if (requestUrl.pathname === "/api/v1/me") {
      body = user;
    } else if (requestUrl.pathname === "/api/v1/reports/summary") {
      body = { revenue: 0, ticketsSold: 0, occupancyRate: 0 };
    }

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  });
}

const MOCK_MOVIES = [
  {
    id: DEMO_MOVIE_ID,
    title: "Chuyến tàu đêm",
    slug: "chuyen-tau-dem",
    synopsis: "Một chuyến đi bất ngờ qua những ga tàu ven biển.",
    durationMinutes: 105,
    ageRating: "P",
    genres: ["Phiêu lưu"],
    posterUrl: DEMO_POSTER_SVG,
    releaseDate: "2026-12-01",
    status: "now_showing",
  },
  {
    id: SECOND_MOVIE_ID,
    title: "Ga cuối mùa đông",
    slug: "ga-cuoi-mua-dong",
    synopsis: "Hai người bạn gặp lại nhau tại một ga tàu miền núi.",
    durationMinutes: 112,
    ageRating: "T13",
    genres: ["Phiêu lưu", "Tâm lý"],
    posterUrl: DEMO_POSTER_SVG,
    releaseDate: "2026-12-20",
    status: "coming_soon",
  },
  {
    id: ENDED_MOVIE_ID,
    title: "Trạm ký ức",
    slug: "tram-ky-uc",
    synopsis: "Một nhiếp ảnh gia trở về quê nhà để tìm lại những bức ảnh cũ.",
    durationMinutes: 96,
    ageRating: "P",
    genres: ["Tâm lý"],
    posterUrl: DEMO_POSTER_SVG,
    releaseDate: "2026-11-15",
    status: "ended",
  },
];

function buildPaginatedMockMovies(count = 14) {
  const extra = Array.from({ length: Math.max(0, count - MOCK_MOVIES.length) }, (_, idx) => {
    const num = idx + 10;
    return {
      id: `5db5b71b-e7bd-4708-a970-${String(num).padStart(12, "0")}`,
      title: `Phim mẫu số ${num}`,
      slug: `phim-mau-so-${num}`,
      synopsis: `Nội dung phim mẫu ${num}.`,
      durationMinutes: 100 + idx,
      ageRating: "P",
      genres: ["Phiêu lưu"],
      posterUrl: DEMO_POSTER_SVG,
      releaseDate: `2026-10-${String(10 + idx).padStart(2, "0")}`,
      status: "now_showing",
    };
  });
  return [...MOCK_MOVIES, ...extra];
}

async function mockMoviesApi(page, movies = MOCK_MOVIES) {
  await page.route("**/api/v1/movies**", async (route) => {
    const url = new URL(route.request().url());
    const pathname = url.pathname;

    if (/\/api\/v1\/movies\/[^/]+$/.test(pathname)) {
      const id = decodeURIComponent(pathname.split("/").pop());
      const movie = movies.find((item) => item.id === id);
      if (!movie) {
        return route.fulfill({
          status: 404,
          contentType: "application/json",
          body: JSON.stringify({
            error: { code: "NOT_FOUND", message: "Không tìm thấy phim." },
            requestId: "req-e2e-404",
          }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(movie),
      });
    }

    const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
    const status = url.searchParams.get("status") ?? "";
    const sort = url.searchParams.get("sort") ?? "releaseDate";
    const pageNum = Number.parseInt(url.searchParams.get("page") ?? "1", 10) || 1;
    const pageSize = Number.parseInt(url.searchParams.get("pageSize") ?? "12", 10) || 12;

    let filtered = movies.filter((m) => {
      const matchQuery = !q || m.title.toLowerCase().includes(q);
      const matchStatus = !status || m.status === status;
      return matchQuery && matchStatus;
    });

    filtered = [...filtered].sort((a, b) =>
      sort === "title"
        ? a.title.localeCompare(b.title, "vi")
        : b.releaseDate.localeCompare(a.releaseDate),
    );

    const start = (pageNum - 1) * pageSize;
    const paged = filtered.slice(start, start + pageSize);

    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: paged,
        pagination: { page: pageNum, pageSize, total: filtered.length },
      }),
    });
  });
}

async function mockSeatMapApi(page) {
  await page.route("**/api/v1/showtimes/*/seats", async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    const parts = pathname.split("/");
    const showtimeId = decodeURIComponent(parts[parts.length - 2]);
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        showtimeId,
        cinemaId: DEMO_CINEMA_ID,
        version: 1,
        updatedAt: "2026-12-20T12:00:00Z",
        seats: [
          {
            id: "5db5b71b-e7bd-4708-a970-000000000010",
            row: "A",
            number: 1,
            type: "standard",
            pairId: null,
            status: "available",
            price: 80000,
          },
          {
            id: "5db5b71b-e7bd-4708-a970-000000000011",
            row: "A",
            number: 2,
            type: "vip",
            pairId: null,
            status: "available",
            price: 95000,
          },
          {
            id: "5db5b71b-e7bd-4708-a970-000000000012",
            row: "B",
            number: 1,
            type: "couple",
            pairId: DEMO_PAIR_ID,
            status: "available",
            price: 110000,
          },
          {
            id: "5db5b71b-e7bd-4708-a970-000000000013",
            row: "B",
            number: 2,
            type: "couple",
            pairId: DEMO_PAIR_ID,
            status: "available",
            price: 110000,
          },
        ],
      }),
    });
  });
}

const routes = [
  ...customerPages.map((p) => ["/" + p.path, p.title]),
  ...[
    ["admin", adminPages],
    ["manager", managerPages],
    ["staff", staffPages],
  ].flatMap(([base, pages]) =>
    pages.map((p) => [`/${base}${p.path ? "/" + p.path : ""}`, p.title]),
  ),
];

test.beforeEach(async ({ page }) => {
  await mockApplicationApi(page);
});

function expectedRouteHeading(path, title) {
  if (path === "/movies/:movieId") return MOCK_MOVIES[0].title;
  if (path === "/auth/register") return "Tạo tài khoản";
  return title;
}

for (const [path, title] of routes) {
  test(`direct route and reload: ${path}`, async ({ page }) => {
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    await mockMoviesApi(page);
    await mockSeatMapApi(page);

    const expectedHeading = expectedRouteHeading(path, title);

    await page.goto(
      path
        .replace(":movieId", DEMO_MOVIE_ID)
        .replace(":showtimeId", DEMO_SHOWTIME_ID)
        .replace(":bookingId", "demo-booking"),
    );
    await expect(
      page.getByRole("heading", { level: 1, name: expectedHeading, exact: true }),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole("heading", { level: 1, name: expectedHeading, exact: true }),
    ).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test("admin can open a scoped booking detail from the operations list", async ({ page }) => {
  const bookingId = "5db5b71b-e7bd-4708-a970-000000000099";
  let cancelled = false;
  let cancellationKey = "";
  await page.route("**/api/v1/management/bookings**", async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() === "POST") {
      cancelled = true;
      cancellationKey = route.request().headers()["idempotency-key"];
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ id: bookingId, bookingCode: "CNM12345", status: "cancelled" }),
      });
    }
    const bookingStatus = cancelled ? "cancelled" : "confirmed";
    const body = url.pathname.endsWith(`/${bookingId}`)
      ? {
        booking: {
          id: bookingId,
          bookingCode: "CNM12345",
          showtimeId: DEMO_SHOWTIME_ID,
          status: bookingStatus,
          seatIds: ["5db5b71b-e7bd-4708-a970-000000000010"],
          combos: [{ comboId: "5db5b71b-e7bd-4708-a970-000000000011", name: "Combo đôi", quantity: 1, unitPrice: 120000 }],
          total: 215000,
          currency: "VND",
          expiresAt: null,
          canCancel: !cancelled,
          createdAt: "2026-12-20T12:00:00Z",
        },
        showtime: {
          movieTitle: "Chuyến tàu đêm",
          cinemaId: "5db5b71b-e7bd-4708-a970-000000000002",
          roomId: "5db5b71b-e7bd-4708-a970-000000000003",
          roomName: "Phòng 1",
          startsAt: "2026-12-22T12:00:00Z",
          endsAt: "2026-12-22T14:00:00Z",
          format: "2D",
          status: "on_sale",
        },
        seats: [{
          id: "5db5b71b-e7bd-4708-a970-000000000010",
          label: "A1",
          type: "standard",
          ticketId: "5db5b71b-e7bd-4708-a970-000000000012",
          checkedInAt: null,
        }],
      }
      : {
        data: [{
          id: bookingId,
          bookingCode: "CNM12345",
          showtimeId: DEMO_SHOWTIME_ID,
          status: bookingStatus,
          seatIds: ["5db5b71b-e7bd-4708-a970-000000000010"],
          combos: [],
          total: 215000,
          currency: "VND",
          expiresAt: null,
          canCancel: !cancelled,
          createdAt: "2026-12-20T12:00:00Z",
        }],
        pagination: { page: 1, pageSize: 20, total: 1 },
      };
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  });

  await page.goto("/admin/bookings");
  await expect(page.getByRole("heading", { level: 1, name: "Quản lý đặt chỗ" })).toBeVisible();
  await page.getByRole("button", { name: "Xem chi tiết" }).click();
  await expect(page.getByRole("heading", { level: 3, name: "Chuyến tàu đêm" })).toBeVisible();
  await expect(page.getByText("A1 · standard · chưa check-in")).toBeVisible();
  await expect(page.getByText("Combo đôi × 1 · 120.000 đ")).toBeVisible();
  page.on("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Hủy booking" }).click();
  await expect.poll(() => cancelled).toBe(true);
  await expect.poll(() => cancellationKey).toMatch(/^[0-9a-f-]{36}$/i);
  await expect(page.getByRole("button", { name: "Hủy booking" })).toHaveCount(0);
});

test("admin can create a movie genre with the structured workspace form", async ({ page }) => {
  const created = [];
  await page.route("**/api/v1/admin/genres**", async (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON();
      created.push(body);
      return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ id: "genre-1", ...body }) });
    }
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ data: [], pagination: { page: 1, pageSize: 20, total: 0 } }),
    });
  });

  await page.goto("/admin/genres");
  await page.getByText("Thêm thể loại", { exact: true }).click();
  await page.getByLabel("Tên thể loại").fill("Khoa học viễn tưởng");
  await page.getByRole("button", { name: "Tạo mới" }).click();
  await expect.poll(() => created).toEqual([{ name: "Khoa học viễn tưởng" }]);
  await expect(page.getByRole("status").filter({ hasText: "Đã lưu thay đổi." })).toBeVisible();
});

test("manager creates a showtime from scoped cinema and room choices", async ({ page }) => {
  const cinemaId = "5db5b71b-e7bd-4708-a970-000000000002";
  const movieId = "5db5b71b-e7bd-4708-a970-000000000004";
  const roomId = "5db5b71b-e7bd-4708-a970-000000000003";
  let createdPayload;
  await page.route("**/api/v1/movies**", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ data: [{ id: movieId, title: "Chuyến tàu đêm", status: "now_showing" }], pagination: { page: 1, pageSize: 100, total: 1 } }),
  }));
  await page.route("**/api/v1/cinemas**", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ data: [{ id: cinemaId, name: "Rạp Quận 1" }], pagination: { page: 1, pageSize: 100, total: 1 } }),
  }));
  await page.route("**/api/v1/management/rooms**", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ data: [{ id: roomId, cinemaId, name: "Phòng 1", supportedFormats: ["2D"], isActive: true }], pagination: { page: 1, pageSize: 100, total: 1 } }),
  }));
  await page.route("**/api/v1/management/showtimes**", async (route) => {
    if (route.request().method() === "POST") {
      createdPayload = route.request().postDataJSON();
      return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ id: "showtime-1" }) });
    }
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ data: [], pagination: { page: 1, pageSize: 20, total: 0 } }),
    });
  });

  await page.goto("/manager/showtimes");
  await page.getByText("Lập suất chiếu nháp", { exact: true }).click();
  await page.getByLabel("Phim").selectOption(movieId);
  await expect(page.getByText("Rạp Quận 1", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Cụm rạp")).toHaveCount(0);
  await page.getByLabel("Phòng chiếu").selectOption(roomId);
  await page.getByLabel("Giờ bắt đầu").fill("2026-12-23T20:00");
  await page.getByLabel("Định dạng").selectOption("2D");
  await page.getByRole("button", { name: "Tạo suất chiếu" }).click();
  await expect.poll(() => createdPayload?.roomId).toBe(roomId);
  await expect.poll(() => createdPayload?.cinemaId).toBe(cinemaId);
  expect(Number.isNaN(Date.parse(createdPayload.startsAt))).toBe(false);
  await expect(page.getByRole("status").filter({ hasText: "Đã cập nhật suất chiếu." })).toBeVisible();
});

test("admin builds a room seat layout by row using labeled controls", async ({ page }) => {
  const roomId = "5db5b71b-e7bd-4708-a970-000000000003";
  const cinemaId = "5db5b71b-e7bd-4708-a970-000000000002";
  let savedLayout;
  await page.route("**/api/v1/admin/rooms**", async (route) => {
    if (new URL(route.request().url()).pathname.endsWith("/seats")) {
      if (route.request().method() === "PUT") {
        savedLayout = route.request().postDataJSON();
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ roomId, seats: savedLayout.seats }) });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ roomId, seats: [] }) });
    }
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: [{ id: roomId, cinemaId, name: "Phòng 1", supportedFormats: ["2D"], isActive: true }],
        pagination: { page: 1, pageSize: 20, total: 1 },
      }),
    });
  });

  await page.goto("/admin/rooms");
  await page.getByRole("button", { name: "Sửa" }).click();
  await page.getByText("Thay sơ đồ ghế", { exact: true }).click();
  await page.getByRole("button", { name: "Thêm dãy ghế" }).click();
  await page.getByLabel("Hàng dãy 1").fill("A");
  await page.getByLabel("Số ghế đầu tiên dãy 1").fill("1");
  await page.getByLabel("Số ghế dãy 1").fill("10");
  await page.getByLabel("Loại ghế dãy 1").selectOption("standard");
  await page.getByRole("button", { name: "Lưu sơ đồ ghế" }).click();
  await expect.poll(() => savedLayout?.seats.length).toBe(10);
  expect(savedLayout.roomId).toBe(roomId);
  expect(savedLayout.seats[0]).toMatchObject({ row: "A", number: 1, type: "standard", pairId: null, isActive: true });
});

test("admin keeps disabled seats disabled when saving another row", async ({ page }) => {
  const roomId = "5db5b71b-e7bd-4708-a970-000000000003";
  const cinemaId = "5db5b71b-e7bd-4708-a970-000000000002";
  let savedLayout;
  await page.route("**/api/v1/admin/rooms**", async (route) => {
    if (new URL(route.request().url()).pathname.endsWith("/seats")) {
      if (route.request().method() === "PUT") {
        savedLayout = route.request().postDataJSON();
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ roomId, seats: savedLayout.seats }) });
      }
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ roomId, seats: [
          { id: "5db5b71b-e7bd-4708-a970-000000000011", row: "A", number: 1, type: "standard", pairId: null, isActive: false },
          { id: "5db5b71b-e7bd-4708-a970-000000000012", row: "A", number: 2, type: "standard", pairId: null, isActive: true },
        ] }),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: [{ id: roomId, cinemaId, name: "Phòng 1", supportedFormats: ["2D"], isActive: true }],
        pagination: { page: 1, pageSize: 20, total: 1 },
      }),
    });
  });

  await page.goto("/admin/rooms");
  await page.getByRole("button", { name: "Sửa" }).click();
  await page.getByText("Thay sơ đồ ghế", { exact: true }).click();
  const activeControls = page.getByLabel("Ghế đang hoạt động");
  await expect(activeControls).toHaveCount(2);
  await expect(activeControls.nth(0)).not.toBeChecked();
  await expect(activeControls.nth(1)).toBeChecked();
  await page.getByRole("button", { name: "Thêm dãy ghế" }).click();
  await page.getByLabel("Hàng dãy 3").fill("B");
  await page.getByLabel("Số ghế đầu tiên dãy 3").fill("1");
  await page.getByLabel("Số ghế dãy 3").fill("2");
  await page.getByRole("button", { name: "Lưu sơ đồ ghế" }).click();

  await expect.poll(() => savedLayout?.seats.length).toBe(4);
  expect(savedLayout.seats.find((seat) => seat.row === "A" && seat.number === 1).isActive).toBe(false);
  expect(savedLayout.seats.find((seat) => seat.row === "A" && seat.number === 2).isActive).toBe(true);
  expect(savedLayout.seats.filter((seat) => seat.row === "B").every((seat) => seat.isActive)).toBe(true);
});

test("account booking history shows combos and cancels only eligible bookings", async ({ page }) => {
  const bookingId = "5db5b71b-e7bd-4708-a970-000000000101";
  let cancelled = false;
  let historyRequests = 0;
  const cancellationKeys = [];
  page.on("dialog", (dialog) => dialog.accept());
  await page.route("**/api/v1/me/bookings*", async (route) => {
    historyRequests += 1;
    const booking = {
      id: bookingId,
      bookingCode: "CINEMA123",
      showtimeId: DEMO_SHOWTIME_ID,
      status: cancelled ? "cancelled" : "confirmed",
      seatIds: ["5db5b71b-e7bd-4708-a970-000000000010"],
      combos: [{ comboId: "5db5b71b-e7bd-4708-a970-000000000102", name: "Combo đôi", quantity: 2, unitPrice: 95000 }],
      total: 270000,
      currency: "VND",
      expiresAt: null,
      canCancel: !cancelled,
      createdAt: "2026-12-18T10:00:00.000Z",
    };
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ data: [booking], pagination: { page: 1, pageSize: 10, total: 1 } }),
    });
  });
  await page.route(`**/api/v1/bookings/${bookingId}/cancel`, async (route) => {
    cancellationKeys.push(route.request().headers()["idempotency-key"]);
    cancelled = true;
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        id: bookingId,
        bookingCode: "CINEMA123",
        showtimeId: DEMO_SHOWTIME_ID,
        status: "cancelled",
        seatIds: ["5db5b71b-e7bd-4708-a970-000000000010"],
        combos: [{ comboId: "5db5b71b-e7bd-4708-a970-000000000102", name: "Combo đôi", quantity: 2, unitPrice: 95000 }],
        total: 270000,
        currency: "VND",
        expiresAt: null,
        canCancel: false,
        createdAt: "2026-12-18T10:00:00.000Z",
      }),
    });
  });

  await page.goto("/account/bookings");
  await expect(page.getByRole("heading", { level: 1, name: "Lịch sử đặt vé" })).toBeVisible();
  await expect(page.getByText("Combo đôi × 2")).toBeVisible();
  await page.getByRole("button", { name: "Hủy đặt vé" }).click();
  await page.getByRole("button", { name: "Xác nhận hủy vé" }).click();
  await expect(page.getByText("Đã hủy")).toBeVisible();
  await expect(page.getByRole("button", { name: "Hủy đặt vé" })).toHaveCount(0);
  expect(historyRequests).toBeGreaterThan(0);
  expect(cancellationKeys).toHaveLength(1);
  expect(cancellationKeys[0]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test("switches account identities in one tab without reusing the previous profile cache", async ({ page }) => {
  await page.unroute("**/api/v1/**");
  const users = {
    "first@example.test": { id: "user-first", fullName: "First User", email: "first@example.test", role: "customer", emailVerified: true },
    "second@example.test": { id: "user-second", fullName: "Second User", email: "second@example.test", role: "customer", emailVerified: true },
  };
  const requests = [];
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const body = request.postDataJSON?.() ?? {};
    let status = 200;
    let payload = {};
    if (url.pathname === "/api/v1/auth/refresh") {
      status = 401;
      payload = { error: { code: "UNAUTHENTICATED", message: "No session" } };
    } else if (url.pathname === "/api/v1/auth/login") {
      const user = users[body.email];
      payload = { accessToken: `token-${body.email}`, expiresIn: 900, user };
    } else if (url.pathname === "/api/v1/auth/logout") {
      status = 204;
    } else if (url.pathname === "/api/v1/me") {
      const token = request.headers().authorization;
      const user = Object.values(users).find((item) => token === `Bearer token-${item.email}`);
      requests.push({ token, email: user?.email });
      payload = user;
    }
    await route.fulfill({ status, contentType: "application/json", body: status === 204 ? "" : JSON.stringify(payload) });
  });

  let documents = 0;
  page.on("request", (request) => { if (request.resourceType() === "document") documents += 1; });
  await page.goto("/auth/login");
  await page.getByLabel("Email").fill("first@example.test");
  await page.getByLabel("Mật khẩu").fill("password-one");
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.getByRole("button", { name: "First User" }).click();
  await page.getByRole("menuitem", { name: "Hồ sơ cá nhân" }).click();
  await expect(page).toHaveURL(/\/account\/profile$/);
  await expect(page.getByText("first@example.test").first()).toBeVisible();
  await page.getByRole("button", { name: "First User" }).click();
  await page.getByRole("menuitem", { name: "Đăng xuất" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Đăng nhập" })).toBeVisible();
  await page.getByLabel("Email").fill("second@example.test");
  await page.getByLabel("Mật khẩu").fill("password-two");
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await expect(page).toHaveURL(/\/account\/profile$/);
  await expect(page.getByText("second@example.test").first()).toBeVisible();
  expect(requests[0].email).toBe("first@example.test");
  expect(requests.at(-1).email).toBe("second@example.test");
  expect(requests.every(({ token, email }) => token === `Bearer token-${email}`)).toBe(true);
  expect(documents).toBe(1);
});

test("delays login until the browser has applied an in-flight refresh cookie", async ({ page }) => {
  let releaseRefresh;
  let markRefreshStarted;
  const refreshGate = new Promise((resolve) => { releaseRefresh = resolve; });
  const refreshStarted = new Promise((resolve) => { markRefreshStarted = resolve; });
  let loginStarted = false;
  let cookieAtLogin;
  await page.context().addCookies([{
    name: "refreshToken",
    value: "refresh-A",
    domain: "127.0.0.1",
    path: "/",
    httpOnly: true,
    sameSite: "Strict",
  }]);
  await page.route("**/api/v1/auth/refresh", async (route) => {
    markRefreshStarted();
    await refreshGate;
    await route.fulfill({
      status: 200,
      headers: { "Set-Cookie": "refreshToken=refresh-A-rotated; Path=/; HttpOnly; SameSite=Strict" },
      contentType: "application/json",
      body: JSON.stringify({ accessToken: "token-refresh-A", user: { id: "user-A", role: "customer", email: "a@example.test" } }),
    });
  });
  await page.route("**/api/v1/auth/login", async (route) => {
    loginStarted = true;
    cookieAtLogin = (await route.request().allHeaders()).cookie;
    await route.fulfill({
      status: 200,
      headers: { "Set-Cookie": "refreshToken=refresh-B; Path=/; HttpOnly; SameSite=Strict" },
      contentType: "application/json",
      body: JSON.stringify({ accessToken: "token-B", user: { id: "user-B", role: "customer", email: "b@example.test" } }),
    });
  });
  await page.route("**/api/v1/me", async (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ id: "user-B", role: "customer", email: "b@example.test", emailVerified: true }),
  }));

  await page.goto("/auth/login");
  await refreshStarted;
  await page.getByLabel("Email").fill("b@example.test");
  await page.getByLabel("Mật khẩu").fill("password-b");
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await page.waitForTimeout(50);
  expect(loginStarted).toBe(false);

  releaseRefresh();
  await expect(page).toHaveURL(/\/$/);
  await expect.poll(() => loginStarted).toBe(true);
  expect(cookieAtLogin).toContain("refreshToken=refresh-A-rotated");
  await expect.poll(async () => (await page.context().cookies("http://127.0.0.1:5173"))
    .find((cookie) => cookie.name === "refreshToken")).toMatchObject({
    value: "refresh-B",
    httpOnly: true,
  });
  expect(await page.evaluate(() => document.cookie)).not.toContain("refreshToken");
});

test("home navigation and unknown route", async ({ page }) => {
  await mockMoviesApi(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "Hẹn nhau",
  );
  await page
    .getByRole("navigation", { name: "Điều hướng chính" })
    .getByRole("link", { name: "Phim", exact: true })
    .click();
  await expect(page).toHaveURL(/\/movies$/);
  await page.goto("/does-not-exist");
  await expect(
    page.getByRole("heading", { name: "Không tìm thấy trang" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Về trang chủ" }).click();
  await expect(page).toHaveURL("/");
});

test("movies list, search/filter URL persistence, detail and showtimes link", async ({
  page,
}) => {
  await mockMoviesApi(page);

  await page.route("**/api/v1/showtimes/movies**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: [{
          id: DEMO_MOVIE_ID,
          title: "Chuyến tàu đêm",
          status: "now_showing",
        }],
      }),
    });
  });
  await page.goto("/movies");

  await expect(
    page.getByRole("heading", { level: 1, name: "Khám phá phim" }),
  ).toBeVisible();
  await expect(page.getByAltText("Poster phim Chuyến tàu đêm")).toBeVisible();

  // Autocomplete & search persisted in URL across reload
  const searchBox = page.getByLabel("Tìm theo tên phim");
  await searchBox.fill("Chuyến");
  await expect(
    page.getByRole("listbox", { name: "Gợi ý phim" }).getByText("Chuyến tàu đêm"),
  ).toBeVisible();

  await page.getByRole("button", { name: "Tìm kiếm", exact: true }).click();
  await expect(page).toHaveURL(/q=Chuy/);
  await page.getByLabel("Trạng thái").selectOption("now_showing");
  await expect(page).toHaveURL(/status=now_showing/);

  await page.reload();
  await expect(page.getByLabel("Tìm theo tên phim")).toHaveValue("Chuyến");
  await expect(page.getByLabel("Trạng thái")).toHaveValue("now_showing");
  await expect(page.getByRole("heading", { level: 2, name: "Chuyến tàu đêm" })).toBeVisible();
  await expect(page.getByText("Ga cuối mùa đông")).toHaveCount(0);

  // Navigate to detail, verify back-link preserves catalog filters, then go to showtimes
  await page.getByRole("link", { name: "Chuyến tàu đêm", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/movies/${DEMO_MOVIE_ID}$`));
  await expect(
    page.getByRole("heading", { level: 1, name: "Chuyến tàu đêm" }),
  ).toBeVisible();
  await expect(page.getByAltText("Poster phim Chuyến tàu đêm")).toBeVisible();

  await page.getByRole("link", { name: /Quay lại danh sách phim/i }).click();
  await expect(page).toHaveURL(/\/movies\?.*q=Chuy.*status=now_showing/);

  await page.getByRole("link", { name: "Chuyến tàu đêm", exact: true }).click();
  await page.getByRole("link", { name: /Xem lịch chiếu phim này/i }).click();
  await expect(page).toHaveURL(new RegExp(`/showtimes\\?movieId=${DEMO_MOVIE_ID}$`));
});

test("showtimes deep link preserves movieId after reload", async ({
  page,
}, testInfo) => {
  await mockMoviesApi(page);
  await page.route("**/api/v1/showtimes/movies**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: [{
          id: DEMO_MOVIE_ID,
          title: "Chuyến tàu đêm",
          status: "now_showing",
        }],
      }),
    });
  });

  const showtimesUrl = `/showtimes?movieId=${DEMO_MOVIE_ID}`;

  await page.goto(showtimesUrl);

  await expect(page).toHaveURL(
    new RegExp(`/showtimes\\?movieId=${DEMO_MOVIE_ID}$`),
  );

  await expect(
    page.getByRole("heading", { level: 1, name: "Lịch chiếu" }),
  ).toBeVisible();

  await page.screenshot({
    path: testInfo.outputPath("showtimes-deep-link.png"),
    fullPage: true,
  });

  await page.reload();

  await expect(page).toHaveURL(
    new RegExp(`/showtimes\\?movieId=${DEMO_MOVIE_ID}$`),
  );

  await expect(
    page.getByRole("heading", { level: 1, name: "Lịch chiếu" }),
  ).toBeVisible();
});

test("showtimes movie filter only lists movies with matching showtimes", async ({ page }) => {
  await mockMoviesApi(page);

  await page.route("**/api/v1/cinemas**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: [{ id: DEMO_CINEMA_ID, name: "Rạp mẫu", city: "TP. Hồ Chí Minh" }],
        pagination: { page: 1, pageSize: 100, total: 1 },
      }),
    });
  });

  await page.route("**/api/v1/showtimes/movies**", async (route) => {
    const url = new URL(route.request().url());
    const cinemaId = url.searchParams.get("cinemaId");
    const date = url.searchParams.get("date");
    let data = MOCK_MOVIES.filter((movie) => movie.status !== "ended");
    if (date === "2026-12-25") data = [MOCK_MOVIES[0]];
    if (cinemaId === DEMO_CINEMA_ID) data = [MOCK_MOVIES[1]];
    if (date === "2026-12-25" && cinemaId === DEMO_CINEMA_ID) data = [];
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ data: data.map(({ id, title, status }) => ({ id, title, status })) }),
    });
  });

  await page.route(/\/api\/v1\/showtimes(?:\?.*)?$/, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ data: [], pagination: { page: 1, pageSize: 20, total: 0 } }),
    });
  });

  await page.goto("/showtimes");
  const movieFilter = page.getByLabel("Phim", { exact: true });
  await expect(movieFilter.locator("option")).toHaveCount(3);

  await page.getByLabel("Ngày chiếu", { exact: true }).fill("2026-12-25");
  await expect(movieFilter.locator("option")).toHaveCount(2);
  await expect(movieFilter.locator("option").nth(1)).toHaveText(MOCK_MOVIES[0].title);

  await page.getByLabel("Rạp chiếu", { exact: true }).selectOption(DEMO_CINEMA_ID);
  await expect(movieFilter.locator("option")).toHaveCount(1);
  await expect(
    page.getByRole("heading", {
      level: 2,
      name: "Không tìm thấy phim có suất chiếu phù hợp với bộ lọc hiện tại.",
    }),
  ).toBeVisible();

  // Repeatedly change the active filters and ensure the options follow the latest combination.
  await page.getByLabel("Rạp chiếu", { exact: true }).selectOption("");
  await expect(movieFilter.locator("option")).toHaveCount(2);
  await expect(movieFilter.locator("option").nth(1)).toHaveText(MOCK_MOVIES[0].title);

  await page.getByLabel("Ngày chiếu", { exact: true }).fill("2026-12-26");
  await expect(movieFilter.locator("option")).toHaveCount(3);

  await page.getByLabel("Ngày chiếu", { exact: true }).fill("");
  await expect(movieFilter.locator("option")).toHaveCount(3);
});

test("movies keyboard autocomplete, pagination recovery, invalid UUID and ended movie", async ({
  page,
}) => {
  const movieRequests = [];
  page.on("request", (req) => {
    if (req.url().includes("/api/v1/movies")) movieRequests.push(req.url());
  });
  await mockMoviesApi(page, buildPaginatedMockMovies(14));

  // Malformed UUID should not issue an API request
  await page.goto("/movies/not-a-valid-uuid");
  await expect(
    page.getByRole("heading", { level: 1, name: "Đường dẫn phim không hợp lệ" }),
  ).toBeVisible();
  expect(movieRequests).toEqual([]);

  // Ended movie hides showtimes CTA
  await page.goto(`/movies/${ENDED_MOVIE_ID}`);
  await expect(
    page.getByRole("heading", { level: 1, name: "Trạm ký ức" }),
  ).toBeVisible();
  await expect(page.getByText(/đã kết thúc lịch chiếu/i)).toBeVisible();
  await expect(page.getByRole("link", { name: /Xem lịch chiếu/i })).toHaveCount(0);

  // Pagination & out-of-range page recovery
  await page.goto("/movies?page=99");
  await expect(page).toHaveURL(/\/movies\?page=2$/);
  await expect(page.getByText("Trang 2 / 2")).toBeVisible();

  await page.getByRole("button", { name: /Trang trước/i }).click();
  await expect(page).toHaveURL(/\/movies$/);
  await expect(page.getByText("Trang 1 / 2")).toBeVisible();

  // Keyboard autocomplete: ArrowDown + Enter selects movie
  const searchBox = page.getByLabel("Tìm theo tên phim");
  await searchBox.fill("Chuyến");
  const option = page.getByRole("option", { name: /Chuyến tàu đêm/i });
  await expect(option).toBeVisible();
  await searchBox.press("ArrowDown");
  await expect(option).toHaveAttribute("aria-selected", "true");
  await searchBox.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/movies/${DEMO_MOVIE_ID}$`));
});

test("movies empty, API error and 404 detail states", async ({ page }) => {
  await mockMoviesApi(page);
  await page.goto("/movies?q=khong-co-phim-nay");
  await expect(
    page.getByRole("heading", { level: 2, name: "Không tìm thấy bộ phim phù hợp" }),
  ).toBeVisible();

  await page.goto("/movies/00000000-0000-0000-0000-000000000000");
  await expect(
    page.getByRole("heading", { level: 1, name: "Không tìm thấy phim" }),
  ).toBeVisible();

  await page.unroute("**/api/v1/movies**");
  await page.route("**/api/v1/movies**", (route) =>
    route.fulfill({
      status: 500,
      contentType: "application/json",
      body: JSON.stringify({
        error: { code: "INTERNAL_ERROR", message: "Máy chủ tạm bận." },
        requestId: "req-e2e-500",
      }),
    }),
  );
  await page.goto("/movies");
  await expect(
    page.getByRole("heading", { level: 2, name: "Không thể tải danh sách phim" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /Thử lại/i })).toBeVisible();
});

for (const width of [360, 768, 1280]) {
  test(`layout and navigation at ${width}px`, async ({ page }) => {
    await mockMoviesApi(page);
    await mockSeatMapApi(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);

    await page
      .getByRole("navigation", { name: "Điều hướng chính" })
      .getByRole("link", { name: "Phim", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Khám phá phim" }),
    ).toBeVisible();
    await expect(page.getByAltText("Poster phim Chuyến tàu đêm")).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);

    await page.goto(`/movies/${DEMO_MOVIE_ID}`);
    await expect(
      page.getByRole("heading", { level: 1, name: "Chuyến tàu đêm" }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);

    await page
      .getByRole("navigation", { name: "Điều hướng chính" })
      .getByRole("link", { name: "Lịch chiếu", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Lịch chiếu" }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);

    await page.goto(`/booking/${DEMO_SHOWTIME_ID}/seats`);
    await expect(
      page.getByRole("heading", { level: 1, name: "Chọn ghế" }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /Ghế A1,/i })).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });
}

test("home page uses the window width and keeps the phone menu on one row", async ({ page }) => {
  await page.route("**/api/v1/auth/refresh", (route) =>
    route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({ error: { code: "UNAUTHENTICATED", message: "No session" } }),
    }),
  );
  await page.setViewportSize({ width: 1512, height: 823 });
  await page.goto("/");
  const hero = page.locator(".home-hero-bar");
  await expect(hero).toBeVisible();
  expect((await hero.boundingBox()).width).toBeGreaterThan(1512 * 0.8);
  await expect(hero.getByRole("link", { name: "Xem lịch chiếu" })).toBeVisible();
  await expect(hero.getByRole("combobox")).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  const nav = page.getByRole("navigation", { name: "Điều hướng chính" });
  const first = await nav.getByRole("link", { name: "Lịch chiếu" }).boundingBox();
  const last = await nav.getByRole("link", { name: "Tra cứu vé" }).boundingBox();
  expect(Math.abs(first.y - last.y)).toBeLessThan(4);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
});

test("Swagger UI renders the OpenAPI contract at /api-docs", async ({ page }) => {
  await page.goto("/api-docs");
  await expect(page.locator(".swagger-ui .info .title")).toContainText(
    "Cinema Ticket Booking",
  );
  await expect(page.locator(".swagger-ui")).toContainText("/api/v1");
});
