import { expect, test } from "@playwright/test";

const json = (body, status = 200, headers = {}) => ({
  status, headers, contentType: "application/json", body: JSON.stringify(body),
});
const emptyPage = { data: [], pagination: { page: 1, pageSize: 20, total: 0 } };

async function mockApi(page, { session = null, login } = {}) {
  await page.route("**/api/v1/**", (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname.endsWith("/auth/refresh")) {
      return route.fulfill(session
        ? json({ accessToken: "t", expiresIn: 900, user: session })
        : json({ error: { code: "UNAUTHENTICATED", message: "No session" } }, 401));
    }
    if (pathname.endsWith("/auth/login")) return route.fulfill(login());
    if (pathname.endsWith("/me")) return route.fulfill(json(session ?? customer));
    return route.fulfill(json(emptyPage));
  });
}

const customer = { id: "c1", role: "customer", email: "c@example.test", fullName: "Khách Thử", cinemaId: null };

async function submitLogin(page) {
  await page.getByLabel("Email").fill("c@example.test");
  await page.getByLabel("Mật khẩu").fill("test-password");
  await page.getByRole("button", { name: "Đăng nhập" }).click();
}

test("login from the header returns to the page being viewed", async ({ page }) => {
  await mockApi(page, { login: () => json({ accessToken: "t", expiresIn: 900, user: customer }) });
  await page.goto("/movies?q=tau");
  await page.getByRole("link", { name: "Đăng nhập" }).click();
  await submitLogin(page);
  await expect(page).toHaveURL(/\/movies\?q=tau$/);
});

test("staff account returns to the workspace page it was opening", async ({ page }) => {
  const admin = { ...customer, role: "admin" };
  await mockApi(page, { login: () => json({ accessToken: "t", expiresIn: 900, user: admin }) });
  await page.goto("/admin/genres");
  await submitLogin(page);
  await expect(page.getByRole("heading", { level: 1, name: "Quản lý thể loại" })).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/genres$/);
});

test("signing out of staff workspace and logging in as admin opens /admin instead of /staff", async ({ page }) => {
  let currentSession = { ...customer, id: "s1", role: "staff", cinemaId: "5db5b71b-e7bd-4708-a970-000000000002" };
  const adminUser = { ...customer, id: "a1", role: "admin", cinemaId: null };

  await page.route("**/api/v1/**", (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname.endsWith("/auth/refresh")) {
      return route.fulfill(
        currentSession
          ? json({ accessToken: "t-staff", expiresIn: 900, user: currentSession })
          : json({ error: { code: "UNAUTHENTICATED", message: "No session" } }, 401),
      );
    }
    if (pathname.endsWith("/auth/logout")) {
      currentSession = null;
      return route.fulfill({ status: 204, body: "" });
    }
    if (pathname.endsWith("/auth/login")) {
      currentSession = adminUser;
      return route.fulfill(json({ accessToken: "t-admin", expiresIn: 900, user: adminUser }));
    }
    if (pathname.endsWith("/me")) {
      return route.fulfill(json(currentSession ?? adminUser));
    }
    if (pathname.endsWith("/reports/summary")) {
      return route.fulfill(json({ revenue: 0, ticketsSold: 0, occupancyRate: 0 }));
    }
    return route.fulfill(json(emptyPage));
  });

  await page.goto("/staff");
  await expect(page).toHaveURL(/\/staff$/);

  await page.getByRole("button", { name: "Đăng xuất" }).click();
  await expect(page).toHaveURL(/\/auth\/login$/);

  await submitLogin(page);
  await expect(page).toHaveURL(/\/admin$/);
});

test("login shows how long to wait after too many attempts", async ({ page }) => {
  await mockApi(page, {
    login: () => json({ error: { code: "RATE_LIMITED", message: "Too many" } }, 429, { "Retry-After": "720" }),
  });
  await page.goto("/auth/login");
  await submitLogin(page);
  await expect(page.getByRole("alert")).toHaveText(
    "Bạn đã thử đăng nhập quá nhiều lần. Vui lòng đợi khoảng 12 phút rồi thử lại.",
  );
});

for (const [role, title, roleLabel] of [
  ["admin", "Trang quản trị viên", "Quản trị viên"],
  ["manager", "Trang quản lý rạp", "Quản lý rạp"],
  ["staff", "Trang nhân viên", "Nhân viên"],
]) {
  test(`${role} workspace header names the area and account`, async ({ page }) => {
    await mockApi(page, {
      session: { id: "u1", role, email: "u@example.test", fullName: "Người Dùng Thử", cinemaId: role === "admin" ? null : "5db5b71b-e7bd-4708-a970-000000000002" },
    });
    await page.goto(`/${role}/showtimes`);
    const header = page.getByRole("banner");
    await expect(header.getByText(title, { exact: true })).toBeVisible();
    await expect(header.getByText("Người Dùng Thử")).toBeVisible();
    await expect(header.getByText(roleLabel, { exact: true })).toBeVisible();
    await page.setViewportSize({ width: 360, height: 740 });
    await expect(header.getByText(title, { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

test("showtime and booking lists show names instead of ids", async ({ page }) => {
  await mockApi(page, { session: { id: "u1", role: "admin", email: "u@example.test", fullName: "Quản trị", cinemaId: null } });
  const id = "5db5b71b-e7bd-4708-a970-000000000099";
  const showtime = {
    id, movieId: id, movieTitle: "Chuyến tàu đêm", cinemaId: id, cinemaName: "Rạp Quận 1", city: "TP.HCM", roomId: id, roomName: "Phòng 1",
    startsAt: "2026-12-22T12:00:00Z", endsAt: "2026-12-22T14:00:00Z", format: "2D",
  };
  const list = (item) => json({ data: [item], pagination: { page: 1, pageSize: 20, total: 1 } });
  await page.route("**/api/v1/management/showtimes**", (route) => route.fulfill(list({ ...showtime, status: "on_sale", fromPrice: 80000 })));
  await page.route("**/api/v1/management/bookings**", (route) => route.fulfill(list({
    id, bookingCode: "CNM12345", showtimeId: id, showtime, status: "confirmed", seatIds: [id], combos: [], total: 80000,
    currency: "VND", expiresAt: null, canCancel: false, createdAt: "2026-12-20T12:00:00Z",
  })));
  for (const path of ["/admin/showtimes", "/admin/bookings"]) {
    await page.goto(path);
    await expect(page.getByText("Chuyến tàu đêm").first()).toBeVisible();
    await expect(page.getByText("Rạp Quận 1")).toBeVisible();
    await expect(page.locator("main")).not.toContainText(id);
  }
});
