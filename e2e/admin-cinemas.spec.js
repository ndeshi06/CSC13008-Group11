import { expect, test } from "@playwright/test";

const ADMIN_USER = {
  id: "5db5b71b-e7bd-4708-a970-000000000001",
  fullName: "Quản trị viên Demo",
  email: "admin@cinema.test",
  role: "admin",
  cinemaId: null,
  emailVerified: true,
  isActive: true,
};

const CUSTOMER_USER = {
  id: "5db5b71b-e7bd-4708-a970-000000000099",
  fullName: "Khách hàng Demo",
  email: "customer@cinema.test",
  role: "customer",
  cinemaId: null,
  emailVerified: true,
  isActive: true,
};

const CINEMA_DANANG_ID = "5db5b71b-e7bd-4708-a970-000000000031";
const CINEMA_THUDUC_ID = "5db5b71b-e7bd-4708-a970-000000000032";
const CINEMA_OLD_ID = "5db5b71b-e7bd-4708-a970-000000000033";

function json(route, status, body) {
  if (status === 204) return route.fulfill({ status: 204, body: "" });
  return route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(body),
  });
}

test("Issue #63: admin manages cinemas (list, validate, create, edit, clear contact, deactivate/409, reactivate, rooms bridge) and reloads cleanly", async ({
  page,
}) => {
  const cinemas = [
    {
      id: CINEMA_DANANG_ID,
      name: "Cinema Demo Đà Nẵng",
      address: "100 Bạch Đằng, Hải Châu",
      city: "Đà Nẵng",
      phone: "02363888999",
      email: "danang@cinema.test",
      isActive: true,
      roomCount: 3,
    },
    {
      id: CINEMA_THUDUC_ID,
      name: "Cinema Demo Thủ Đức",
      address: "240 Võ Văn Ngân, Thủ Đức",
      city: "TP. Hồ Chí Minh",
      phone: "+842837221100",
      email: null,
      isActive: true,
      roomCount: 0,
    },
    {
      id: CINEMA_OLD_ID,
      name: "Cinema Cũ Quận 5",
      address: "15 Nguyễn Trãi, Quận 5",
      city: "TP. Hồ Chí Minh",
      phone: null,
      email: null,
      isActive: false,
      roomCount: 2,
    },
  ];

  let postCalls = 0;
  let lastPatchBody = null;

  await page.route("**/api/v1/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();

    if (url.pathname === "/api/v1/auth/refresh") {
      return json(route, 200, {
        accessToken: "jwt-admin-63",
        expiresIn: 900,
        user: ADMIN_USER,
      });
    }

    if (url.pathname === "/api/v1/admin/cinemas" && method === "GET") {
      return json(route, 200, {
        data: cinemas,
        pagination: { page: 1, pageSize: 20, total: cinemas.length },
      });
    }

    if (url.pathname === "/api/v1/admin/cinemas" && method === "POST") {
      postCalls += 1;
      const body = req.postDataJSON();
      expect(body).not.toHaveProperty("id");
      expect(body).not.toHaveProperty("roomCount");
      const created = {
        id: `5db5b71b-e7bd-4708-a970-00000000009${postCalls}`,
        name: body.name,
        address: body.address,
        city: body.city,
        phone: body.phone ?? null,
        email: body.email ?? null,
        isActive: body.isActive ?? true,
        roomCount: 0,
      };
      cinemas.push(created);
      return json(route, 201, created);
    }

    const itemMatch = url.pathname.match(/^\/api\/v1\/admin\/cinemas\/([^/]+)$/);
    if (itemMatch) {
      const cinemaId = itemMatch[1];
      const idx = cinemas.findIndex((item) => item.id === cinemaId);
      if (idx < 0) {
        return json(route, 404, {
          error: { code: "NOT_FOUND", message: "Cinema not found." },
        });
      }

      if (method === "PATCH") {
        const body = req.postDataJSON();
        lastPatchBody = body;
        expect(body).not.toHaveProperty("id");
        expect(body).not.toHaveProperty("roomCount");
        cinemas[idx] = { ...cinemas[idx], ...body };
        return json(route, 200, cinemas[idx]);
      }

      if (method === "DELETE") {
        if (cinemaId === CINEMA_DANANG_ID) {
          return json(route, 409, {
            error: {
              code: "RESOURCE_IN_USE",
              message: "This cinema has active showtimes or bookings.",
            },
          });
        }
        cinemas[idx] = { ...cinemas[idx], isActive: false };
        return json(route, 204, null);
      }
    }

    if (url.pathname === "/api/v1/admin/rooms" && method === "GET") {
      return json(route, 200, {
        data: [
          {
            id: "5db5b71b-e7bd-4708-a970-000000000041",
            cinemaId: CINEMA_DANANG_ID,
            name: "Phòng Đà Nẵng 1",
            supportedFormats: ["2D", "3D"],
            isActive: true,
          },
          {
            id: "5db5b71b-e7bd-4708-a970-000000000042",
            cinemaId: CINEMA_OLD_ID,
            name: "Phòng Quận 5 A",
            supportedFormats: ["2D"],
            isActive: true,
          },
        ],
        pagination: { page: 1, pageSize: 100, total: 2 },
      });
    }

    return json(route, 200, {
      data: [],
      pagination: { page: 1, pageSize: 20, total: 0 },
    });
  });

  await page.goto("/admin/cinemas");
  await expect(page.getByRole("heading", { level: 1, name: "Quản lý cụm rạp" })).toBeVisible();

  // 1. Danh sách hiển thị đủ thông tin: địa chỉ, liên hệ, số phòng, trạng thái hoạt động
  const daNangCard = page.locator(".workspace-record", { hasText: "Cinema Demo Đà Nẵng" });
  await expect(daNangCard).toContainText("100 Bạch Đằng, Hải Châu");
  await expect(daNangCard).toContainText("02363888999");
  await expect(daNangCard).toContainText("danang@cinema.test");
  await expect(daNangCard).toContainText("3 phòng chiếu");
  await expect(daNangCard).toContainText("Đang hoạt động");

  const oldCard = page.locator(".workspace-record", { hasText: "Cinema Cũ Quận 5" });
  await expect(oldCard).toContainText("Ngừng hoạt động");
  await expect(oldCard.getByRole("button", { name: "Kích hoạt lại" })).toBeVisible();

  // 2. Validation khi tạo rạp thiếu hoặc sai định dạng SĐT/email
  await page.locator("details.workspace-create summary").click();
  await page.getByRole("button", { name: "Tạo mới" }).click();
  await expect(page.getByText("Vui lòng nhập tên cụm rạp.")).toBeVisible();
  expect(postCalls).toBe(0);

  await page.locator("#cinemas-name").fill("Cinema Hải Phòng");
  await page.locator("#cinemas-city").fill("Hải Phòng");
  await page.locator("#cinemas-address").fill("88 Lạch Tray");
  await page.locator("#cinemas-phone").fill("abc-123");
  await page.locator("#cinemas-email").fill("not-an-email");
  await page.getByRole("button", { name: "Tạo mới" }).click();
  await expect(page.getByText(/Số điện thoại phải gồm 9–15 chữ số/)).toBeVisible();
  await expect(page.getByText("Email liên hệ không hợp lệ.")).toBeVisible();
  expect(postCalls).toBe(0);

  // 3. Tạo rạp hợp lệ -> xuất hiện trong danh sách và giữ nguyên sau reload
  await page.locator("#cinemas-phone").fill("02253888777");
  await page.locator("#cinemas-email").fill("haiphong@cinema.test");
  await page.getByRole("button", { name: "Tạo mới" }).click();
  await expect(page.getByText('Đã thêm cụm rạp "Cinema Hải Phòng".')).toBeVisible();
  expect(postCalls).toBe(1);

  await page.reload();
  const haiPhongCard = page.locator(".workspace-record", { hasText: "Cinema Hải Phòng" });
  await expect(haiPhongCard).toBeVisible();
  await expect(haiPhongCard).toContainText("02253888777");
  await expect(haiPhongCard).toContainText("haiphong@cinema.test");

  // 4. Sửa thông tin rạp & xóa email liên hệ (gửi null, không gửi id/roomCount)
  await daNangCard.getByRole("button", { name: "Sửa" }).click();
  await daNangCard.locator("#cinemas-name").fill("Cinema Demo Đà Nẵng Mới");
  await daNangCard.locator("#cinemas-email").fill("");
  await daNangCard.getByRole("button", { name: "Lưu" }).click();
  await expect(page.getByText('Đã lưu thông tin cụm rạp "Cinema Demo Đà Nẵng Mới".')).toBeVisible();
  expect(lastPatchBody).toMatchObject({
    name: "Cinema Demo Đà Nẵng Mới",
    email: null,
  });

  // 5. Vô hiệu hóa rạp đang có suất mở bán -> 409 RESOURCE_IN_USE -> hiển thị lỗi & giữ nguyên trạng thái
  page.on("dialog", (dialog) => dialog.accept());
  const daNangUpdatedCard = page.locator(".workspace-record", { hasText: "Cinema Demo Đà Nẵng Mới" });
  await daNangUpdatedCard.getByRole("button", { name: "Vô hiệu hóa" }).click();
  await expect(page.getByRole("alert")).toContainText("Không thể vô hiệu hóa rạp vì đang có suất chiếu");
  await expect(daNangUpdatedCard).toContainText("Đang hoạt động");

  // 6. Vô hiệu hóa rạp chưa có suất (DELETE -> 204), sau đó kích hoạt lại (PATCH { isActive: true })
  const thuDucCard = page.locator(".workspace-record", { hasText: "Cinema Demo Thủ Đức" });
  await thuDucCard.getByRole("button", { name: "Vô hiệu hóa" }).click();
  await expect(page.getByText('Đã vô hiệu hóa cụm rạp "Cinema Demo Thủ Đức".')).toBeVisible();
  await expect(thuDucCard).toContainText("Ngừng hoạt động");

  await thuDucCard.getByRole("button", { name: "Kích hoạt lại" }).click();
  await expect(page.getByText('Đã kích hoạt lại cụm rạp "Cinema Demo Thủ Đức".')).toBeVisible();
  expect(lastPatchBody).toEqual({ isActive: true });
  await expect(thuDucCard).toContainText("Đang hoạt động");

  // 7. Cầu nối sang Quản lý phòng chiếu lọc theo đúng cụm rạp
  await daNangUpdatedCard.getByRole("link", { name: "Xem phòng chiếu" }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/rooms\\?cinemaId=${CINEMA_DANANG_ID}$`));
  await expect(page.getByRole("heading", { level: 2, name: "Phòng Đà Nẵng 1" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Phòng Quận 5 A" })).toHaveCount(0);
});

test("Issue #63: customer and guest cannot access /admin/cinemas", async ({ page }) => {
  let role = "customer";

  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/v1/auth/refresh") {
      if (role === "guest") {
        return json(route, 401, {
          error: { code: "UNAUTHENTICATED", message: "No session" },
        });
      }
      return json(route, 200, {
        accessToken: "jwt-customer-63",
        expiresIn: 900,
        user: CUSTOMER_USER,
      });
    }
    return json(route, 200, {
      data: [],
      pagination: { page: 1, pageSize: 20, total: 0 },
    });
  });

  await page.goto("/admin/cinemas");
  await expect(page.getByRole("heading", { name: "Bạn không có quyền truy cập" })).toBeVisible();

  role = "guest";
  await page.goto("/admin/cinemas");
  await expect(page).toHaveURL(/\/auth\/login/);
});

test("Issue #63: public /cinemas page lists active cinemas, filters by city, and links to showtimes", async ({
  page,
}) => {
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/v1/auth/refresh") {
      return json(route, 401, {
        error: { code: "UNAUTHENTICATED", message: "Guest" },
      });
    }
    if (url.pathname === "/api/v1/cinemas") {
      return json(route, 200, {
        data: [
          {
            id: CINEMA_DANANG_ID,
            name: "Cinema Demo Đà Nẵng",
            address: "100 Bạch Đằng, Hải Châu",
            city: "Đà Nẵng",
          },
          {
            id: CINEMA_THUDUC_ID,
            name: "Cinema Demo Thủ Đức",
            address: "240 Võ Văn Ngân, Thủ Đức",
            city: "TP. Hồ Chí Minh",
          },
        ],
        pagination: { page: 1, pageSize: 100, total: 2 },
      });
    }
    return json(route, 200, {
      data: [],
      pagination: { page: 1, pageSize: 20, total: 0 },
    });
  });

  await page.goto("/cinemas");
  await expect(page.getByRole("heading", { level: 1, name: "Hệ thống rạp" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Cinema Demo Đà Nẵng" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Cinema Demo Thủ Đức" })).toBeVisible();

  await page.getByRole("button", { name: "Đà Nẵng", exact: true }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Cinema Demo Đà Nẵng" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Cinema Demo Thủ Đức" })).toHaveCount(0);

  const showtimeLink = page.getByRole("link", { name: /Xem lịch chiếu/ });
  await expect(showtimeLink).toHaveAttribute(
    "href",
    `/showtimes?cinemaId=${CINEMA_DANANG_ID}`,
  );
});
