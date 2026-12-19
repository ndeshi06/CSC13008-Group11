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
const DEMO_ROOM_ID = "5db5b71b-e7bd-4708-a970-000000000031";
const DEMO_PAIR_ID = "5db5b71b-e7bd-4708-a970-000000000005";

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

async function mockShowtimesAndAccountApis(page) {
  await page.route("**/api/v1/auth/refresh", async (route) => {
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        accessToken: "e2e-route-access-token",
        expiresIn: 900,
        user: {
          id: "5db5b71b-e7bd-4708-a970-000000000001",
          fullName: "E2E Customer",
          email: "e2e@example.test",
          role: "customer",
          emailVerified: true,
          cinemaId: null,
          isActive: true,
        },
      }),
    });
  });

  await page.route("**/api/v1/cinemas**", async (route) => {
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: [
          {
            id: DEMO_CINEMA_ID,
            name: "Cinema Quận 1",
            address: "123 Lê Lợi, Quận 1",
            city: "TP.HCM",
          },
        ],
        pagination: { page: 1, pageSize: 100, total: 1 },
      }),
    });
  });

  await page.route("**/api/v1/showtimes**", async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname.endsWith("/seats")) return route.fallback();
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: [
          {
            id: DEMO_SHOWTIME_ID,
            movieId: DEMO_MOVIE_ID,
            cinemaId: DEMO_CINEMA_ID,
            roomId: DEMO_ROOM_ID,
            roomName: "Phòng 01",
            startsAt: "2026-12-20T12:00:00Z",
            endsAt: "2026-12-20T13:45:00Z",
            format: "2D",
            status: "on_sale",
            fromPrice: 80000,
          },
        ],
        pagination: { page: 1, pageSize: 20, total: 1 },
      }),
    });
  });

  await page.route("**/api/v1/combos**", async (route) => {
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: [],
        pagination: { page: 1, pageSize: 50, total: 0 },
      }),
    });
  });

  await page.route("**/api/v1/me/bookings**", async (route) => {
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: [],
        pagination: { page: 1, pageSize: 10, total: 0 },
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
    await mockShowtimesAndAccountApis(page);
    await mockSeatMapApi(page);

    const expectedHeading =
      path === "/movies/:movieId" ? MOCK_MOVIES[0].title : title;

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
  await mockShowtimesAndAccountApis(page);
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
  await mockShowtimesAndAccountApis(page);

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
    await mockShowtimesAndAccountApis(page);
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
