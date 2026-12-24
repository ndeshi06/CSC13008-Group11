import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";

const createdBookingIds = new Set();
const MAILPIT_BASE = process.env.W405_MAILPIT_BASE
  ?? `http://127.0.0.1:${process.env.W405_MAILPIT_PORT ?? 18026}`;
const MOVIE_ID = "5db5b71b-e7bd-4708-a970-000000000004";
const COMPOSE_PROJECT = process.env.W405_COMPOSE_PROJECT
  ?? process.env.COMPOSE_PROJECT_NAME ?? "csc13008-w405-integration";
const COMPOSE_ARGS = ["-f", "compose.yaml", "-f", "compose.integration.yaml", "-p", COMPOSE_PROJECT];
const PAYMENT_BASE = process.env.W405_PAYMENT_BASE
  ?? `http://127.0.0.1:${process.env.W405_PAYMENT_PORT ?? 13301}`;
const dropTriggerSql = `
  DROP TRIGGER IF EXISTS w405_reject_payment_webhook_event_trigger
  ON payment_webhook_events;

  DROP FUNCTION IF EXISTS w405_reject_payment_webhook_event();
`;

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
    const seatsResponse = await request.get(`showtimes/${showtime.id}/seats`);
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
  createdBookingIds.add(bookingId);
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

  const paymentResponse = await request.post(
    `bookings/${bookingId}/payment-sessions`,
    {
      headers: {
        Authorization: `Bearer ${guestToken}`,
        "Idempotency-Key": randomUUID(),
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

async function getTickets(request, booking) {
  const response = await request.get(
    `bookings/${booking.bookingId}/tickets`,
    {
      headers: {
        Authorization: `Bearer ${booking.guestToken}`,
      },
    },
  );
  return readJson(response, "Get booking tickets");
}

function composePsql(service, database, sql) {
  return execFileSync(
    "docker",
    [
      "compose",
      ...COMPOSE_ARGS,
      "exec",
      "-T",
      service,
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-U",
      "cinema",
      "-d",
      database,
      "-t",
      "-A",
      "-c",
      sql,
    ],
    { encoding: "utf8" },
  ).trim();
}

function cleanupTestBookings() {
  if (createdBookingIds.size === 0) return;

  const ids = [...createdBookingIds];

  if (ids.some((id) => !/^[0-9a-f-]{36}$/i.test(id))) {
    throw new Error("Invalid booking ID in W4-05 cleanup list");
  }

  const idList = ids.map((id) => `'${id}'`).join(", ");

  // Remove payment sessions first. Their dependent outbox and
  // idempotency records are removed by ON DELETE CASCADE.
  composePsql(
    "payment-db",
    "cinema_payment",
    `DELETE FROM payment_sessions WHERE booking_id IN (${idList});`,
  );

  // Release seats and mark only test-created bookings as cancelled.
  composePsql(
    "core-db",
    "cinema_core",
    `
      UPDATE showtime_seats
      SET booking_id = NULL
      WHERE booking_id IN (${idList});

      UPDATE bookings
      SET status = 'cancelled'
      WHERE id IN (${idList})
        AND status <> 'cancelled';
    `,
  );

  createdBookingIds.clear();
}

function getPaymentInvoice(booking) {
  const result = composePsql(
    "payment-db",
    "cinema_payment",
    `SELECT json_build_object(
      'invoice', sepay_order_invoice_number,
      'amount', amount
    )::text
    FROM payment_sessions
    WHERE id = '${booking.paymentSessionId}'::uuid;`,
  );

  expect(result, "Payment session must exist in Payment DB").not.toBe("");
  return JSON.parse(result);
}

function sendSePayIpn(booking, transactionId = randomUUID()) {
  const payment = getPaymentInvoice(booking);

  expect(payment.invoice).toBeTruthy();
  expect(Number(payment.amount)).toBeGreaterThan(0);

  const payload = {
    notification_type: "ORDER_PAID",
    order: {
      order_invoice_number: payment.invoice,
      order_status: "CAPTURED",
      order_amount: Number(payment.amount),
      order_currency: "VND",
    },
    transaction: {
      transaction_id: transactionId,
      transaction_status: "APPROVED",
      transaction_type: "PAYMENT",
      transaction_amount: Number(payment.amount),
      transaction_currency: "VND",
    },
  };

  const script = `
    const payload = JSON.parse(
      Buffer.from(process.argv[1], "base64").toString()
    );

    fetch("http://127.0.0.1:3001/webhooks/sepay", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-secret-key": process.env.SEPAY_IPN_SECRET
      },
      body: JSON.stringify(payload)
    }).then(async response => {
      process.stdout.write(
        String(response.status) + " " + await response.text()
      );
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
      ...COMPOSE_ARGS,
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

function sendWebhook(payload, {
  timestamp = String(Math.floor(Date.now() / 1000)),
  signature = "auto",
} = {}) {
  const script = `
    const { createHmac } = require("node:crypto");
    const payload = JSON.parse(Buffer.from(process.argv[1], "base64").toString());
    const timestamp = process.argv[2];
    const signatureArg = process.argv[3];
    const raw = JSON.stringify(payload);

    const signature = signatureArg === "auto"
      ? createHmac("sha256", process.env.PAYMENT_WEBHOOK_SECRET)
          .update(timestamp + "." + raw).digest("hex")
      : signatureArg;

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
      ...COMPOSE_ARGS,
      "exec",
      "-T",
      "payment-service",
      "node",
      "-e",
      script,
      encoded,
      timestamp,
      signature,
    ],
    { encoding: "utf8" },
  ).trim();
}

function sendSignedWebhook(payload) {
  return sendWebhook(payload);
}

function createPaymentEvent(payment) {
  return {
    eventId: randomUUID(),
    paymentSessionId: payment.id,
    bookingId: payment.bookingId,
    status: payment.status,
    amount: payment.amount,
    currency: payment.currency,
    occurredAt: new Date().toISOString(),
  };
}

function setComposeServiceState(action, service) {
  execFileSync(
    "docker",
    ["compose", ...COMPOSE_ARGS, action, service],
    { encoding: "utf8", stdio: "pipe" },
  );
}

async function findMailpitMessage(email) {
  const response = await fetch(`${MAILPIT_BASE}/api/v1/messages`);
  if (!response.ok) return null;

  const body = await response.json();

  for (const message of body.messages ?? []) {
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

async function countMailpitMessages(email) {
  const response = await fetch(`${MAILPIT_BASE}/api/v1/messages`);
  if (!response.ok) return 0;

  const body = await response.json();
  return (body.messages ?? []).filter(
    (message) => JSON.stringify(message).includes(email),
  ).length;
}

test.describe("W4-05 real Compose integration: Core API + Payment + Notification", () => {
  test.setTimeout(120_000);

  test.beforeAll(() => {
    composePsql("core-db", "cinema_core", dropTriggerSql);
  });

  test.afterAll(() => {
    composePsql("core-db", "cinema_core", dropTriggerSql);
  });

  test.afterEach(async () => {
    cleanupTestBookings();
  });

  test("expired payment updates the real payment session and does not issue tickets", async ({
    request,
  }) => {
    const booking = await createBooking(request);

    composePsql(
      "payment-db",
      "cinema_payment",
      `UPDATE payment_sessions
       SET expires_at = NOW() - INTERVAL '1 minute'
       WHERE id = '${booking.paymentSessionId}'::uuid
         AND status = 'pending';`,
    );

    await expect.poll(
      async () => (await getPayment(request, booking)).status,
      {
        timeout: 45_000,
        intervals: [1_000, 2_000, 3_000],
        message: "Payment expiry worker should expire the session",
      },
    ).toBe("expired");

    const ticketsResponse = await request.get(
      `bookings/${booking.bookingId}/tickets`,
      {
        headers: { Authorization: `Bearer ${booking.guestToken}` },
      },
    );

    expect(ticketsResponse.status()).toBe(409);
  });

  test("successful SePay IPN confirms booking, creates ticket and delivers QR email", async ({
    request,
  }) => {
    const booking = await createBooking(request);
    const transactionId = `W405-${randomUUID()}`;

    expect(sendSePayIpn(booking, transactionId)).toContain("200");

    // Replaying the same SePay transaction must be idempotent.
    expect(sendSePayIpn(booking, transactionId)).toContain("200");

    await expect.poll(
      async () => (await getPayment(request, booking)).status,
      {
        timeout: 45_000,
        message: "Payment webhook should confirm payment",
      },
    ).toBe("succeeded");

    const currentBooking = await getBooking(request, booking);
    expect(currentBooking.status).toBe("confirmed");

    const ticketsBody = await getTickets(request, booking);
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
    expect(sendSePayIpn(booking)).toContain("200");

    await expect.poll(
      async () => (await getPayment(request, booking)).status,
      { timeout: 45_000 },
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

    expect(sendSignedWebhook(event)).toContain("204");
    expect(sendSignedWebhook(event)).toContain("204");

    const replay = { ...event, status: "failed" };
    expect(sendSignedWebhook(replay)).toContain("409");
    expect(sendSignedWebhook(replay)).toContain("EVENT_ID_CONFLICT");

    expect((await getBooking(request, booking)).status).toBe("confirmed");

    const tickets = await getTickets(request, booking);
    expect(tickets.data).toHaveLength(1);
  });

  test("Payment Service recovers after outage without duplicate payment or tickets", async ({
    request,
  }) => {
    const booking = await createBooking(request);
    let serviceStopped = false;

    try {
      setComposeServiceState("stop", "payment-service");
      serviceStopped = true;

      let unavailable = false;

      try {
        await fetch(`${PAYMENT_BASE}/health`, { signal: AbortSignal.timeout(5_000) });
      } catch {
        unavailable = true;
      }

      expect(
        unavailable,
        "Payment Service should be unavailable while stopped",
      ).toBeTruthy();

      setComposeServiceState("start", "payment-service");
      serviceStopped = false;

      await expect.poll(
        async () => {
          try {
            const response = await fetch(`${PAYMENT_BASE}/health`);
            return response.ok;
          } catch {
            return false;
          }
        },
        {
          timeout: 60_000,
          intervals: [1_000, 2_000, 3_000],
          message: "Payment Service should become healthy after restart",
        },
      ).toBeTruthy();

      expect(sendSePayIpn(booking)).toContain("200");

      await expect.poll(
        async () => (await getPayment(request, booking)).status,
        { timeout: 45_000 },
      ).toBe("succeeded");

      expect((await getBooking(request, booking)).status).toBe("confirmed");

      const tickets = await getTickets(request, booking);
      expect(tickets.data).toHaveLength(1);

      await expect.poll(
        () => countMailpitMessages(booking.email),
        { timeout: 60_000 },
      ).toBe(1);
    } finally {
      if (serviceStopped) {
        setComposeServiceState("start", "payment-service");
      }
    }
  });

  test("Notification Service recovers and delivers one email without duplicate tickets", async ({
    request,
  }) => {
    const booking = await createBooking(request);
    let serviceStopped = false;

    try {
      setComposeServiceState("stop", "notification-service");
      serviceStopped = true;

      expect(sendSePayIpn(booking)).toContain("200");

      await expect.poll(
        async () => (await getPayment(request, booking)).status,
        { timeout: 45_000 },
      ).toBe("succeeded");

      expect((await getBooking(request, booking)).status).toBe("confirmed");

      const tickets = await getTickets(request, booking);
      expect(tickets.data).toHaveLength(1);
      expect(await countMailpitMessages(booking.email)).toBe(0);

      setComposeServiceState("start", "notification-service");
      serviceStopped = false;

      await expect.poll(
        () => countMailpitMessages(booking.email),
        {
          timeout: 90_000,
          message: "Notification outbox should retry after service recovery",
        },
      ).toBe(1);

      const finalTickets = await getTickets(request, booking);
      expect(finalTickets.data).toHaveLength(1);
      expect(await countMailpitMessages(booking.email)).toBe(1);
    } finally {
      if (serviceStopped) {
        setComposeServiceState("start", "notification-service");
      }
    }
  });

  test("webhook rejects invalid signature without changing payment or booking", async ({
    request,
  }) => {
    const booking = await createBooking(request);
    const payment = await getPayment(request, booking);

    const event = createPaymentEvent({
      ...payment,
      status: "succeeded",
    });

    const result = sendWebhook(event, {
      signature: "0".repeat(64),
    });

    expect(result).toContain("401");
    expect(result).toContain("INVALID_WEBHOOK_SIGNATURE");

    expect((await getPayment(request, booking)).status).toBe("pending");
    expect((await getBooking(request, booking)).status).toBe("pending_payment");

    const ticketsResponse = await request.get(
      `bookings/${booking.bookingId}/tickets`,
      {
        headers: {
          Authorization: `Bearer ${booking.guestToken}`,
        },
      },
    );

    expect(ticketsResponse.status()).toBe(409);
    const ticketsBody = await ticketsResponse.json();
    expect(ticketsBody.error.code).toBe("BOOKING_NOT_CONFIRMED");
  });

  test("webhook rejects expired timestamp without changing payment state", async ({
    request,
  }) => {
    const booking = await createBooking(request);
    const payment = await getPayment(request, booking);

    const event = createPaymentEvent({
      ...payment,
      status: "succeeded",
    });

    const expiredTimestamp = String(
      Math.floor(Date.now() / 1000) - 301,
    );

    const result = sendWebhook(event, {
      timestamp: expiredTimestamp,
    });

    expect(result).toContain("401");
    expect(result).toContain("INVALID_WEBHOOK_SIGNATURE");

    expect((await getPayment(request, booking)).status).toBe("pending");
    expect((await getBooking(request, booking)).status).toBe("pending_payment");

    const ticketsResponse = await request.get(
      `bookings/${booking.bookingId}/tickets`,
      {
        headers: {
          Authorization: `Bearer ${booking.guestToken}`,
        },
      },
    );

    expect(ticketsResponse.status()).toBe(409);

    const ticketsBody = await ticketsResponse.json();
    expect(ticketsBody.error.code).toBe("BOOKING_NOT_CONFIRMED");
  });

  test("webhook rejects a new conflicting event after payment succeeds", async ({
    request,
  }) => {
    const booking = await createBooking(request);
    expect(sendSePayIpn(booking)).toContain("200");

    await expect.poll(
      async () => (await getPayment(request, booking)).status,
      { timeout: 45_000 },
    ).toBe("succeeded");

    const payment = await getPayment(request, booking);

    const conflictingEvent = {
      ...createPaymentEvent(payment),
      eventId: randomUUID(),
      status: "failed",
    };

    const result = sendSignedWebhook(conflictingEvent);

    expect(result).toContain("409");
    expect(result).toContain("PAYMENT_STATE_CONFLICT");

    expect((await getPayment(request, booking)).status).toBe("succeeded");
    expect((await getBooking(request, booking)).status).toBe("confirmed");

    const tickets = await getTickets(request, booking);
    expect(tickets.data).toHaveLength(1);
  });

  test("payment webhook retries after initial Core API processing failure without duplicate tickets", async ({
    request,
  }) => {
    const booking = await createBooking(request);
    const sessionId = booking.paymentSessionId;

    const createTriggerSql = `
      CREATE OR REPLACE FUNCTION w405_reject_payment_webhook_event()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $$
      BEGIN
        IF NEW.payment_session_id = '${sessionId}'::uuid THEN
          RAISE EXCEPTION 'W405 forced initial webhook processing failure';
        END IF;
        RETURN NEW;
      END;
      $$;

      DROP TRIGGER IF EXISTS w405_reject_payment_webhook_event_trigger
      ON payment_webhook_events;

      CREATE TRIGGER w405_reject_payment_webhook_event_trigger
      BEFORE INSERT ON payment_webhook_events
      FOR EACH ROW
      EXECUTE FUNCTION w405_reject_payment_webhook_event();
    `;

    const releaseOutboxSql = `
      UPDATE payment_webhook_outbox
      SET available_at = NOW()
      WHERE payment_session_id = '${sessionId}'::uuid
        AND status = 'failed';
    `;

    let triggerCreated = false;

    try {
      composePsql("core-db", "cinema_core", createTriggerSql);
      triggerCreated = true;

      expect(sendSePayIpn(booking)).toContain("200");

      await expect.poll(
        () => composePsql(
          "payment-db",
          "cinema_payment",
          `SELECT status FROM payment_webhook_outbox
          WHERE payment_session_id = '${sessionId}'::uuid
          ORDER BY created_at DESC LIMIT 1;`,
        ),
        {
          timeout: 30_000,
          message: "Initial webhook delivery should fail",
        },
      ).toBe("failed");

      const failedAttemptCount = Number(
        composePsql(
          "payment-db",
          "cinema_payment",
          `SELECT attempt_count FROM payment_webhook_outbox
          WHERE payment_session_id = '${sessionId}'::uuid
          ORDER BY created_at DESC LIMIT 1;`,
        ),
      );

      expect(failedAttemptCount).toBeGreaterThanOrEqual(1);

      composePsql("core-db", "cinema_core", dropTriggerSql);
      triggerCreated = false;

      composePsql("payment-db", "cinema_payment", releaseOutboxSql);

      await expect.poll(
        () => composePsql(
          "payment-db",
          "cinema_payment",
          `SELECT status FROM payment_webhook_outbox
          WHERE payment_session_id = '${sessionId}'::uuid
          ORDER BY created_at DESC LIMIT 1;`,
        ),
        {
          timeout: 45_000,
          message: "Payment webhook outbox should recover and become sent",
        },
      ).toBe("sent");

      await expect.poll(
        async () => (await getPayment(request, booking)).status,
        { timeout: 15_000 },
      ).toBe("succeeded");

      expect((await getBooking(request, booking)).status).toBe("confirmed");

      const tickets = await getTickets(request, booking);
      expect(tickets.data).toHaveLength(1);

      await expect.poll(
        () => countMailpitMessages(booking.email),
        { timeout: 60_000 },
      ).toBe(1);

      const eventCount = Number(
        composePsql(
          "core-db",
          "cinema_core",
          `SELECT COUNT(*) FROM payment_webhook_events
          WHERE payment_session_id = '${sessionId}'::uuid;`,
        ),
      );

      expect(eventCount).toBe(1);
    } finally {
      if (triggerCreated) {
        composePsql("core-db", "cinema_core", dropTriggerSql);
      }
    }
  });
});
