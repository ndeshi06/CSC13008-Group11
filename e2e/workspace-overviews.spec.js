import { test, expect } from "@playwright/test";

const CINEMA_Q1_ID = "5db5b71b-e7bd-4708-a970-000000000030";
const CINEMA_TD_ID = "5db5b71b-e7bd-4708-a970-000000000031";
const MOVIE_1_ID = "5db5b71b-e7bd-4708-a970-000000000004";
const ROOM_1_ID = "5db5b71b-e7bd-4708-a970-000000000003";
const SHOWTIME_1_ID = "5db5b71b-e7bd-4708-a970-000000000020";

function buildUser(role) {
  return {
    id: "5db5b71b-e7bd-4708-a970-000000000001",
    fullName:
      role === "admin"
        ? "Nguyễn Quản Trị"
        : role === "manager"
          ? "Trần Quản Lý"
          : "Lê Nhân Viên",
    email: `${role}@example.test`,
    role,
    cinemaId: role === "admin" ? null : CINEMA_Q1_ID,
    emailVerified: true,
  };
}

test("admin overview shows system KPIs without fetching bookings", async ({ page }) => {
  const user = buildUser("admin");
  const requestedPaths = [];

  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    requestedPaths.push(url.pathname);

    if (url.pathname === "/api/v1/auth/refresh") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ accessToken: "admin-token", expiresIn: 900, user }),
      });
    }
    if (url.pathname === "/api/v1/me") {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(user) });
    }
    if (url.pathname === "/api/v1/reports/summary") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ revenue: 45200000, ticketsSold: 380, occupancyRate: 0.684 }),
      });
    }
    if (url.pathname === "/api/v1/admin/cinemas") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: [
            { id: CINEMA_Q1_ID, name: "Cinema Quận 1", address: "12 Nguyễn Huệ", city: "TP. Hồ Chí Minh", isActive: true, roomCount: 4 },
            { id: CINEMA_TD_ID, name: "Cinema Thủ Đức", address: "240 Võ Văn Ngân", city: "TP. Hồ Chí Minh", isActive: false, roomCount: 2 },
          ],
          pagination: { page: 1, pageSize: 100, total: 2 },
        }),
      });
    }
    if (url.pathname === "/api/v1/admin/rooms") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: [
            { id: ROOM_1_ID, cinemaId: CINEMA_Q1_ID, name: "Phòng 1", supportedFormats: ["2D", "IMAX"], isActive: true },
          ],
          pagination: { page: 1, pageSize: 100, total: 6 },
        }),
      });
    }
    if (url.pathname === "/api/v1/admin/movies") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: [
            { id: MOVIE_1_ID, title: "Chuyến tàu đêm", status: "now_showing" },
          ],
          pagination: { page: 1, pageSize: 100, total: 1 },
        }),
      });
    }
    if (url.pathname === "/api/v1/admin/users") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: [
            { id: "u1", role: "admin", isActive: true },
            { id: "u2", role: "manager", isActive: true },
            { id: "u3", role: "staff", isActive: true },
            { id: "u4", role: "customer", isActive: true },
          ],
          pagination: { page: 1, pageSize: 100, total: 4 },
        }),
      });
    }
    if (url.pathname === "/api/v1/management/showtimes") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: [
            { id: SHOWTIME_1_ID, movieId: MOVIE_1_ID, roomName: "Phòng 1", startsAt: new Date(Date.now() + 3600_000).toISOString(), endsAt: new Date(Date.now() + 7200_000).toISOString(), format: "2D", status: "on_sale" },
          ],
          pagination: { page: 1, pageSize: 100, total: 1 },
        }),
      });
    }

    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ data: [], pagination: { page: 1, pageSize: 20, total: 0 } }),
    });
  });

  await page.goto("/admin");

  await expect(page.getByRole("heading", { level: 1, name: "Tổng quan", exact: true })).toBeVisible();
  await expect(page.getByText("45.200.000 đ")).toBeVisible();
  await expect(page.getByText("68.4%")).toBeVisible();
  await expect(page.getByText("Cinema Quận 1")).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Nhân sự & tài khoản" })).toBeVisible();

  await page.getByRole("button", { name: "7 ngày qua" }).click();
  await expect(page.getByRole("button", { name: "7 ngày qua" })).toHaveAttribute("aria-pressed", "true");

  expect(requestedPaths).not.toContain("/api/v1/management/bookings");
});

test("manager overview is distinct from manager showtimes page", async ({ page }) => {
  const user = buildUser("manager");
  const startsAt = new Date(Date.now() + 2 * 3600_000).toISOString();
  const endsAt = new Date(Date.now() + 4 * 3600_000).toISOString();

  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());

    if (url.pathname === "/api/v1/auth/refresh") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ accessToken: "manager-token", expiresIn: 900, user }),
      });
    }
    if (url.pathname === "/api/v1/me") {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(user) });
    }
    if (url.pathname === "/api/v1/cinemas") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: [{ id: CINEMA_Q1_ID, name: "Cinema Quận 1", address: "12 Nguyễn Huệ", city: "TP. Hồ Chí Minh" }],
          pagination: { page: 1, pageSize: 100, total: 1 },
        }),
      });
    }
    if (url.pathname === "/api/v1/movies") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: [{ id: MOVIE_1_ID, title: "Chuyến tàu đêm" }],
          pagination: { page: 1, pageSize: 100, total: 1 },
        }),
      });
    }
    if (url.pathname === "/api/v1/reports/summary") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ revenue: 12500000, ticketsSold: 110, occupancyRate: 0.55 }),
      });
    }
    if (url.pathname === "/api/v1/management/rooms") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: [{ id: ROOM_1_ID, cinemaId: CINEMA_Q1_ID, name: "Phòng 1", supportedFormats: ["2D", "IMAX"], isActive: true }],
          pagination: { page: 1, pageSize: 100, total: 1 },
        }),
      });
    }
    if (url.pathname === "/api/v1/management/showtimes") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: [{ id: SHOWTIME_1_ID, movieId: MOVIE_1_ID, cinemaId: CINEMA_Q1_ID, roomId: ROOM_1_ID, roomName: "Phòng 1", startsAt, endsAt, format: "IMAX", status: "on_sale" }],
          pagination: { page: 1, pageSize: 100, total: 1 },
        }),
      });
    }
    if (url.pathname === "/api/v1/management/bookings") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: [{ id: "b1", bookingCode: "CNM88888", seatIds: ["s1", "s2"], total: 240000, status: "confirmed", createdAt: new Date().toISOString() }],
          pagination: { page: 1, pageSize: 6, total: 1 },
        }),
      });
    }

    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ data: [], pagination: { page: 1, pageSize: 20, total: 0 } }),
    });
  });

  await page.goto("/manager");

  await expect(page.getByRole("heading", { level: 1, name: "Tổng quan cụm rạp", exact: true })).toBeVisible();
  await expect(page.getByText("Cinema Quận 1")).toBeVisible();
  await expect(page.getByText("12.500.000 đ")).toBeVisible();
  await expect(page.getByText("Mã CNM88888")).toBeVisible();
  await expect(page.getByText("Lập suất chiếu nháp")).toHaveCount(0);

  await page.getByRole("navigation", { name: "Quản lý rạp" }).getByRole("link", { name: "Quản lý suất chiếu" }).click();
  await expect(page).toHaveURL(/\/manager\/showtimes$/);
  await expect(page.getByRole("heading", { level: 1, name: "Quản lý suất chiếu", exact: true })).toBeVisible();
  await expect(page.getByText("Lập suất chiếu nháp")).toBeVisible();
});

test("staff overview combines shift metrics, active showtimes, and QR check-in", async ({ page }) => {
  const user = buildUser("staff");
  const startsAt = new Date(Date.now() + 10 * 60_000).toISOString();
  const endsAt = new Date(Date.now() + 120 * 60_000).toISOString();

  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());

    if (url.pathname === "/api/v1/auth/refresh") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ accessToken: "staff-token", expiresIn: 900, user }),
      });
    }
    if (url.pathname === "/api/v1/me") {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(user) });
    }
    if (url.pathname === "/api/v1/cinemas") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: [{ id: CINEMA_Q1_ID, name: "Cinema Quận 1", address: "12 Nguyễn Huệ", city: "TP. Hồ Chí Minh" }],
          pagination: { page: 1, pageSize: 100, total: 1 },
        }),
      });
    }
    if (url.pathname === "/api/v1/movies") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: [{ id: MOVIE_1_ID, title: "Chuyến tàu đêm" }],
          pagination: { page: 1, pageSize: 100, total: 1 },
        }),
      });
    }
    if (url.pathname === "/api/v1/management/showtimes") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: [{ id: SHOWTIME_1_ID, movieId: MOVIE_1_ID, cinemaId: CINEMA_Q1_ID, roomId: ROOM_1_ID, roomName: "Phòng 1", startsAt, endsAt, format: "2D", status: "on_sale" }],
          pagination: { page: 1, pageSize: 100, total: 1 },
        }),
      });
    }
    if (url.pathname === "/api/v1/staff/tickets/check-in" && route.request().method() === "POST") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ id: "t-1", seat: "C5", checkedInAt: new Date().toISOString() }),
      });
    }

    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ data: [], pagination: { page: 1, pageSize: 20, total: 0 } }),
    });
  });

  await page.goto("/staff");

  await expect(page.getByRole("heading", { level: 1, name: /soát vé/i })).toBeVisible();
  await expect(page.getByText("Cinema Quận 1")).toBeVisible();
  await expect(page.getByText("Đang mở soát vé")).toBeVisible();

  await page.getByLabel("Mã QR vé").fill("QR-DEMO-PAYLOAD");
  await page.getByRole("button", { name: /xác thực và check-in/i }).click();

  await expect(page.getByText("Check-in thành công · ghế C5")).toBeVisible();
  await expect(page.getByText("Vừa check-in trong phiên")).toBeVisible();
});

test("reports page supports Today, 7d, 30d quick presets and cinema/movie filters", async ({ page }) => {
  const user = buildUser("admin");
  const reportQueries = [];

  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());

    if (url.pathname === "/api/v1/auth/refresh") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ accessToken: "admin-token", expiresIn: 900, user }),
      });
    }
    if (url.pathname === "/api/v1/me") {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(user) });
    }
    if (url.pathname === "/api/v1/admin/cinemas") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: [{ id: CINEMA_Q1_ID, name: "Cinema Quận 1", isActive: true }],
          pagination: { page: 1, pageSize: 100, total: 1 },
        }),
      });
    }
    if (url.pathname === "/api/v1/movies") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: [{ id: MOVIE_1_ID, title: "Chuyến tàu đêm" }],
          pagination: { page: 1, pageSize: 100, total: 1 },
        }),
      });
    }
    if (url.pathname === "/api/v1/reports/summary") {
      reportQueries.push(Object.fromEntries(url.searchParams.entries()));
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ revenue: 18900000, ticketsSold: 154, occupancyRate: 0.612 }),
      });
    }

    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ data: [], pagination: { page: 1, pageSize: 20, total: 0 } }),
    });
  });

  await page.goto("/admin/reports");

  await expect(page.getByRole("heading", { level: 1, name: "Báo cáo", exact: true })).toBeVisible();
  await expect(page.getByText("18.900.000 đ")).toBeVisible();
  await expect(page.getByRole("button", { name: "7 ngày qua" })).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", { name: "30 ngày qua" }).click();
  await expect(page.getByRole("button", { name: "30 ngày qua" })).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", { name: "Hôm nay" }).click();
  await expect(page.getByRole("button", { name: "Hôm nay" })).toHaveAttribute("aria-pressed", "true");
  expect(reportQueries.at(-1)?.from).toBe(reportQueries.at(-1)?.to);

  await page.getByLabel("Cụm rạp").selectOption(CINEMA_Q1_ID);
  await expect.poll(() => reportQueries.at(-1)?.cinemaId).toBe(CINEMA_Q1_ID);
});

