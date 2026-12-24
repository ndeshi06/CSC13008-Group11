import { test, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { createDatabase } from "../../services/api/src/db.js";
import { seedDemo } from "../../services/api/db/demo/index.js";
import { demoId } from "../../services/api/db/seeds/001_demo_catalog.js";
import { createTicketQrPayload } from "../../services/api/src/management/ticket-security.js";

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

const INTEGRATION_JWT_SECRET = randomBytes(48).toString("hex");
const INTEGRATION_QR_SECRET = randomBytes(48).toString("hex");
const DEMO_PASSWORD = "integration-test-password";

const DEMO_ENV = {
  NODE_ENV: "test",
  DEMO_SEED_ENABLED: "true",
  DEMO_ADMIN_PASSWORD: DEMO_PASSWORD,
  DEMO_MANAGER_PASSWORD: DEMO_PASSWORD,
  DEMO_STAFF_PASSWORD: DEMO_PASSWORD,
  DEMO_CUSTOMER_PASSWORD: DEMO_PASSWORD,
  TICKET_QR_SECRET: INTEGRATION_QR_SECRET,
};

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
      JWT_SECRET: INTEGRATION_JWT_SECRET,
      TICKET_QR_SECRET: INTEGRATION_QR_SECRET,
      GUEST_TOKEN_SECRET: randomBytes(32).toString("hex"),
      CORS_ORIGINS: [...new Set([
        ...(process.env.CORS_ORIGINS ?? "")
          .split(",")
          .map((origin) => origin.trim())
          .filter(Boolean),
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
    throw new Error(
      `Core API health check failed with status ${health.status}`,
    );
  }

  return child;
}

async function seedStaffFixtures() {
  await seedDemo(testDb, {
    env: DEMO_ENV,
    now: new Date(),
  });
}

async function withShowtimeInCheckInWindow(showtimeId, run) {
  const original = await testDb("showtimes")
    .where({ id: showtimeId })
    .first("status", "starts_at", "ends_at");
  const startsAt = new Date(Date.now() - 60_000);
  await testDb("showtimes").where({ id: showtimeId }).update({
    status: "started",
    starts_at: startsAt,
    ends_at: new Date(startsAt.getTime() + 105 * 60_000),
  });

  try {
    return await run();
  } finally {
    await testDb("showtimes").where({ id: showtimeId }).update(original);
  }
}

async function loginAsStaff(page) {
  await page.goto("/auth/login");

  await page.locator("#login-email").fill("staff@example.test");
  await page.locator("#login-password").fill(DEMO_PASSWORD);

  await page.getByRole("button", { name: /đăng nhập/i }).click();

  await expect(page).toHaveURL(/\/staff$/);

  await expect(
    page.getByRole("heading", {
      level: 1,
      name: /soát vé/i,
    }),
  ).toBeVisible();
}

async function submitQr(page, qrPayload) {
  await page.getByLabel("Mã QR vé").fill(qrPayload);

  await page
    .getByRole("button", { name: /xác thực và check-in/i })
    .click();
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
    await page.goto("/movies");

    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Khám phá phim",
      }),
    ).toBeVisible();

    await expect(
      page.getByRole("link", {
        name: "Chuyến tàu đêm",
        exact: true,
      }),
    ).toBeVisible();

    await page
      .getByRole("link", {
        name: "Chuyến tàu đêm",
        exact: true,
      })
      .click();

    await expect(page).toHaveURL(
      new RegExp(`/movies/${MOVIE_DEMO_ID}$`),
    );

    await expect(
      page.getByRole("heading", {
        level: 1,
        name: "Chuyến tàu đêm",
      }),
    ).toBeVisible();

    await page
      .getByRole("link", {
        name: /Xem lịch chiếu phim này/i,
      })
      .click();

    await expect(page).toHaveURL(
      new RegExp(`/showtimes\\?movieId=${MOVIE_DEMO_ID}$`),
    );

    await expect(page.getByText(/Phòng 1/).first()).toBeVisible();

    await page.getByLabel("Định dạng").selectOption("2D");

    await page
      .getByRole("link", {
        name: /Chọn ghế suất/i,
      })
      .first()
      .click();

    await expect(page).toHaveURL(
      new RegExp(`/booking/${SHOWTIME_2D_ID}/seats$`),
    );

    await expect(
      page.getByText(/Còn trống\s*12\s*\/\s*12\s*ghế/i),
    ).toBeVisible();

    await page.getByRole("button", { name: /^Ghế A1,/i }).click();
    await page.getByRole("button", { name: /^Ghế A2,/i }).click();

    await page.getByRole("button", { name: "Giữ ghế (2)" }).click();

    await expect(
      page.getByRole("heading", {
        level: 2,
        name: "Giữ ghế thành công",
      }),
    ).toBeVisible();

    await expect(page.getByText(/175\.000/)).toBeVisible();

    await expect(
      page.getByLabel(/Thời gian giữ ghế còn lại/i),
    ).toBeVisible();

    const bookings = await testDb("bookings").select("*");

    expect(bookings).toHaveLength(1);

    const dbBooking = bookings[0];

    expect(dbBooking.status).toBe("held");
    expect(Number(dbBooking.total_amount)).toBe(175_000);
    expect(dbBooking.showtime_id).toBe(SHOWTIME_2D_ID);
    expect(dbBooking.guest_token_hash).toBeTruthy();
    expect(dbBooking.guest_token_hash.length).toBe(32);

    await expect(
      page.getByText(dbBooking.booking_code),
    ).toBeVisible();

    const lockedSeats = await testDb("showtime_seats")
      .where({ booking_id: dbBooking.id })
      .orderBy("seat_id")
      .pluck("seat_id");

    expect(lockedSeats).toEqual([SEAT_A1, SEAT_A2]);

    const bookingSeats = await testDb("booking_seats")
      .where({ booking_id: dbBooking.id })
      .orderBy("seat_id")
      .select("seat_id", "unit_price");

    expect(
      bookingSeats.map((row) => [
        row.seat_id,
        Number(row.unit_price),
      ]),
    ).toEqual([
      [SEAT_A1, 80_000],
      [SEAT_A2, 95_000],
    ]);

    const idempotencyCount = await testDb("hold_idempotency_keys")
      .count("* as count")
      .first();

    expect(Number(idempotencyCount.count)).toBe(1);

    const storageSnapshot = await page.evaluate(() => ({
      url: window.location.href,
      local: JSON.stringify(window.localStorage),
      session: JSON.stringify(window.sessionStorage),
    }));

    expect(storageSnapshot.local).toBe("{}");
    expect(storageSnapshot.session).toBe("{}");

    await page
      .getByRole("link", {
        name: /Tiếp tục chọn bắp nước/i,
      })
      .click();

    await expect(page).toHaveURL(
      new RegExp(`/booking/${SHOWTIME_2D_ID}/combos$`),
    );

    await expect(
      page.getByText(dbBooking.booking_code),
    ).toBeVisible();
  });

  test("handles real PostgreSQL 409 SEAT_UNAVAILABLE conflict, refreshes seat map and completes re-hold", async ({
    page,
  }) => {
    await page.goto(`/booking/${SHOWTIME_2D_ID}/seats`);

    await expect(
      page.getByText(/Còn trống\s*12\s*\/\s*12\s*ghế/i),
    ).toBeVisible();

    await page.getByRole("button", { name: /^Ghế C1,/i }).click();
    await page.getByRole("button", { name: /^Ghế C2,/i }).click();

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

    await page.getByRole("button", { name: "Giữ ghế (2)" }).click();

    await expect(
      page.getByRole("heading", {
        level: 2,
        name: "Ghế vừa được khách khác chọn",
      }),
    ).toBeVisible();

    await expect(
      page.getByRole("button", {
        name: /Ghế C1,.*Đang được giữ/i,
      }),
    ).toBeDisabled();

    await expect(
      page.getByRole("button", {
        name: /^Ghế C2,/i,
      }),
    ).toHaveAttribute("aria-pressed", "true");

    await page.getByRole("button", { name: "Giữ ghế (1)" }).click();

    await expect(
      page.getByRole("heading", {
        level: 2,
        name: "Giữ ghế thành công",
      }),
    ).toBeVisible();

    const bookings = await testDb("bookings")
      .orderBy("created_at")
      .select("*");

    expect(bookings).toHaveLength(2);

    const c2Row = await testDb("showtime_seats")
      .where({ seat_id: SEAT_C2 })
      .first();

    expect(c2Row.booking_id).toBe(bookings[1].id);
  });

  test("rejects real 422 INVALID_SEAT_SELECTION single-seat gap without persisting booking in PostgreSQL", async ({
    page,
  }) => {
    await page.goto(`/booking/${SHOWTIME_2D_ID}/seats`);

    await expect(
      page.getByText(/Còn trống\s*12\s*\/\s*12\s*ghế/i),
    ).toBeVisible();

    await page.getByRole("button", { name: /^Ghế C2,/i }).click();

    await expect(
      page.getByText(/để trống 1 ghế lẻ/i),
    ).toBeVisible();

    await page.getByRole("button", { name: "Giữ ghế (1)" }).click();

    await expect(
      page.getByRole("heading", {
        level: 2,
        name: "Lựa chọn ghế chưa hợp lệ",
      }),
    ).toBeVisible();

    const bookingsCount = await testDb("bookings")
      .count("* as count")
      .first();

    expect(Number(bookingsCount.count)).toBe(0);
  });

  test("Staff UI checks in a real ticket once and rejects reuse", async ({
    page,
  }) => {
    await seedStaffFixtures();

    const ticketId = demoId(6060);
    const booking = await testDb("bookings")
      .where({ id: demoId(4006) })
      .first("showtime_id");

    const qrPayload = createTicketQrPayload(
      ticketId,
      INTEGRATION_QR_SECRET,
    );

    await withShowtimeInCheckInWindow(booking.showtime_id, async () => {
      await loginAsStaff(page);
      await submitQr(page, qrPayload);

      await expect(
        page.locator('[role="status"]'),
      ).toContainText(/check-in thành công/i);

      const checkedInTicket = await testDb("tickets")
        .where({ id: ticketId })
        .first();

      expect(checkedInTicket).toBeTruthy();
      expect(checkedInTicket.checked_in_at).toBeTruthy();
      expect(checkedInTicket.checked_in_by).toBeTruthy();

      const originalCheckedInAt = checkedInTicket.checked_in_at;

      await submitQr(page, qrPayload);

      await expect(
        page.getByRole("alert"),
      ).toBeVisible();

      const reusedTicket = await testDb("tickets")
        .where({ id: ticketId })
        .first();

      expect(reusedTicket.checked_in_at).toEqual(originalCheckedInAt);
    });
  });

  test("Staff UI rejects an invalid QR payload", async ({ page }) => {
    await seedStaffFixtures();

    await loginAsStaff(page);
    await submitQr(page, "invalid-qr-payload");

    await expect(
      page.getByRole("alert"),
    ).toBeVisible();

    const ticket = await testDb("tickets")
      .where({ id: demoId(6060) })
      .first();

    expect(ticket.checked_in_at).toBeNull();
  });

  test("Staff UI rejects a ticket belonging to an expired booking", async ({
    page,
  }) => {
    await seedStaffFixtures();

    const bookingId = demoId(4007);
    const ticketId = demoId(6070);

    const ticketBefore = await testDb("tickets")
      .where({ id: ticketId })
      .first();

    expect(ticketBefore).toBeTruthy();
    expect(ticketBefore.checked_in_at).toBeNull();

    await testDb("bookings")
      .where({ id: bookingId })
      .update({ status: "expired" });

    const expiredQr = createTicketQrPayload(
      ticketId,
      INTEGRATION_QR_SECRET,
    );

    await loginAsStaff(page);
    await submitQr(page, expiredQr);

    await expect(
      page.getByRole("alert"),
    ).toBeVisible();

    const ticketAfter = await testDb("tickets")
      .where({ id: ticketId })
      .first();

    expect(ticketAfter.checked_in_at).toBeNull();
  });
});
