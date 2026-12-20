import { test, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { createDatabase } from "../../services/api/src/db.js";

const SHOWTIME_2D_ID = "5db5b71b-e7bd-4708-a970-000000000020";
const MOVIE_DEMO_ID = "5db5b71b-e7bd-4708-a970-000000000004";
const SEAT_A1 = "5db5b71b-e7bd-4708-a970-000000000010";
const SEAT_A2 = "5db5b71b-e7bd-4708-a970-000000000011";
const SEAT_C1 = "5db5b71b-e7bd-4708-a970-000000000070";
const SEAT_C2 = "5db5b71b-e7bd-4708-a970-000000000071";

const API_HOST = "127.0.0.1";
const API_PORT = Number.parseInt(process.env.INTEGRATION_API_PORT ?? "3000", 10);
const WEB_PORT = Number.parseInt(process.env.INTEGRATION_WEB_PORT ?? "5173", 10);
const API_BASE = `http://${API_HOST}:${API_PORT}/api/v1`;

let adminDb = null;
let testDb = null;
let schemaName = null;
let apiChild = null;

async function startRealCoreApi(databaseUrl) {
  const serverPath = fileURLToPath(
    new URL("../../services/api/src/server.js", import.meta.url),
  );
  const child = spawn(process.execPath, [serverPath], {
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
      HOST: API_HOST,
      PORT: String(API_PORT),
      TZ: "Asia/Ho_Chi_Minh",
      GUEST_TOKEN_SECRET: randomBytes(32).toString("hex"),
      CORS_ORIGINS: [...new Set([
        ...(process.env.CORS_ORIGINS ?? "").split(",").map((origin) => origin.trim()).filter(Boolean),
        `http://${API_HOST}:${WEB_PORT}`,
        `http://localhost:${WEB_PORT}`,
      ])].join(","),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let logs = "";
  child.on("error", (err) => {
    logs += String(err);
  });
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8").on("data", (chunk) => {
      logs += chunk;
    });
  }

  const deadline = Date.now() + 30_000;
  while (
    !logs.includes('"event":"api.listening"') &&
    Date.now() < deadline &&
    child.exitCode === null &&
    child.signalCode === null
  ) {
    await delay(100);
  }

  if (!logs.includes('"event":"api.listening"')) {
    child.kill("SIGTERM");
    throw new Error(`Real Core API failed to start:\n${logs}`);
  }

  const health = await fetch(`${API_BASE}/health`);
  if (!health.ok) {
    child.kill("SIGTERM");
    throw new Error(`Core API health check failed with status ${health.status}`);
  }

  return child;
}

test.describe("Real Core API + PostgreSQL Integration E2E (no business API mocks)", () => {
  test.beforeAll(async () => {
    const baseDbUrl = process.env.TEST_DATABASE_URL;
    if (!baseDbUrl) {
      throw new Error(
        "Set TEST_DATABASE_URL to run real PostgreSQL integration E2E tests.",
      );
    }

    schemaName = `e2e_booking_${randomUUID().replaceAll("-", "")}`;
    adminDb = createDatabase({ DATABASE_URL: baseDbUrl });
    await adminDb.raw("create schema ??", [schemaName]);

    const schemaUrl = new URL(baseDbUrl);
    schemaUrl.searchParams.set("options", `-c search_path=${schemaName}`);
    testDb = createDatabase({ DATABASE_URL: schemaUrl.href });

    await testDb.migrate.latest();
    await testDb.seed.run();

    apiChild = await startRealCoreApi(schemaUrl.href);
  });

  test.beforeEach(async () => {
    await testDb.raw(
      "truncate table bookings, showtime_seats, booking_seats, hold_idempotency_keys cascade",
    );
  });

  test.afterAll(async () => {
    if (apiChild && apiChild.exitCode === null && apiChild.signalCode === null) {
      const exited = once(apiChild, "exit");
      apiChild.kill("SIGTERM");
      await exited;
    }
    if (testDb) {
      await testDb.destroy();
    }
    if (adminDb && schemaName) {
      try {
        await adminDb.raw("drop schema if exists ?? cascade", [schemaName]);
      } finally {
        await adminDb.destroy();
      }
    }
  });

  test("navigates real movies -> showtimes -> seat map -> atomic hold and persists booking in PostgreSQL", async ({
    page,
  }) => {
    // Không dùng page.route() mock cho bất kỳ endpoint catalog/showtime/booking nào.
    await page.goto("/movies");
    await expect(
      page.getByRole("heading", { level: 1, name: "Khám phá phim" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Chuyến tàu đêm", exact: true }),
    ).toBeVisible();

    await page.getByRole("link", { name: "Chuyến tàu đêm", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/movies/${MOVIE_DEMO_ID}$`));
    await expect(
      page.getByRole("heading", { level: 1, name: "Chuyến tàu đêm" }),
    ).toBeVisible();

    await page.getByRole("link", { name: /Xem lịch chiếu phim này/i }).click();
    await expect(page).toHaveURL(new RegExp(`/showtimes\\?movieId=${MOVIE_DEMO_ID}$`));
    await expect(page.getByText(/Phòng 1/).first()).toBeVisible();

    // Lọc đúng suất 2D và bấm Chọn ghế
    await page.getByLabel("Định dạng").selectOption("2D");
    await page.getByRole("link", { name: /Chọn ghế suất/i }).first().click();
    await expect(page).toHaveURL(new RegExp(`/booking/${SHOWTIME_2D_ID}/seats$`));

    // Sơ đồ ghế thật từ PostgreSQL có 12 ghế trống
    await expect(page.getByText(/Còn trống\s*12\s*\/\s*12\s*ghế/i)).toBeVisible();

    // Chọn A1 (80.000đ) và A2 (95.000đ) -> giữ ghế thật lên Core API + PostgreSQL
    await page.getByRole("button", { name: /^Ghế A1,/i }).click();
    await page.getByRole("button", { name: /^Ghế A2,/i }).click();
    await page.getByRole("button", { name: "Giữ ghế (2)" }).click();

    await expect(
      page.getByRole("heading", { level: 2, name: "Giữ ghế thành công" }),
    ).toBeVisible();
    await expect(page.getByText(/175\.000/)).toBeVisible();
    await expect(page.getByLabel(/Thời gian giữ ghế còn lại/i)).toBeVisible();

    // Kiểm tra dữ liệu thực tế trong PostgreSQL
    const bookings = await testDb("bookings").select("*");
    expect(bookings).toHaveLength(1);
    const dbBooking = bookings[0];
    expect(dbBooking.status).toBe("held");
    expect(Number(dbBooking.total_amount)).toBe(175_000);
    expect(dbBooking.showtime_id).toBe(SHOWTIME_2D_ID);
    expect(dbBooking.guest_token_hash).toBeTruthy();
    expect(dbBooking.guest_token_hash.length).toBe(32);

    // Mã đặt chỗ hiển thị trên UI phải khớp chính xác với PostgreSQL
    await expect(page.getByText(dbBooking.booking_code)).toBeVisible();

    const lockedSeats = await testDb("showtime_seats")
      .where({ booking_id: dbBooking.id })
      .orderBy("seat_id")
      .pluck("seat_id");
    expect(lockedSeats).toEqual([SEAT_A1, SEAT_A2]);

    const bookingSeats = await testDb("booking_seats")
      .where({ booking_id: dbBooking.id })
      .orderBy("seat_id")
      .select("seat_id", "unit_price");
    expect(bookingSeats.map((row) => [row.seat_id, Number(row.unit_price)])).toEqual([
      [SEAT_A1, 80_000],
      [SEAT_A2, 95_000],
    ]);

    const idempotencyCount = await testDb("hold_idempotency_keys")
      .count("* as count")
      .first();
    expect(Number(idempotencyCount.count)).toBe(1);

    // Xác minh guestToken không lọt ra URL, localStorage hay sessionStorage
    const storageSnapshot = await page.evaluate(() => ({
      url: window.location.href,
      local: JSON.stringify(window.localStorage),
      session: JSON.stringify(window.sessionStorage),
    }));
    expect(storageSnapshot.local).toBe("{}");
    expect(storageSnapshot.session).toBe("{}");

    // Đi tiếp sang bước 2 giữ nguyên thông tin phiên đặt chỗ trong bộ nhớ
    await page.getByRole("link", { name: /Tiếp tục chọn bắp nước/i }).click();
    await expect(page).toHaveURL(new RegExp(`/booking/${SHOWTIME_2D_ID}/combos$`));
    await expect(page.getByText(dbBooking.booking_code)).toBeVisible();
  });

  test("handles real PostgreSQL 409 SEAT_UNAVAILABLE conflict, refreshes seat map and completes re-hold", async ({
    page,
  }) => {
    await page.goto(`/booking/${SHOWTIME_2D_ID}/seats`);
    await expect(page.getByText(/Còn trống\s*12\s*\/\s*12\s*ghế/i)).toBeVisible();

    await page.getByRole("button", { name: /^Ghế C1,/i }).click();
    await page.getByRole("button", { name: /^Ghế C2,/i }).click();

    // Một khách khác gọi Core API thật giữ ghế C1 trước khi trình duyệt gửi yêu cầu
    const competingRes = await fetch(`${API_BASE}/bookings/holds`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": randomUUID(),
      },
      body: JSON.stringify({
        showtimeId: SHOWTIME_2D_ID,
        seatIds: [SEAT_C1],
      }),
    });
    expect(competingRes.status).toBe(201);

    // Trình duyệt gửi giữ C1 + C2 -> Core API thật trả 409 SEAT_UNAVAILABLE
    await page.getByRole("button", { name: "Giữ ghế (2)" }).click();
    await expect(
      page.getByRole("heading", { level: 2, name: "Ghế vừa được khách khác chọn" }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /Ghế C1,.*Đang được giữ/i })).toBeDisabled();
    await expect(page.getByRole("button", { name: /^Ghế C2,/i })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // Khách xác nhận lại chỉ giữ ghế C2 -> thành công thật trong PostgreSQL
    await page.getByRole("button", { name: "Giữ ghế (1)" }).click();
    await expect(
      page.getByRole("heading", { level: 2, name: "Giữ ghế thành công" }),
    ).toBeVisible();

    const bookings = await testDb("bookings").orderBy("created_at").select("*");
    expect(bookings).toHaveLength(2);
    const c2Row = await testDb("showtime_seats").where({ seat_id: SEAT_C2 }).first();
    expect(c2Row.booking_id).toBe(bookings[1].id);
  });

  test("rejects real 422 INVALID_SEAT_SELECTION single-seat gap without persisting booking in PostgreSQL", async ({
    page,
  }) => {
    await page.goto(`/booking/${SHOWTIME_2D_ID}/seats`);
    await expect(page.getByText(/Còn trống\s*12\s*\/\s*12\s*ghế/i)).toBeVisible();

    // Chọn C2 để hở ghế lẻ C1 ở đầu hàng C (8 ghế liên tiếp)
    await page.getByRole("button", { name: /^Ghế C2,/i }).click();
    await expect(page.getByText(/để trống 1 ghế lẻ/i)).toBeVisible();

    await page.getByRole("button", { name: "Giữ ghế (1)" }).click();
    await expect(
      page.getByRole("heading", { level: 2, name: "Lựa chọn ghế chưa hợp lệ" }),
    ).toBeVisible();

    const bookingsCount = await testDb("bookings").count("* as count").first();
    expect(Number(bookingsCount.count)).toBe(0);
  });
});
