import { test, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { createDatabase } from "../../services/api/src/db.js";
import { seedDemo } from "../../services/api/db/demo/index.js";
import { issueAccessToken } from "../../services/api/src/auth/security.js";

const HOST = "127.0.0.1";
const API_PORT = Number(process.env.INTEGRATION_API_PORT ?? 3000);
const WEB_PORT = Number(process.env.INTEGRATION_WEB_PORT ?? 5173);
const API_BASE = `http://${HOST}:${API_PORT}/api/v1`;

const PASSWORD = "integration-test-password";
const JWT_SECRET = randomBytes(48).toString("hex");
const QR_SECRET = randomBytes(48).toString("hex");

const DEMO_ENV = {
  NODE_ENV: "test",
  DEMO_SEED_ENABLED: "true",
  DEMO_ADMIN_EMAIL: "admin@example.test",
  DEMO_ADMIN_PASSWORD: PASSWORD,
  DEMO_MANAGER_EMAIL: "manager@example.test",
  DEMO_MANAGER_PASSWORD: PASSWORD,
  DEMO_STAFF_EMAIL: "staff@example.test",
  DEMO_STAFF_PASSWORD: PASSWORD,
  DEMO_CUSTOMER_PASSWORD: PASSWORD,
  TICKET_QR_SECRET: QR_SECRET,
};

let adminDb;
let db;
let schema;
let apiChild;
let adminAccessToken;
let managerAccessToken;
let staffAccessToken;

async function startApi(databaseUrl) {
  const serverPath = fileURLToPath(
    new URL("../../services/api/src/server.js", import.meta.url),
  );

  const child = spawn(process.execPath, [serverPath], {
    env: {
      ...process.env,
      ...DEMO_ENV,
      DATABASE_URL: databaseUrl,
      HOST,
      PORT: String(API_PORT),
      JWT_SECRET,
      TICKET_QR_SECRET: QR_SECRET,
      GUEST_TOKEN_SECRET: randomBytes(32).toString("hex"),
      CORS_ORIGINS: [
        `http://${HOST}:${WEB_PORT}`,
        `http://localhost:${WEB_PORT}`,
      ].join(","),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let logs = "";

  child.on("error", (error) => {
    logs += String(error);
  });

  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8").on("data", (chunk) => {
      logs += chunk;
    });
  }

  const deadline = Date.now() + 30000;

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
    throw new Error(`API failed to start:\n${logs}`);
  }

  const health = await fetch(`${API_BASE}/health`);

  if (!health.ok) {
    child.kill("SIGTERM");
    throw new Error(`API health check failed: ${health.status}`);
  }

  return child;
}

async function login(page, role) {
  await page.goto("/auth/login");

  const accounts = {
    admin: "admin@example.test",
    manager: "manager@example.test",
    staff: "staff@example.test",
  };

  const email = accounts[role];

  if (!email) {
    throw new Error(`Unknown login role: ${role}`);
  }

  const loginResponsePromise = page.waitForResponse(
    (response) =>
      response.url().includes("/auth/login") &&
      response.request().method() === "POST",
  );

  await page.locator("#login-email").fill(email);
  await page.locator("#login-password").fill(PASSWORD);
  await page.locator("#login-password").press("Enter");

  const loginResponse = await loginResponsePromise;

  expect(
    loginResponse.ok(),
    `Login failed for ${role}: ${loginResponse.status()}`,
  ).toBeTruthy();

  const body = await loginResponse.json();

  expect(body.accessToken).toBeTruthy();

  if (role === "admin") adminAccessToken = body.accessToken;
  if (role === "manager") managerAccessToken = body.accessToken;
  if (role === "staff") staffAccessToken = body.accessToken;

  await expect(page).not.toHaveURL(/\/auth\/login/, {
    timeout: 15000,
  });
}

async function getAccessToken(request, role) {
  const existingToken = {
    admin: adminAccessToken,
    manager: managerAccessToken,
  }[role];

  if (existingToken) {
    return existingToken;
  }

  const credentials = {
    admin: {
      email: "admin@example.test",
      password: PASSWORD,
    },
    manager: {
      email: "manager@example.test",
      password: PASSWORD,
    },
  };

  const account = credentials[role];

  if (!account) {
    throw new Error(`Unknown login role: ${role}`);
  }

  const response = await request.post(`${API_BASE}/auth/login`, {
    data: account,
  });

  expect(response.ok(), `${role} login failed: ${response.status()}`).toBeTruthy();

  const body = await response.json();
  expect(body.accessToken).toBeTruthy();

  if (role === "admin") adminAccessToken = body.accessToken;
  if (role === "manager") managerAccessToken = body.accessToken;

  return body.accessToken;
}

async function openCreateForm(page) {
  const container = page.locator(".workspace-create");
  const summary = container.locator("summary");

  const isOpen = await container.getAttribute("open");

  if (isOpen === null) {
    await summary.click();
  }

  await expect(container.locator("form")).toBeVisible();
}

async function findShowtimeRecord(page, showtimeId) {
  const records = page.locator(".workspace-record");

  await expect(records.first()).toBeVisible();

  for (let i = 0; i < 50; i++) {
    const record = page.locator(
      `.workspace-record[data-showtime-id="${showtimeId}"]`,
    );

    if (await record.count()) {
      return record.first();
    }

    const nextButton = page.getByRole("button", {
      name: "Sau",
    });

    if (
      !(await nextButton.isVisible().catch(() => false)) ||
      !(await nextButton.isEnabled())
    ) {
      break;
    }

    const responsePromise = page.waitForResponse(
      (response) =>
        response.url().includes("/management/showtimes") &&
        response.request().method() === "GET",
    );

    await nextButton.click();
    await responsePromise;
  }

  throw new Error(
    `Showtime ${showtimeId} was not found in management pages`,
  );
}

function createButton(page) {
  return page.locator(".workspace-create form button[type='submit']").last();
}

async function selectFirstGenre(page) {
  const selects = page.locator(".workspace-create select");
  const count = await selects.count();

  let genreSelect;

  for (let i = 0; i < count; i++) {
    const select = selects.nth(i);
    const id = (await select.getAttribute("id")) ?? "";
    const name = (await select.getAttribute("name")) ?? "";

    if (/genre|category/i.test(`${id} ${name}`)) {
      genreSelect = select;
      break;
    }
  }

  if (!genreSelect) {
    genreSelect = page.locator(".workspace-create select[multiple]").first();
  }

  await expect(
    genreSelect,
    "Movie create form must contain a genre select",
  ).toBeAttached();

  await genreSelect.selectOption({ index: 0 });
}

test.describe("Admin and Manager real API + PostgreSQL E2E", () => {
  test.beforeAll(async () => {
    const baseUrl = process.env.TEST_DATABASE_URL;

    if (!baseUrl) {
      throw new Error(
        "Set TEST_DATABASE_URL before running integration E2E.",
      );
    }

    schema = `e2e_admin_manager_${randomUUID().replaceAll("-", "")}`;

    adminDb = createDatabase({ DATABASE_URL: baseUrl });

    await adminDb.raw("create schema ??", [schema]);

    const schemaUrl = new URL(baseUrl);
    schemaUrl.searchParams.set("options", `-c search_path=${schema}`);

    db = createDatabase({ DATABASE_URL: schemaUrl.href });

    await db.migrate.latest();
    await db.seed.run();

    await seedDemo(db, {
      env: DEMO_ENV,
      now: new Date(),
    });

    apiChild = await startApi(schemaUrl.href);
  });

  test.afterAll(async () => {
    if (
      apiChild &&
      apiChild.exitCode === null &&
      apiChild.signalCode === null
    ) {
      const exited = once(apiChild, "exit");
      apiChild.kill("SIGTERM");
      await exited;
    }

    if (db) {
      await db.destroy();
    }

    if (adminDb && schema) {
      try {
        await adminDb.raw("drop schema if exists ?? cascade", [schema]);
      } finally {
        await adminDb.destroy();
      }
    }
  });

  test("Admin creates a cinema through UI and data persists in PostgreSQL", async ({
    page,
  }) => {
    await login(page, "admin");
    await page.goto("/admin/cinemas");

    await expect(
      page.getByRole("heading", { name: "Quản lý cụm rạp" }),
    ).toBeVisible();

    await openCreateForm(page);

    const cinemaName = `E2E Cinema ${randomUUID().slice(0, 8)}`;

    await page.locator("#cinemas-name").fill(cinemaName);
    await page.locator("#cinemas-address").fill("123 E2E Test Street");
    await page.locator("#cinemas-city").fill("Ho Chi Minh City");

    await createButton(page).click();

    await expect(
      page.getByText(cinemaName, { exact: true }),
    ).toBeVisible();

    const saved = await db("cinemas")
      .where({ name: cinemaName })
      .first();

    expect(saved).toBeTruthy();
    expect(saved.address).toBe("123 E2E Test Street");
    expect(saved.city).toBe("Ho Chi Minh City");
  });

  test("Admin creates a movie through UI and data persists in PostgreSQL", async ({
    page,
  }) => {
    await login(page, "admin");
    await page.goto("/admin/movies");

    await expect(
      page.getByRole("heading", { name: "Quản lý phim" }),
    ).toBeVisible();

    await openCreateForm(page);

    const suffix = randomUUID().slice(0, 8);
    const title = `E2E Movie ${suffix}`;
    const slug = `e2e-movie-${suffix}`;

    await page.locator("#movies-title").fill(title);
    await page.locator("#movies-slug").fill(slug);
    await page.locator("#movies-synopsis").fill("Integration test movie");
    await page.locator("#movies-durationMinutes").fill("110");
    await page.locator("#movies-ageRating").selectOption("P");

    await page
      .locator("#movies-posterUrl")
      .fill("https://example.com/poster.jpg");

    await page.locator("#movies-releaseDate").fill("2026-12-20");
    await page.locator("#movies-status").selectOption("coming_soon");

    await selectFirstGenre(page);

    await createButton(page).click();

    await expect(
      page.getByText(title, { exact: true }),
    ).toBeVisible();

    const saved = await db("movies")
      .where({ slug })
      .first();

    expect(saved).toBeTruthy();
    expect(saved.title).toBe(title);
    expect(Number(saved.duration_minutes)).toBe(110);
  });

  test("Admin creates a room and showtime through UI and data persists in PostgreSQL", async ({
    page,
  }) => {
    await login(page, "admin");

    const cinema = await db("cinemas").first();
    const movie = await db("movies").first();

    expect(cinema).toBeTruthy();
    expect(movie).toBeTruthy();

    await page.goto("/admin/rooms");

    await expect(
      page.getByRole("heading", { name: "Quản lý phòng chiếu" }),
    ).toBeVisible();

    await openCreateForm(page);

    const roomName = `E2E Room ${randomUUID().slice(0, 8)}`;

    await page.locator("#rooms-cinemaId").selectOption(String(cinema.id));
    await page.locator("#rooms-name").fill(roomName);
    await page.locator("#rooms-supportedFormats").selectOption("2D");

    await createButton(page).click();

    await expect(
      page.getByText(roomName, { exact: true }),
    ).toBeVisible();

    const savedRoom = await db("rooms")
      .where({
        cinema_id: cinema.id,
        name: roomName,
      })
      .first();

    expect(savedRoom).toBeTruthy();

    await page.goto("/admin/showtimes");

    await expect(
      page.getByRole("heading", { name: "Quản lý suất chiếu" }),
    ).toBeVisible();

    await page.getByText("Lập suất chiếu nháp").click();

    const futureDate = new Date(Date.now() + 48 * 60 * 60 * 1000);

    const startsAt = new Date(
      futureDate.getTime() -
        futureDate.getTimezoneOffset() * 60_000,
    )
      .toISOString()
      .slice(0, 16);

    await page.locator("#showtimes-movieId").selectOption(String(movie.id));
    await page.locator("#showtimes-cinemaId").selectOption(String(cinema.id));
    await page.locator("#showtimes-roomId").selectOption(String(savedRoom.id));
    await page.locator("#showtimes-startsAt").fill(startsAt);
    await page.locator("#showtimes-format").selectOption("2D");

    const showtimeResponsePromise = page.waitForResponse(
    (response) =>
        response.url().includes("/management/showtimes") &&
        response.request().method() === "POST",
    );

    await page.getByRole("button", { name: "Tạo suất chiếu" }).click();

    const showtimeResponse = await showtimeResponsePromise;

    expect(
    showtimeResponse.ok(),
    `Showtime creation failed: ${showtimeResponse.status()} ${await showtimeResponse.text()}`,
    ).toBeTruthy();

    const savedShowtime = await db("showtimes")
    .where({
        movie_id: movie.id,
        room_id: savedRoom.id,
    })
    .orderBy("starts_at", "desc")
    .first();

    expect(savedShowtime).toBeTruthy();
    expect(savedShowtime.status).toBe("draft");
  });

  test("Manager can access showtime management but cannot access Admin movie management", async ({
    page,
  }) => {
    await login(page, "manager");

    await page.goto("/manager/showtimes");

    await expect(
      page.getByRole("heading", { name: "Quản lý suất chiếu" }),
    ).toBeVisible();

    await expect(
      page.getByText("Lập suất chiếu nháp"),
    ).toBeVisible();

    await page.goto("/admin/movies");

    await expect(
      page.getByRole("heading", { name: "Quản lý phim" }),
    ).toHaveCount(0);
  });

  test("Manager cannot create showtime outside assigned cinema", async ({
    page,
    request,
  }) => {
    await login(page, "manager");

    const loginResponse = await request.post(`${API_BASE}/auth/login`, {
      data: {
        email: "manager@example.test",
        password: PASSWORD,
      },
    });

    expect(loginResponse.ok()).toBeTruthy();

    const loginBody = await loginResponse.json();

    const accessToken = loginBody.accessToken;
    managerAccessToken = accessToken;
    const managerCinemaId = loginBody.user?.cinemaId;

    expect(accessToken).toBeTruthy();
    expect(managerCinemaId).toBeTruthy();

    const otherCinema = await db("cinemas")
      .whereNot({ id: managerCinemaId })
      .first();

    expect(otherCinema).toBeTruthy();

    const otherRoom = await db("rooms")
      .where({
        cinema_id: otherCinema.id,
        is_active: true,
      })
      .first();

    expect(otherRoom).toBeTruthy();

    const movie = await db("movies").first();

    expect(movie).toBeTruthy();

    const startsAt = new Date(
      Date.now() + 48 * 60 * 60 * 1000,
    );

    const response = await request.post(
      `${API_BASE}/management/showtimes`,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        data: {
          movieId: movie.id,
          cinemaId: otherCinema.id,
          roomId: otherRoom.id,
          startsAt: startsAt.toISOString(),
          format: "2D",
        },
      },
    );

    expect(response.status()).toBe(404);

    const errorBody = await response.json();

    expect(errorBody.error.code).toBe("NOT_FOUND");
    expect(errorBody.error.message).toBe("Cinema not found.");

    const createdShowtime = await db("showtimes")
      .where({
        room_id: otherRoom.id,
        movie_id: movie.id,
      })
      .whereBetween("starts_at", [
        new Date(startsAt.getTime() - 60_000),
        new Date(startsAt.getTime() + 60_000),
      ])
      .first();

    expect(createdShowtime).toBeFalsy();
  });

  test("Admin updates a cinema through UI and the next GET reflects PostgreSQL data", async ({
    page,
  }) => {
    await login(page, "admin");
    await page.goto("/admin/cinemas");

    const records = page.locator(".workspace-record");
    await expect(records.first()).toBeVisible();

    const recordTexts = await records.allInnerTexts();
    const cinemas = await db("cinemas").select("*");

    let cinema;
    let recordIndex = -1;

    for (let i = 0; i < recordTexts.length; i++) {
      const matches = cinemas
        .filter((item) => recordTexts[i].includes(item.name))
        .sort((a, b) => b.name.length - a.name.length);

      if (matches.length) {
        cinema = matches[0];
        recordIndex = i;
        break;
      }
    }

    expect(cinema).toBeTruthy();

    const record = records.nth(recordIndex);
    const updatedName = `${cinema.name} Updated`;
    const updatedAddress = "456 Updated E2E Street";

    await record.getByRole("button", { name: "Sửa" }).click();
    await record.locator("#cinemas-name").fill(updatedName);
    await record.locator("#cinemas-address").fill(updatedAddress);
    await record.locator("#cinemas-city").fill("Thu Duc City");

    const patchPromise = page.waitForResponse(
      (response) =>
        response.url().includes(`/admin/cinemas/${cinema.id}`) &&
        response.request().method() === "PATCH",
    );

    await record.getByRole("button", { name: "Lưu" }).click();

    const patchResponse = await patchPromise;

    expect(
      patchResponse.ok(),
      `Cinema PATCH failed: ${patchResponse.status()} ${await patchResponse.text()}`,
    ).toBeTruthy();

    const saved = await db("cinemas")
      .where({ id: cinema.id })
      .first();

    expect(saved.name).toBe(updatedName);
    expect(saved.address).toBe(updatedAddress);
    expect(saved.city).toBe("Thu Duc City");

    await page.reload();

    const refreshedRecord = page.locator(".workspace-record").filter({
      hasText: updatedName,
    });

    await expect(refreshedRecord).toBeVisible();
    await expect(refreshedRecord).toContainText(updatedAddress);

    const savedAfterReload = await db("cinemas")
      .where({ id: cinema.id })
      .first();

    expect(savedAfterReload.name).toBe(updatedName);
    expect(savedAfterReload.address).toBe(updatedAddress);
  });

  test("Admin updates a movie through UI and the next GET reflects PostgreSQL data", async ({
    page,
  }) => {
    await login(page, "admin");
    await page.goto("/admin/movies");

    const records = page.locator(".workspace-record");
    await expect(records.first()).toBeVisible();

    const recordTexts = await records.allInnerTexts();
    const movies = await db("movies").select("*");

    let movie;
    let recordIndex = -1;

    for (let i = 0; i < recordTexts.length; i++) {
      const matches = movies
        .filter((item) => recordTexts[i].includes(item.title))
        .sort((a, b) => b.title.length - a.title.length);

      if (matches.length) {
        movie = matches[0];
        recordIndex = i;
        break;
      }
    }

    expect(movie).toBeTruthy();

    const record = records.nth(recordIndex);
    const updatedTitle = `${movie.title} Updated`;
    const updatedSlug = `${movie.slug}-updated`;

    await record.getByRole("button", { name: "Sửa" }).click();
    await record.locator("#movies-title").fill(updatedTitle);
    await record.locator("#movies-slug").fill(updatedSlug);
    await record.locator("#movies-durationMinutes").fill("125");

    const patchPromise = page.waitForResponse(
      (response) =>
        response.url().includes(`/admin/movies/${movie.id}`) &&
        response.request().method() === "PATCH",
    );

    await record.getByRole("button", { name: "Lưu" }).click();

    const patchResponse = await patchPromise;

    expect(
      patchResponse.ok(),
      `Movie PATCH failed: ${patchResponse.status()} ${await patchResponse.text()}`,
    ).toBeTruthy();

    const saved = await db("movies")
      .where({ id: movie.id })
      .first();

    expect(saved.title).toBe(updatedTitle);
    expect(saved.slug).toBe(updatedSlug);
    expect(Number(saved.duration_minutes)).toBe(125);

    await page.reload();

    const refreshedRecord = page.locator(".workspace-record").filter({
      hasText: updatedTitle,
    });

    await expect(refreshedRecord).toBeVisible();

    const savedAfterReload = await db("movies")
      .where({ id: movie.id })
      .first();

    expect(savedAfterReload.title).toBe(updatedTitle);
    expect(savedAfterReload.slug).toBe(updatedSlug);
  });

  test("Admin updates a room through UI and the next GET reflects PostgreSQL data", async ({
    page,
  }) => {
    await login(page, "admin");
    await page.goto("/admin/rooms");

    const cinema = await db("cinemas").first();
    expect(cinema).toBeTruthy();

    await openCreateForm(page);

    const originalName = `E2E Update Room ${randomUUID().slice(0, 8)}`;

    await page.locator("#rooms-cinemaId").selectOption(String(cinema.id));
    await page.locator("#rooms-name").fill(originalName);
    await page.locator("#rooms-supportedFormats").selectOption("2D");

    const createPromise = page.waitForResponse(
        (response) =>
        response.url().includes("/admin/rooms") &&
        response.request().method() === "POST",
    );

    await createButton(page).click();

    const createResponse = await createPromise;

    expect(
        createResponse.ok(),
        `Room creation failed: ${createResponse.status()} ${await createResponse.text()}`,
    ).toBeTruthy();

    const room = await db("rooms")
        .where({
        cinema_id: cinema.id,
        name: originalName,
        })
        .first();

    expect(room).toBeTruthy();

    const record = page.locator(".workspace-record").filter({
        hasText: originalName,
    });

    await expect(record).toBeVisible();

    const updatedName = `${originalName} Updated`;

    await record.getByRole("button", { name: "Sửa" }).click();
    await record.locator("#rooms-name").fill(updatedName);

    const patchPromise = page.waitForResponse(
        (response) =>
        response.url().includes(`/admin/rooms/${room.id}`) &&
        response.request().method() === "PATCH",
    );

    await record.getByRole("button", { name: "Lưu" }).click();

    const patchResponse = await patchPromise;

    expect(
        patchResponse.ok(),
        `Room PATCH failed: ${patchResponse.status()} ${await patchResponse.text()}`,
    ).toBeTruthy();

    const saved = await db("rooms")
        .where({ id: room.id })
        .first();

    expect(saved.name).toBe(updatedName);

    await page.reload();

    const refreshedRecord = page.locator(".workspace-record").filter({
        hasText: updatedName,
    });

    await expect(refreshedRecord).toBeVisible();

    const savedAfterReload = await db("rooms")
        .where({ id: room.id })
        .first();

    expect(savedAfterReload.name).toBe(updatedName);
  });


  test("Admin changes showtime status through UI and persists it to DB", async ({
    page,
  }) => {
    await login(page, "admin");

    const movie = await db("movies").first();
    const cinema = await db("cinemas").first();

    expect(movie).toBeTruthy();
    expect(cinema).toBeTruthy();

    const suffix = randomUUID().slice(0, 8);
    const roomName = `E2E Status Room ${suffix}`;

    const seatType = "standard";

    const pricingRule = await db("pricing_rules")
    .where({
        cinema_id: cinema.id,
        format: "2D",
        seat_type: seatType,
        is_active: true,
    })
    .first("id");

    expect(
    pricingRule,
    `Cinema ${cinema.id} must have an active 2D standard pricing rule`,
    ).toBeTruthy();

    const futureDate = new Date(Date.now() + 72 * 60 * 60 * 1000);
    const startsAt = new Date(
        futureDate.getTime() - futureDate.getTimezoneOffset() * 60_000,
    )
        .toISOString()
        .slice(0, 16);

    await page.goto("/admin/rooms");
    await openCreateForm(page);

    await page.locator("#rooms-cinemaId").selectOption(String(cinema.id));
    await page.locator("#rooms-name").fill(roomName);
    await page.locator("#rooms-supportedFormats").selectOption("2D");

    const roomCreatePromise = page.waitForResponse(
        (response) =>
        response.url().includes("/admin/rooms") &&
        response.request().method() === "POST",
    );

    await createButton(page).click();

    const roomCreateResponse = await roomCreatePromise;

    expect(
        roomCreateResponse.ok(),
        `Room creation failed: ${roomCreateResponse.status()} ${await roomCreateResponse.text()}`,
    ).toBeTruthy();

    const room = await db("rooms")
        .where({
        cinema_id: cinema.id,
        name: roomName,
        })
        .first();

    expect(room).toBeTruthy();

    await db("seats").insert({
        id: randomUUID(),
        room_id: room.id,
        row_label: "A",
        seat_number: 1,
        seat_type: seatType,
        pair_id: null,
        is_active: true,
    });

    const activeSeats = await db("seats")
        .where({
        room_id: room.id,
        is_active: true,
        seat_type: seatType,
        })
        .count("* as total")
        .first();

    expect(Number(activeSeats.total)).toBeGreaterThan(0);

    await page.goto("/admin/showtimes");
    await openCreateForm(page);

    await page.locator("#showtimes-movieId").selectOption(String(movie.id));
    await page.locator("#showtimes-cinemaId").selectOption(String(cinema.id));
    await page.locator("#showtimes-roomId").selectOption(String(room.id));
    await page.locator("#showtimes-startsAt").fill(startsAt);
    await page.locator("#showtimes-format").selectOption("2D");

    const showtimeCreatePromise = page.waitForResponse(
        (response) =>
        response.url().includes("/management/showtimes") &&
        response.request().method() === "POST",
    );

    await createButton(page).click();

    const showtimeCreateResponse = await showtimeCreatePromise;

    expect(
        showtimeCreateResponse.ok(),
        `Showtime creation failed: ${showtimeCreateResponse.status()} ${await showtimeCreateResponse.text()}`,
    ).toBeTruthy();

    const expectedStart = new Date(startsAt);

    const showtime = await db("showtimes")
        .where({
        movie_id: movie.id,
        room_id: room.id,
        })
        .whereBetween("starts_at", [
        new Date(expectedStart.getTime() - 60_000),
        new Date(expectedStart.getTime() + 60_000),
        ])
        .orderBy("starts_at", "desc")
        .first();

    expect(showtime).toBeTruthy();
    expect(showtime.status).toBe("draft");

    await page.reload();

    const targetRecord = await findShowtimeRecord(page, showtime.id);

    const patchPromise = page.waitForResponse(
        (response) =>
        response.url().includes(
            `/management/showtimes/${showtime.id}/status`,
        ) &&
        response.request().method() === "PATCH",
    );

    await targetRecord.getByRole("button", {
        name: "Mở bán",
    }).click();

    const patchResponse = await patchPromise;

    expect(
        patchResponse.ok(),
        `Showtime status PATCH failed: ${patchResponse.status()} ${await patchResponse.text()}`,
    ).toBeTruthy();

    const saved = await db("showtimes")
        .where({ id: showtime.id })
        .first();

    expect(saved.status).toBe("on_sale");

    await expect(targetRecord).toContainText("Đang mở bán");

    await page.reload();

    const refreshedRecord = await findShowtimeRecord(
        page,
        showtime.id,
    );

    await expect(refreshedRecord).toContainText("Đang mở bán");

    const savedAfterReload = await db("showtimes")
        .where({ id: showtime.id })
        .first();

    expect(savedAfterReload.status).toBe("on_sale");
  });

  test("Manager is forbidden from Admin movie, cinema and room management APIs", async ({
    request,
  }) => {
    const accessToken = await getAccessToken(request, "manager");

    for (const endpoint of [
      "/admin/movies",
      "/admin/cinemas",
      "/admin/rooms",
    ]) {
      const response = await request.get(
        `${API_BASE}${endpoint}`,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        },
      );

      expect(
        response.status(),
        `Manager must not access ${endpoint}`,
      ).toBe(403);
    }

    const showtimesResponse = await request.get(
      `${API_BASE}/management/showtimes`,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      },
    );

    expect(showtimesResponse.ok()).toBeTruthy();
  });

  test("Protected APIs reject requests without authentication or with invalid tokens", async ({
    request,
  }) => {
    const showtime = await db("showtimes").first("id");

    expect(showtime).toBeTruthy();

    const protectedEndpoints = [
      "/admin/movies",
      "/admin/cinemas",
      "/admin/rooms",
      "/management/showtimes",
      "/management/rooms",
      "/management/bookings",
      "/reports/summary?from=2026-12-01&to=2026-12-02",
      `/staff/showtimes/${showtime.id}/attendees`,
    ];

    for (const endpoint of protectedEndpoints) {
      const response = await request.get(`${API_BASE}${endpoint}`);

      expect(
        response.status(),
        `${endpoint} must reject requests without a token`,
      ).toBe(401);

      const body = await response.json();
      expect(body.error.code).toBe("UNAUTHENTICATED");
    }

    for (const endpoint of protectedEndpoints) {
      const response = await request.get(`${API_BASE}${endpoint}`, {
        headers: {
          Authorization: "Bearer invalid.integration.token",
        },
      });

      expect(
        response.status(),
        `${endpoint} must reject invalid tokens`,
      ).toBe(401);

      const body = await response.json();
      expect(body.error.code).toBe("UNAUTHENTICATED");
    }
  });

  test("Admin, Manager and Staff can access only endpoints allowed for their roles", async ({
    request,
  }) => {
    const adminAccessToken = await getAccessToken(request, "admin");
    const managerAccessToken = await getAccessToken(request, "manager");

    const staff = await db("users")
      .where({ email: "staff@example.test" })
      .first(["id", "role", "cinema_id"]);

    expect(staff).toBeTruthy();
    expect(staff.role).toBe("staff");

    staffAccessToken = await issueAccessToken(
    {
        id: staff.id,
        role: staff.role,
        cinemaId: staff.cinema_id,
    },
    { secret: JWT_SECRET },
    );

    expect(staffAccessToken).toBeTruthy();

    const showtime = await db("showtimes").first("id");

    expect(showtime).toBeTruthy();

    const adminEndpoints = [
        "/admin/movies",
        "/admin/cinemas",
        "/admin/rooms",
    ];

    const showtimeReadEndpoints = [
        "/management/showtimes",
    ];

    const managerEndpoints = [
        "/management/rooms",
        "/management/bookings",
        "/reports/summary?from=2026-12-01&to=2026-12-02",
    ];

    const staffEndpoints = [
        `/staff/showtimes/${showtime.id}/attendees`,
    ];

    async function expectAccess(token, endpoints, expectedStatus, role) {
        for (const endpoint of endpoints) {
        const response = await request.get(`${API_BASE}${endpoint}`, {
            headers: {
            Authorization: `Bearer ${token}`,
            },
        });

        expect(
            response.status(),
            `${role} access to ${endpoint}: expected ${expectedStatus}, got ${response.status()}`,
        ).toBe(expectedStatus);
        }
    }

    await expectAccess(adminAccessToken, adminEndpoints, 200, "Admin");
    await expectAccess(adminAccessToken, managerEndpoints, 200, "Admin");
    await expectAccess(adminAccessToken, showtimeReadEndpoints, 200, "Admin");
    await expectAccess(adminAccessToken, staffEndpoints, 200, "Admin");

    await expectAccess(managerAccessToken, adminEndpoints, 403, "Manager");
    await expectAccess(managerAccessToken, managerEndpoints, 200, "Manager");
    await expectAccess(managerAccessToken, showtimeReadEndpoints, 200, "Manager");
    await expectAccess(managerAccessToken, staffEndpoints, 200, "Manager");

    await expectAccess(staffAccessToken, adminEndpoints, 403, "Staff");
    await expectAccess(staffAccessToken, managerEndpoints, 403, "Staff");
    await expectAccess(staffAccessToken, showtimeReadEndpoints, 200, "Staff");
    await expectAccess(staffAccessToken, staffEndpoints, 200, "Staff");
  });
});
