import { test, expect } from "@playwright/test";

const CUSTOMER_ID = "5db5b71b-e7bd-4708-a970-000000000061";
const OTHER_BOOKING_ID = "5db5b71b-e7bd-4708-a970-000000000999";
const SHOWTIME_1 = "5db5b71b-e7bd-4708-a970-000000000021";
const SHOWTIME_2 = "5db5b71b-e7bd-4708-a970-000000000022";
const SHOWTIME_3 = "5db5b71b-e7bd-4708-a970-000000000023";
const SHOWTIME_4 = "5db5b71b-e7bd-4708-a970-000000000024";

function json(route, status, body) {
  return route.fulfill({
    status,
    contentType: "application/json",
    body: status === 204 ? "" : JSON.stringify(body),
  });
}

function buildAccountBookingsFixture() {
  return [
    {
      id: "5db5b71b-e7bd-4708-a970-000000000601",
      bookingCode: "CNMPAID01",
      showtimeId: SHOWTIME_1,
      status: "confirmed",
      effectiveStatus: "confirmed",
      usageStatus: "unused",
      ticketCount: 2,
      checkedInCount: 0,
      seatIds: [
        "5db5b71b-e7bd-4708-a970-000000000010",
        "5db5b71b-e7bd-4708-a970-000000000011",
      ],
      combos: [
        {
          comboId: "5db5b71b-e7bd-4708-a970-000000000102",
          name: "Combo Bắp Nước Đôi",
          quantity: 1,
          unitPrice: 95000,
        },
      ],
      total: 255000,
      currency: "VND",
      expiresAt: null,
      canCancel: true,
      createdAt: "2026-12-22T12:00:00.000Z",
      showtime: {
        id: SHOWTIME_1,
        movieId: "5db5b71b-e7bd-4708-a970-000000000004",
        movieTitle: "Chuyến Tàu Đêm",
        posterUrl: null,
        ageRating: "T13",
        cinemaId: "5db5b71b-e7bd-4708-a970-000000000030",
        cinemaName: "Cinema Nguyễn Huệ",
        city: "TP.HCM",
        roomId: "5db5b71b-e7bd-4708-a970-000000000040",
        roomName: "Phòng IMAX 1",
        startsAt: "2026-12-25T13:30:00.000Z",
        endsAt: "2026-12-25T15:30:00.000Z",
        format: "IMAX",
      },
    },
    {
      id: "5db5b71b-e7bd-4708-a970-000000000602",
      bookingCode: "CNMUSED02",
      showtimeId: SHOWTIME_2,
      status: "confirmed",
      effectiveStatus: "confirmed",
      usageStatus: "used",
      ticketCount: 2,
      checkedInCount: 2,
      seatIds: [
        "5db5b71b-e7bd-4708-a970-000000000012",
        "5db5b71b-e7bd-4708-a970-000000000013",
      ],
      combos: [],
      total: 180000,
      currency: "VND",
      expiresAt: null,
      canCancel: false,
      createdAt: "2026-12-20T09:00:00.000Z",
      showtime: {
        id: SHOWTIME_2,
        movieId: "5db5b71b-e7bd-4708-a970-000000000006",
        movieTitle: "Ga Cuối Mùa Đông",
        posterUrl: null,
        ageRating: "P",
        cinemaId: "5db5b71b-e7bd-4708-a970-000000000030",
        cinemaName: "Cinema Nguyễn Huệ",
        city: "TP.HCM",
        roomId: "5db5b71b-e7bd-4708-a970-000000000041",
        roomName: "Phòng 2",
        startsAt: "2026-12-20T14:00:00.000Z",
        endsAt: "2026-12-20T16:00:00.000Z",
        format: "2D",
      },
    },
    {
      id: "5db5b71b-e7bd-4708-a970-000000000603",
      bookingCode: "CNMCANC03",
      showtimeId: SHOWTIME_3,
      status: "cancelled",
      effectiveStatus: "cancelled",
      usageStatus: "unused",
      ticketCount: 0,
      checkedInCount: 0,
      seatIds: ["5db5b71b-e7bd-4708-a970-000000000014"],
      combos: [],
      total: 90000,
      currency: "VND",
      expiresAt: null,
      canCancel: false,
      createdAt: "2026-12-19T08:00:00.000Z",
      showtime: {
        id: SHOWTIME_3,
        movieId: "5db5b71b-e7bd-4708-a970-000000000004",
        movieTitle: "Chuyến Tàu Đêm",
        posterUrl: null,
        ageRating: "T13",
        cinemaId: "5db5b71b-e7bd-4708-a970-000000000030",
        cinemaName: "Cinema Nguyễn Huệ",
        city: "TP.HCM",
        roomId: "5db5b71b-e7bd-4708-a970-000000000041",
        roomName: "Phòng 2",
        startsAt: "2026-12-21T11:00:00.000Z",
        endsAt: "2026-12-21T13:00:00.000Z",
        format: "2D",
      },
    },
    {
      id: "5db5b71b-e7bd-4708-a970-000000000604",
      bookingCode: "CNMEXP04",
      showtimeId: SHOWTIME_4,
      status: "expired",
      effectiveStatus: "expired",
      usageStatus: "unused",
      ticketCount: 0,
      checkedInCount: 0,
      seatIds: ["5db5b71b-e7bd-4708-a970-000000000015"],
      combos: [],
      total: 85000,
      currency: "VND",
      expiresAt: "2026-12-23T01:00:00.000Z",
      canCancel: false,
      createdAt: "2026-12-23T00:55:00.000Z",
      showtime: {
        id: SHOWTIME_4,
        movieId: "5db5b71b-e7bd-4708-a970-000000000006",
        movieTitle: "Ga Cuối Mùa Đông",
        posterUrl: null,
        ageRating: "P",
        cinemaId: "5db5b71b-e7bd-4708-a970-000000000030",
        cinemaName: "Cinema Nguyễn Huệ",
        city: "TP.HCM",
        roomId: "5db5b71b-e7bd-4708-a970-000000000042",
        roomName: "Phòng 3",
        startsAt: "2026-12-24T15:00:00.000Z",
        endsAt: "2026-12-24T17:00:00.000Z",
        format: "3D",
      },
    },
  ];
}

test("Issue #61: customer profile update syncs header menu, distinguishes history vs lookup, groups expired bookings, blocks cross-account URLs, and locks account routes after logout", async ({
  page,
}) => {
  let loggedIn = true;
  let refreshCount = 0;
  let currentUser = {
    id: CUSTOMER_ID,
    fullName: "Khách demo 12",
    email: "khach12@example.test",
    role: "customer",
    cinemaId: null,
    emailVerified: true,
    isActive: true,
  };
  const allBookings = buildAccountBookingsFixture();

  await page.route("**/api/v1/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();

    if (url.pathname === "/api/v1/auth/refresh") {
      refreshCount += 1;
      if (!loggedIn) {
        return json(route, 401, {
          error: { code: "UNAUTHENTICATED", message: "No active session." },
        });
      }
      return json(route, 200, {
        accessToken: "jwt-customer-61",
        expiresIn: 900,
        user: currentUser,
      });
    }

    if (url.pathname === "/api/v1/auth/login" && method === "POST") {
      loggedIn = true;
      return json(route, 200, {
        accessToken: "jwt-customer-61-relogin",
        expiresIn: 900,
        user: currentUser,
      });
    }

    if (url.pathname === "/api/v1/auth/logout" && method === "POST") {
      loggedIn = false;
      return json(route, 204, null);
    }

    if (url.pathname === "/api/v1/me" && method === "GET") {
      if (!loggedIn) {
        return json(route, 401, { error: { code: "UNAUTHENTICATED", message: "Login required" } });
      }
      return json(route, 200, currentUser);
    }

    if (url.pathname === "/api/v1/me" && method === "PATCH") {
      const body = req.postDataJSON();
      currentUser = { ...currentUser, fullName: body.fullName };
      return json(route, 200, currentUser);
    }

    if (url.pathname === "/api/v1/me/password" && method === "POST") {
      const body = req.postDataJSON();
      if (body.currentPassword !== "old-secure-pass-12") {
        return json(route, 401, {
          error: { code: "INVALID_CREDENTIALS", message: "Current password is incorrect." },
        });
      }
      loggedIn = false;
      return json(route, 200, { message: "Password updated." });
    }

    if (url.pathname === "/api/v1/me/sessions/revoke" && method === "POST") {
      loggedIn = false;
      return json(route, 204, null);
    }

    if (url.pathname === "/api/v1/me/bookings" && method === "GET") {
      if (!loggedIn) {
        return json(route, 401, { error: { code: "UNAUTHENTICATED", message: "Login required" } });
      }
      const category = url.searchParams.get("category") ?? "all";
      const filtered = allBookings.filter((item) => {
        if (category === "active") return item.effectiveStatus === "confirmed" && item.usageStatus !== "used";
        if (category === "used") return item.usageStatus === "used";
        if (category === "cancelled") return item.effectiveStatus === "cancelled";
        if (category === "expired") return item.effectiveStatus === "expired";
        return true;
      });
      return json(route, 200, {
        data: filtered,
        pagination: { page: 1, pageSize: 10, total: filtered.length },
        summary: {
          all: allBookings.length,
          active: 1,
          used: 1,
          cancelled: 1,
          expired: 1,
        },
      });
    }

    if (url.pathname === "/api/v1/genres" && method === "GET") {
      return json(route, 200, {
        data: [
          { id: "genre-1", name: "Hành động" },
          { id: "genre-2", name: "Tâm lý" },
        ],
        pagination: { page: 1, pageSize: 50, total: 2 },
      });
    }

    if (url.pathname === "/api/v1/movies" && method === "GET") {
      const genreFilter = url.searchParams.get("genre") ?? "";
      const catalog = [
        {
          id: "5db5b71b-e7bd-4708-a970-000000000004",
          title: "Chuyến Tàu Đêm",
          slug: "chuyen-tau-dem",
          synopsis: "Phim hành động kịch tính.",
          durationMinutes: 110,
          ageRating: "T13",
          genres: ["Hành động"],
          posterUrl: null,
          releaseDate: "2026-12-20",
          status: "now_showing",
        },
        {
          id: "5db5b71b-e7bd-4708-a970-000000000006",
          title: "Ga Cuối Mùa Đông",
          slug: "ga-cuoi-mua-dong",
          synopsis: "Phim tâm lý nhẹ nhàng.",
          durationMinutes: 100,
          ageRating: "P",
          genres: ["Tâm lý"],
          posterUrl: null,
          releaseDate: "2026-12-22",
          status: "now_showing",
        },
      ];
      const filtered = genreFilter
        ? catalog.filter((m) => m.genres.includes(genreFilter))
        : catalog;
      return json(route, 200, {
        data: filtered,
        pagination: { page: 1, pageSize: 12, total: filtered.length },
      });
    }

    if (url.pathname === `/api/v1/bookings/${OTHER_BOOKING_ID}`) {
      return json(route, 404, {
        error: { code: "NOT_FOUND", message: "Booking not found." },
        requestId: "req-cross-account-404",
      });
    }

    return json(route, 200, {
      data: [],
      pagination: { page: 1, pageSize: 20, total: 0 },
    });
  });

  // Font web tải xong giữa chừng làm menu xê dịch dưới con trỏ chuột, khiến bước hover chập chờn.
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());

  // 1. Truy cập trang chủ & kiểm tra phân biệt điều hướng Customer vs Guest + hover dropdown Phim
  await page.goto("/");
  const mainNav = page.getByRole("navigation", { name: "Điều hướng chính" });
  await expect(mainNav.getByRole("link", { name: "Lịch sử đặt vé" })).toBeVisible();
  await expect(mainNav.getByRole("link", { name: "Tra cứu vé" })).toHaveCount(0);

  await mainNav.getByRole("link", { name: "Phim", exact: true }).hover();
  const moviesMenu = page.getByRole("menu", { name: "Menu Phim" });
  await expect(moviesMenu).toBeVisible();
  await expect(moviesMenu.getByRole("menuitem", { name: "Tất cả phim" })).toBeVisible();
  await expect(moviesMenu.getByRole("menuitem", { name: "Phim đang chiếu" })).toBeVisible();
  await expect(moviesMenu.getByRole("menuitem", { name: "Phim sắp chiếu" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(moviesMenu).toHaveCount(0);

  await mainNav.getByRole("button", { name: "Thể loại", exact: true }).hover();
  const genresMenu = page.getByRole("menu", { name: "Menu Thể loại" });
  await expect(genresMenu).toBeVisible();
  await genresMenu.getByRole("menuitem", { name: "Hành động" }).click();
  await expect(page).toHaveURL(/\/movies\?genre=H%C3%A0nh(%20|\+)%C4%91%E1%BB%99ng/);
  await expect(page.getByRole("heading", { level: 2, name: "Chuyến Tàu Đêm" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Ga Cuối Mùa Đông" })).toHaveCount(0);

  // 2. Mở dropdown menu tài khoản bằng hover và bàn phím (Enter -> focus mục đầu, ArrowDown -> mục tiếp theo, Escape -> khôi phục focus về trigger)
  const trigger = page.getByRole("button", { name: "Khách demo 12" });
  await trigger.hover();
  const menu = page.getByRole("menu", { name: /Menu tài khoản/i });
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);

  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Hồ sơ cá nhân" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitem", { name: "Lịch sử đặt vé" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(trigger).toBeFocused();

  await trigger.click();
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Hồ sơ cá nhân" })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Lịch sử đặt vé" })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Cài đặt tài khoản" })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Đăng xuất" })).toBeVisible();
  await expect(menu.getByText(/yêu thích/i)).toHaveCount(0);

  // 3. Đi tới Hồ sơ cá nhân & cập nhật tên hiển thị -> đồng bộ ngay lên header mà không cần gọi lại /auth/refresh
  await menu.getByRole("menuitem", { name: "Hồ sơ cá nhân" }).click();
  await expect(page).toHaveURL(/\/account\/profile$/);
  await expect(page.getByRole("heading", { level: 1, name: "Hồ sơ cá nhân" })).toBeVisible();

  const refreshesBeforeProfileSave = refreshCount;
  await page.getByLabel("Họ và tên").fill("Trần Minh Khoa");
  await page.getByRole("button", { name: "Lưu hồ sơ" }).click();
  await expect(page.getByText("Đã lưu hồ sơ.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Trần Minh Khoa" })).toBeVisible();
  expect(refreshCount).toBe(refreshesBeforeProfileSave);

  // 4. Chuyển sang Lịch sử đặt vé qua thanh điều hướng tài khoản -> kiểm tra đủ trạng thái & thu gọn đơn hết hạn
  await page
    .getByRole("navigation", { name: "Điều hướng khu vực tài khoản" })
    .getByRole("link", { name: "Lịch sử đặt vé" })
    .click();
  await expect(page).toHaveURL(/\/account\/bookings$/);
  await expect(page.getByText("CNMPAID01")).toBeVisible();
  await expect(page.getByText("Chuyến Tàu Đêm").first()).toBeVisible();
  await expect(page.getByText("CNMUSED02")).toBeVisible();
  await expect(page.getByText("Đã sử dụng", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("CNMCANC03")).toBeVisible();

  // Đơn hết hạn CNMEXP04 mặc định được thu gọn ở khu vực phụ cuối trang, không chiếm vị trí nổi bật
  await expect(page.getByText("CNMEXP04")).toHaveCount(0);
  await page.getByRole("button", { name: /Hiện đơn hết hạn \(1\)/i }).click();
  await expect(page.getByText("CNMEXP04")).toBeVisible();

  // Bộ lọc nhóm trạng thái hoạt động & đồng bộ URL
  await page.getByRole("button", { name: /Vé đã dùng/i }).click();
  await expect(page).toHaveURL(/\/account\/bookings\?category=used$/);
  await expect(page.getByText("CNMUSED02")).toBeVisible();
  await expect(page.getByText("CNMPAID01")).toHaveCount(0);

  // 5. Thử truy cập trực tiếp URL đơn đặt vé của Customer khác -> bị chặn 404, không lộ dữ liệu
  await page.goto(`/bookings/${OTHER_BOOKING_ID}/success`);
  await expect(page.getByRole("link", { name: "Về Lịch sử đặt vé" })).toBeVisible();
  await expect(page.getByText("CNMPAID01")).toHaveCount(0);

  // 6. Cài đặt hồ sơ: đổi mật khẩu -> thu hồi phiên và chuyển về /auth/login kèm thông báo
  await page.goto("/account/settings");
  await expect(page.getByRole("heading", { level: 1, name: "Cài đặt hồ sơ" })).toBeVisible();
  await page.getByLabel("Mật khẩu hiện tại").fill("old-secure-pass-12");
  await page.getByLabel("Mật khẩu mới", { exact: true }).fill("new-secure-pass-34");
  await page.getByLabel("Xác nhận mật khẩu mới").fill("new-secure-pass-34");
  await page.getByRole("button", { name: "Cập nhật mật khẩu" }).click();

  await expect(page).toHaveURL(/\/auth\/login$/);
  await expect(page.getByText(/Đã đổi mật khẩu thành công/i)).toBeVisible();

  // 7. Sau khi phiên đăng xuất, truy cập trực tiếp các trang /account/* đều bị chặn và lưu đích đến (from)
  await page.goto("/account/bookings?category=used");
  await expect(page).toHaveURL(/\/auth\/login$/);
  await expect(mainNav.getByRole("link", { name: "Tra cứu vé" })).toBeVisible();

  // Đăng nhập lại -> quay đúng về đích /account/bookings?category=used, sau đó đăng xuất từ menu header
  await page.getByLabel("Email").fill("khach12@example.test");
  await page.getByLabel("Mật khẩu").fill("new-secure-pass-34");
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await expect(page).toHaveURL(/\/account\/bookings\?category=used$/);

  const logoutResponse = page.waitForResponse("**/api/v1/auth/logout");
  await page.getByRole("button", { name: "Trần Minh Khoa" }).click();
  await page.getByRole("menuitem", { name: "Đăng xuất" }).click();
  await logoutResponse;
  await expect(page).toHaveURL(/\/auth\/login$/);

  await page.goBack();
  await expect(page).toHaveURL(/\/auth\/login$/);
  await page.goto("/account/profile");
  await expect(page).toHaveURL(/\/auth\/login$/);
  await page.goto("/account/settings");
  await expect(page).toHaveURL(/\/auth\/login$/);

  // Kiểm tra thu hồi toàn bộ phiên đăng nhập trên trang Cài đặt hồ sơ + responsive 360px với tên dài 100 ký tự khi mở dropdown
  const longUnbrokenName = "K".repeat(100);
  currentUser = {
    ...currentUser,
    fullName: longUnbrokenName,
    email: "very.long.customer.identifier.for.narrow.mobile.viewport.check@example.test",
  };
  await page.setViewportSize({ width: 360, height: 800 });
  await page.getByLabel("Email").fill(currentUser.email);
  await page.getByLabel("Mật khẩu").fill("new-secure-pass-34");
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await expect(page).toHaveURL(/\/account\/settings$/);

  await page.getByRole("button", { name: longUnbrokenName }).click();
  await expect(page.getByRole("menu", { name: /Menu tài khoản/i })).toBeVisible();
  const noOverflowWithOpenMenu = await page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth,
  );
  expect(noOverflowWithOpenMenu).toBe(true);
  await page.keyboard.press("Escape");

  for (const accountPath of ["/account/settings", "/account/profile", "/account/bookings"]) {
    await page.goto(accountPath);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const noOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    );
    expect(noOverflow).toBe(true);
  }

  await page.goto("/account/settings");
  await page.getByRole("button", { name: "Đăng xuất mọi thiết bị" }).click();
  await expect(page.getByRole("button", { name: "Hủy" })).toBeFocused();
  const revokeDone = page.waitForResponse("**/api/v1/me/sessions/revoke");
  await page.getByRole("button", { name: "Xác nhận thu hồi" }).click();
  await revokeDone;
  await expect(page).toHaveURL(/\/auth\/login$/);
  await expect(page.getByText(/thu hồi toàn bộ phiên refresh/i)).toBeVisible();
});
