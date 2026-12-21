import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";

const MAILPIT_BASE = process.env.W405_MAILPIT_BASE ?? "http://127.0.0.1:18026";
const MOVIE_ID = "5db5b71b-e7bd-4708-a970-000000000004";

async function readJson(response, label) {
  const body = await response.json().catch(() => null);
  expect(
    response.ok(),
    `${label}: HTTP ${response.status()} - ${JSON.stringify(body)}`,
  ).toBeTruthy();
  return body;
}

async function createBooking(request) {
  const showtimesResponse = await request.get("showtimes", {
    params: { movieId: MOVIE_ID, pageSize: "50" },
  });
  const showtimesBody = await readJson(showtimesResponse, "List showtimes");

  let selected = null;

  for (const showtime of showtimesBody.data ?? []) {
    const seatsResponse = await request.get(
      `showtimes/${showtime.id}/seats`,
    );
    const seatsBody = await readJson(seatsResponse, "Get seat map");
    const seat = (seatsBody.seats ?? []).find(
      (item) => item.status === "available" && item.type !== "couple",
    );

    if (seat) {
      selected = { showtimeId: showtime.id, seatId: seat.id };
      break;
    }
  }

  expect(selected, "There must be at least one available demo seat").not.toBeNull();

  const holdResponse = await request.post("bookings/holds", {
    headers: { "Idempotency-Key": randomUUID() },
    data: {
      showtimeId: selected.showtimeId,
      seatIds: [selected.seatId],
    },
  });
  const holdBody = await readJson(holdResponse, "Create booking hold");

  expect(holdBody.booking?.id).toBeTruthy();
  expect(holdBody.guestToken).toBeTruthy();

  const bookingId = holdBody.booking.id;
  const guestToken = holdBody.guestToken;
  const email = `w405-${randomUUID()}@example.test`;

  const checkoutResponse = await request.patch(`bookings/${bookingId}`, {
    headers: { Authorization: `Bearer ${guestToken}` },
    data: {
      combos: [],
      contact: {
        fullName: "W4-05 Integration Test",
        email,
        phone: "0900000000",
      },
    },
  });
  await readJson(checkoutResponse, "Save booking contact");

  const paymentKey = randomUUID();
  const paymentResponse = await request.post(
    `bookings/${bookingId}/payment-sessions`,
    {
      headers: {
        Authorization: `Bearer ${guestToken}`,
        "Idempotency-Key": paymentKey,
      },
    },
  );
  const payment = await readJson(paymentResponse, "Create payment session");

  return {
    bookingId,
    guestToken,
    paymentSessionId: payment.id,
    email,
  };
}

async function simulatePayment(request, booking, outcome, idempotencyKey = randomUUID()) {
  const response = await request.post(
    `bookings/${booking.bookingId}/payment-sessions/${booking.paymentSessionId}/simulate`,
    {
      headers: {
        Authorization: `Bearer ${booking.guestToken}`,
        "Idempotency-Key": idempotencyKey,
      },
      data: { outcome },
    },
  );

  await readJson(response, `Simulate payment ${outcome}`);
  return idempotencyKey;
}

async function getBooking(request, booking) {
  const response = await request.get(`bookings/${booking.bookingId}`, {
    headers: { Authorization: `Bearer ${booking.guestToken}` },
  });
  return readJson(response, "Get booking");
}

async function getPayment(request, booking) {
  const response = await request.get(
    `bookings/${booking.bookingId}/payment-sessions/${booking.paymentSessionId}`,
    {
      headers: { Authorization: `Bearer ${booking.guestToken}` },
    },
  );
  return readJson(response, "Get payment session");
}

async function findMailpitMessage(email) {
  const response = await fetch(`${MAILPIT_BASE}/api/v1/messages`);
  if (!response.ok) return null;

  const body = await response.json();
  const messages = body.messages ?? [];

  for (const message of messages) {
    if (!JSON.stringify(message).includes(email)) continue;

    const id = message.ID ?? message.Id ?? message.id;
    if (!id) continue;

    const detailResponse = await fetch(
      `${MAILPIT_BASE}/api/v1/message/${encodeURIComponent(id)}`,
    );
    if (detailResponse.ok) return detailResponse.json();
  }

  return null;
}


function sendSignedWebhook(payload) {
  const script = `
    const { createHmac } = require("node:crypto");
    const payload = JSON.parse(Buffer.from(process.argv[1], "base64").toString());
    const raw = JSON.stringify(payload);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac("sha256", process.env.PAYMENT_WEBHOOK_SECRET)
      .update(timestamp + "." + raw).digest("hex");
    fetch("http://core-api:3000/api/v1/internal/v1/payments/webhook", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-timestamp": timestamp,
        "x-signature": signature,
        "x-event-id": payload.eventId
      },
      body: raw
    }).then(async response => {
      process.stdout.write(String(response.status) + " " + await response.text());
    }).catch(error => {
      process.stderr.write(error.message);
      process.exitCode = 1;
    });
  `;

  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64");
  return execFileSync(
    "docker",
    [
      "compose",
      "-p",
      "csc13008-w405-integration",
      "exec",
      "-T",
      "payment-service",
      "node",
      "-e",
      script,
      encoded,
    ],
    { encoding: "utf8" },
  ).trim();
}
test.describe("W4-05 real Compose integration: Core API + Payment + Notification", () => {
  test.setTimeout(120_000);

  test("failed payment updates the real booking and does not issue tickets", async ({
    request,
  }) => {
    const booking = await createBooking(request);

    await simulatePayment(request, booking, "failed");

    await expect.poll(
      async () => (await getPayment(request, booking)).status,
      { timeout: 30_000, message: "Payment webhook should update Core API session" },
    ).toBe("failed");

    const currentBooking = await getBooking(request, booking);
    expect(currentBooking.status).toBe("held");

    const ticketsResponse = await request.get(
      `bookings/${booking.bookingId}/tickets`,
      {
        headers: { Authorization: `Bearer ${booking.guestToken}` },
      },
    );
    expect(ticketsResponse.status()).toBe(409);
  });

  test("successful payment is idempotent, confirms booking, creates ticket and delivers QR email", async ({
    request,
  }) => {
    const booking = await createBooking(request);
    const simulationKey = await simulatePayment(request, booking, "succeeded");

    await expect.poll(
      async () => (await getPayment(request, booking)).status,
      { timeout: 30_000, message: "Payment webhook should confirm payment" },
    ).toBe("succeeded");

    const replayResponse = await request.post(
      `bookings/${booking.bookingId}/payment-sessions/${booking.paymentSessionId}/simulate`,
      {
        headers: {
          Authorization: `Bearer ${booking.guestToken}`,
          "Idempotency-Key": simulationKey,
        },
        data: { outcome: "succeeded" },
      },
    );
    await readJson(replayResponse, "Replay successful payment");

    const currentBooking = await getBooking(request, booking);
    expect(currentBooking.status).toBe("confirmed");

    const ticketsResponse = await request.get(
      `bookings/${booking.bookingId}/tickets`,
      {
        headers: { Authorization: `Bearer ${booking.guestToken}` },
      },
    );
    const ticketsBody = await readJson(ticketsResponse, "Get issued tickets");

    expect(ticketsBody.data).toHaveLength(1);
    expect(ticketsBody.data[0].qrPayload).toBeTruthy();

    await expect.poll(
      () => findMailpitMessage(booking.email),
      {
        timeout: 45_000,
        message: "Notification worker should deliver booking email to Mailpit",
      },
    ).not.toBeNull();

    const email = await findMailpitMessage(booking.email);
    expect(email).not.toBeNull();
    expect(String(email.HTML ?? "")).toContain("cid:ticket-0");

    const inlineImages = email.Inline ?? [];
    expect(
      inlineImages.some(
        (item) =>
          item.ContentID === "ticket-0" &&
          item.ContentType === "image/png",
      ),
    ).toBeTruthy();
  });

  test("real signed payment webhook is idempotent and rejects event replay with changed payload", async ({
    request,
  }) => {
    const booking = await createBooking(request);
    await simulatePayment(request, booking, "succeeded");

    await expect.poll(
      async () => (await getPayment(request, booking)).status,
      { timeout: 30_000 },
    ).toBe("succeeded");

    const payment = await getPayment(request, booking);
    expect(payment.id).toBe(booking.paymentSessionId);
    expect(payment.bookingId).toBe(booking.bookingId);
    expect(payment.amount).toBeGreaterThan(0);
    expect(payment.currency).toBe("VND");

    const event = {
      eventId: randomUUID(),
      paymentSessionId: payment.id,
      bookingId: payment.bookingId,
      status: "succeeded",
      amount: payment.amount,
      currency: payment.currency,
      occurredAt: new Date().toISOString(),
    };
    console.log("WEBHOOK EVENT:", JSON.stringify(event, null, 2));
    expect(sendSignedWebhook(event)).toContain("204");
    expect(sendSignedWebhook(event)).toContain("204");

    const replay = { ...event, status: "failed" };
    expect(sendSignedWebhook(replay)).toContain("409");
    expect(sendSignedWebhook(replay)).toContain("EVENT_ID_CONFLICT");

    const currentBooking = await getBooking(request, booking);
    expect(currentBooking.status).toBe("confirmed");

    const tickets = await request.get(
      `bookings/${booking.bookingId}/tickets`,
      { headers: { Authorization: `Bearer ${booking.guestToken}` } },
    );
    const body = await readJson(tickets, "Verify tickets after webhook replay");
    expect(body.data).toHaveLength(1);
  });
});
