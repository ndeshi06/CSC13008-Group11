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
const DEMO_CINEMA_ID = "5db5b71b-e7bd-4708-a970-000000000001";
const SECOND_CINEMA_ID = "5db5b71b-e7bd-4708-a970-000000000060";
const DEMO_SHOWTIME_ID = "5db5b71b-e7bd-4708-a970-000000000020";
const SECOND_SHOWTIME_ID = "5db5b71b-e7bd-4708-a970-000000000023";
const ROLLOVER_SHOWTIME_ID = "5db5b71b-e7bd-4708-a970-000000000024";

const MOCK_CINEMAS = [
  {
    id: DEMO_CINEMA_ID,
    name: "Cinema Demo",
    address: "12 Nguyễn Văn Cừ",
    city: "TP. Hồ Chí Minh",
  },
  {
    id: SECOND_CINEMA_ID,
    name: "Cinema Demo Đà Nẵng",
    address: "45 Bạch Đằng",
    city: "Đà Nẵng",
  },
];

const MOCK_SHOWTIMES = [
  {
    id: ROLLOVER_SHOWTIME_ID,
    movieId: DEMO_MOVIE_ID,
    cinemaId: DEMO_CINEMA_ID,
    roomId: "5db5b71b-e7bd-4708-a970-000000000002",
    roomName: "Phòng 1",
    // 17:30Z on 14/12 = 00:30 on 15/12 in Asia/Ho_Chi_Minh (day rollover!)
    startsAt: "2026-12-14T17:30:00.000Z",
    endsAt: "2026-12-14T19:15:00.000Z",
    format: "2D",
    status: "on_sale",
    fromPrice: 80000,
  },
  {
    id: DEMO_SHOWTIME_ID,
    movieId: DEMO_MOVIE_ID,
    cinemaId: DEMO_CINEMA_ID,
    roomId: "5db5b71b-e7bd-4708-a970-000000000002",
    roomName: "Phòng 1",
    // 12:00Z = 19:00 in Asia/Ho_Chi_Minh
    startsAt: "2026-12-15T12:00:00.000Z",
    endsAt: "2026-12-15T13:45:00.000Z",
    format: "2D",
    status: "on_sale",
    fromPrice: 80000,
  },
  {
    id: SECOND_SHOWTIME_ID,
    movieId: SECOND_MOVIE_ID,
    cinemaId: SECOND_CINEMA_ID,
    roomId: "5db5b71b-e7bd-4708-a970-000000000061",
    roomName: "Phòng 1",
    // 08:30Z = 15:30 in Asia/Ho_Chi_Minh
    startsAt: "2026-12-15T08:30:00.000Z",
    endsAt: "2026-12-15T10:22:00.000Z",
    format: "3D",
    status: "on_sale",
    fromPrice: 105000,
  },
];

const DEMO_POSTER_SVG =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900"><rect width="100%" height="100%" fill="#183e39"/><text x="50%" y="50%" fill="#f8f9f5" font-size="36" text-anchor="middle" font-family="sans-serif">CINEMA</text></svg>',
  );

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

function toVietnamDateTime(isoString) {
  const date = new Date(isoString);
  const datePart = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
  const timePart = new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
  return { datePart, timePart };
}

async function mockShowtimesApi(
  page,
  {
    showtimes = MOCK_SHOWTIMES,
    cinemas = MOCK_CINEMAS,
    cinemasStatus = 200,
    onShowtimeRequest,
  } = {},
) {
  await page.route("**/api/v1/cinemas**", async (route) => {
    if (cinemasStatus !== 200) {
      return route.fulfill({
        status: cinemasStatus,
        contentType: "application/json",
        body: JSON.stringify({
          error: {
            code: cinemasStatus === 404 ? "NOT_FOUND" : "INTERNAL_ERROR",
            message: cinemasStatus === 404 ? "Route not found." : "Cinema lookup failed.",
          },
          requestId: `req-cinemas-${cinemasStatus}`,
        }),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: cinemas,
        pagination: { page: 1, pageSize: 100, total: cinemas.length },
      }),
    });
  });

  await page.route("**/api/v1/showtimes**", async (route) => {
    const url = new URL(route.request().url());
    onShowtimeRequest?.(url);

    const movieId = url.searchParams.get("movieId") ?? "";
    const cinemaId = url.searchParams.get("cinemaId") ?? "";
    const date = url.searchParams.get("date") ?? "";
    const format = url.searchParams.get("format") ?? "";
    const timeFrom = url.searchParams.get("timeFrom") ?? "";
    const timeTo = url.searchParams.get("timeTo") ?? "";
    const pageNum = Number.parseInt(url.searchParams.get("page") ?? "1", 10) || 1;
    const pageSize = Number.parseInt(url.searchParams.get("pageSize") ?? "20", 10) || 20;

    const filtered = showtimes.filter((item) => {
      if (movieId && item.movieId !== movieId) return false;
      if (cinemaId && item.cinemaId !== cinemaId) return false;
      if (format && item.format !== format) return false;
      const { datePart, timePart } = toVietnamDateTime(item.startsAt);
      if (date && datePart !== date) return false;
      if (timeFrom && timePart < timeFrom) return false;
      if (timeTo && timePart > timeTo) return false;
      return true;
    });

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

for (const [path, title] of routes) {
  test(`direct route and reload: ${path}`, async ({ page }) => {
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    await mockMoviesApi(page);
    await mockShowtimesApi(page);

    const expectedHeading =
      path === "/movies/:movieId" ? MOCK_MOVIES[0].title : title;

    await page.goto(
      path
        .replace(":movieId", DEMO_MOVIE_ID)
        .replace(":showtimeId", "demo-showtime")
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
  await mockShowtimesApi(page);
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

test("showtimes filters, Vietnam timezone rollover, VND price, URL reload and seat link", async ({
  browser,
}) => {
  // Run under UTC browser timezone to ensure Asia/Ho_Chi_Minh formatting is explicit
  const context = await browser.newContext({ timezoneId: "UTC" });
  const page = await context.newPage();
  const capturedUrls = [];

  await mockMoviesApi(page);
  await mockShowtimesApi(page, {
    onShowtimeRequest: (url) => capturedUrls.push(url),
  });

  await page.goto(`/showtimes?movieId=${DEMO_MOVIE_ID}`);
  await expect(page.getByRole("heading", { level: 1, name: "Lịch chiếu" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Phim đang lọc" })).toContainText("Chuyến tàu đêm");

  // 2026-12-14T17:30:00Z must appear on 15/12/2026 at 00:30 in Asia/Ho_Chi_Minh
  await expect(page.getByText(/15\/12\/2026/)).toBeVisible();
  await expect(page.getByText("00:30 – 02:15")).toBeVisible();
  await expect(page.getByText("19:00 – 20:45")).toBeVisible();
  await expect(page.getByText(/80\.000\s*₫/).first()).toBeVisible();

  // Apply cinema, date, format and equal time bounds (19:00-19:00)
  await page.getByLabel("Rạp chiếu").selectOption(DEMO_CINEMA_ID);
  await page.getByLabel("Ngày chiếu").fill("2026-12-15");
  await page.getByLabel("Định dạng").selectOption("2D");
  await page.getByLabel("Từ giờ").fill("19:00");
  await page.getByLabel("Đến giờ").fill("19:00");
  await page.getByRole("button", { name: "Áp dụng bộ lọc" }).click();

  await expect(page).toHaveURL(
    new RegExp(
      `/showtimes\\?movieId=${DEMO_MOVIE_ID}&cinemaId=${DEMO_CINEMA_ID}&date=2026-12-15&format=2D&timeFrom=19%3A00&timeTo=19%3A00`,
    ),
  );
  await expect(page.getByText("19:00 – 20:45")).toBeVisible();
  await expect(page.getByText("00:30 – 02:15")).toHaveCount(0);

  // Verify reload preserves all filters
  await page.reload();
  await expect(page.getByLabel("Rạp chiếu")).toHaveValue(DEMO_CINEMA_ID);
  await expect(page.getByLabel("Ngày chiếu")).toHaveValue("2026-12-15");
  await expect(page.getByLabel("Định dạng")).toHaveValue("2D");
  await expect(page.getByLabel("Từ giờ")).toHaveValue("19:00");
  await expect(page.getByLabel("Đến giờ")).toHaveValue("19:00");

  // Invalid timeFrom > timeTo must block outgoing API request
  const requestCountBeforeInvalid = capturedUrls.length;
  await page.getByLabel("Từ giờ").fill("20:00");
  await page.getByLabel("Đến giờ").fill("18:00");
  await page.getByRole("button", { name: "Áp dụng bộ lọc" }).click();
  await expect(
    page.getByText("Giờ kết thúc phải bằng hoặc sau giờ bắt đầu."),
  ).toBeVisible();
  expect(capturedUrls.length).toBe(requestCountBeforeInvalid);

  // Seat selection link points to /booking/:showtimeId/seats
  await page.getByRole("link", { name: /Chọn ghế/i }).first().click();
  await expect(page).toHaveURL(new RegExp(`/booking/${DEMO_SHOWTIME_ID}/seats$`));

  await context.close();
});

test("showtimes cinema 404 fallback, cinema 500 warning, movie deduplication and empty state", async ({
  page,
}) => {
  const uncatalogedMovieId = "5db5b71b-e7bd-4708-a970-000000000777";
  const detailRequests = [];

  await mockMoviesApi(page, [
    ...MOCK_MOVIES,
    {
      id: uncatalogedMovieId,
      title: "Phim đặc biệt",
      slug: "phim-dac-biet",
      synopsis: "Phim chỉ có ở trang chi tiết.",
      durationMinutes: 98,
      ageRating: "T16",
      genres: ["Hành động"],
      posterUrl: DEMO_POSTER_SVG,
      releaseDate: "2026-12-18",
      status: "now_showing",
    },
  ]);

  // Override catalog list so uncatalogedMovieId must be fetched via GET /movies/:movieId
  await page.route("**/api/v1/movies?*", async (route) => {
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: MOCK_MOVIES,
        pagination: { page: 1, pageSize: 100, total: MOCK_MOVIES.length },
      }),
    });
  });
  page.on("request", (req) => {
    if (req.url().includes(`/api/v1/movies/${uncatalogedMovieId}`)) {
      detailRequests.push(req.url());
    }
  });

  // 404 on /cinemas + repeated uncatalogedMovieId across 2 showtimes
  await mockShowtimesApi(page, {
    cinemasStatus: 404,
    showtimes: [
      { ...MOCK_SHOWTIMES[0], movieId: uncatalogedMovieId },
      { ...MOCK_SHOWTIMES[1], movieId: uncatalogedMovieId },
    ],
  });

  await page.goto("/showtimes");
  await expect(page.getByText(/Danh mục tên rạp chưa khả dụng/i)).toBeVisible();
  await expect(page.locator("article").getByText(/Rạp · 00000001/).first()).toBeVisible();
  await expect(
    page.getByLabel("Rạp chiếu").locator("option", { hasText: "Rạp · 00000001" }),
  ).toHaveCount(1);
  await expect(page.getByRole("heading", { level: 3, name: "Phim đặc biệt" }).first()).toBeVisible();
  // Repeated movieId fetched only once
  expect(detailRequests.length).toBe(1);

  // Empty showtimes state
  await page.goto("/showtimes?format=IMAX");
  await expect(
    page.getByRole("heading", { level: 2, name: "Không có suất chiếu phù hợp" }),
  ).toBeVisible();

  // Cinema 500 error shows non-blocking warning while showtimes still display
  await page.unroute("**/api/v1/cinemas**");
  await page.unroute("**/api/v1/showtimes**");
  await mockShowtimesApi(page, { cinemasStatus: 500 });
  await page.goto("/showtimes");
  await expect(page.getByText(/Không thể tải danh sách tên rạp/i)).toBeVisible();
  await expect(page.getByText("19:00 – 20:45")).toBeVisible();
});

for (const width of [360, 768, 1280]) {
  test(`layout and navigation at ${width}px`, async ({ page }) => {
    await mockMoviesApi(page);
    await mockShowtimesApi(page);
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
  });
}
