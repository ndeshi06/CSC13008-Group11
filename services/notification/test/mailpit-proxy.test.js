import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import express from "express";
import { createMailpitUi, createMailpitUiFromEnv } from "../src/mailpit-proxy.js";

const USERNAME = "cinema";
const PASSWORD = "mailpit-test-password";
const BASIC = `Basic ${Buffer.from(`${USERNAME}:${PASSWORD}`).toString("base64")}`;

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolve(server.address());
    });
  });
}

function close(server) {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
    server.closeAllConnections?.();
  });
}

async function startUpstream(handler) {
  const requests = [];
  const server = http.createServer((req, res) => {
    requests.push({ method: req.method, url: req.url, headers: req.headers });
    handler(req, res, requests);
  });
  const address = await listen(server);
  return {
    url: `http://127.0.0.1:${address.port}`,
    requests,
    close: () => close(server),
  };
}

async function startProxy(upstreamUrl, options = {}) {
  const ui = createMailpitUi({
    upstreamUrl,
    username: USERNAME,
    password: PASSWORD,
    ...options,
  });
  const app = express();
  app.use(ui.middleware);
  app.get("/health", (_req, res) => res.json({ status: "ok" }));
  app.post("/internal/v1/notifications", express.json(), (req, res) => {
    res.json({ local: true, received: req.body });
  });
  const server = http.createServer(app);
  server.on("upgrade", ui.handleUpgrade);
  const address = await listen(server);
  return {
    url: `http://127.0.0.1:${address.port}`,
    port: address.port,
    close: async () => {
      ui.closeConnections();
      await close(server);
    },
    closeConnections: ui.closeConnections,
  };
}

test("embedded Mailpit proxy is disabled unless EMBEDDED_MAILPIT=true", () => {
  assert.equal(createMailpitUiFromEnv({}), null);
  assert.equal(createMailpitUiFromEnv({ EMBEDDED_MAILPIT: "false" }), null);
  assert.equal(createMailpitUiFromEnv({
    EMBEDDED_MAILPIT: "true",
    MAILPIT_UI_USER: "cinema",
    MAILPIT_UI_PASSWORD: PASSWORD,
  }).configurationError, null);
});

test("embedded Mailpit requires a username and a 12+ character password", () => {
  const missingPassword = createMailpitUiFromEnv({
    EMBEDDED_MAILPIT: "true",
    MAILPIT_UI_USER: "cinema",
  });
  assert.match(missingPassword.configurationError, /MAILPIT_UI_PASSWORD/);

  const shortPassword = createMailpitUiFromEnv({
    EMBEDDED_MAILPIT: "true",
    MAILPIT_UI_USER: "cinema",
    MAILPIT_UI_PASSWORD: "short",
  });
  assert.match(shortPassword.configurationError, /12 characters/);
});

test("unauthenticated UI requests get a Basic auth challenge", async () => {
  const upstream = await startUpstream((_req, res) => res.end("upstream"));
  const proxy = await startProxy(upstream.url);

  try {
    const response = await fetch(`${proxy.url}/`);
    assert.equal(response.status, 401);
    assert.match(response.headers.get("www-authenticate"), /^Basic realm="Mailpit"/);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(upstream.requests.length, 0);
  } finally {
    await proxy.close();
    await upstream.close();
  }
});

test("invalid Basic auth credentials are rejected", async () => {
  const upstream = await startUpstream((_req, res) => res.end("upstream"));
  const proxy = await startProxy(upstream.url);
  const wrong = `Basic ${Buffer.from("cinema:wrong-password").toString("base64")}`;

  try {
    const response = await fetch(`${proxy.url}/api/v1/messages`, {
      headers: { Authorization: wrong },
    });
    assert.equal(response.status, 401);
    assert.equal(upstream.requests.length, 0);
  } finally {
    await proxy.close();
    await upstream.close();
  }
});

test("valid Basic auth proxies path, query, and strips proxy credentials", async () => {
  const upstream = await startUpstream((req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.setHeader("X-Upstream", "mailpit");
    res.end(JSON.stringify({ method: req.method, path: req.url }));
  });
  const proxy = await startProxy(upstream.url);

  try {
    const response = await fetch(`${proxy.url}/api/v1/messages?limit=2`, {
      headers: {
        Authorization: BASIC,
        Cookie: "unrelated=1; cinema_mailpit_ui=forged",
      },
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-upstream"), "mailpit");
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.match(response.headers.get("set-cookie"), /cinema_mailpit_ui=/);
    assert.match(response.headers.get("set-cookie"), /HttpOnly/);
    assert.match(response.headers.get("set-cookie"), /Secure/);
    assert.match(response.headers.get("set-cookie"), /SameSite=Strict/);
    assert.deepEqual(await response.json(), {
      method: "GET",
      path: "/api/v1/messages?limit=2",
    });

    const [request] = upstream.requests;
    assert.equal(request.headers.authorization, undefined);
    assert.equal(request.headers.cookie, undefined);
    assert.equal(request.headers.host, new URL(upstream.url).host);
    assert.equal(request.headers["x-forwarded-for"], undefined);
  } finally {
    await proxy.close();
    await upstream.close();
  }
});

test("session cookie issued after Basic auth works without repeating credentials", async () => {
  const upstream = await startUpstream((_req, res) => res.end("mailpit-ui"));
  const proxy = await startProxy(upstream.url);

  try {
    const login = await fetch(`${proxy.url}/`, { headers: { Authorization: BASIC } });
    const cookie = login.headers.get("set-cookie").split(";")[0];
    await login.text();

    const response = await fetch(`${proxy.url}/ui/app.js`, {
      headers: { Cookie: cookie },
    });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "mailpit-ui");
  } finally {
    await proxy.close();
    await upstream.close();
  }
});

test("forged session cookie is rejected", async () => {
  const upstream = await startUpstream((_req, res) => res.end("upstream"));
  const proxy = await startProxy(upstream.url);

  try {
    const response = await fetch(`${proxy.url}/api/v1/messages`, {
      headers: { Cookie: "cinema_mailpit_ui=forged-token" },
    });
    assert.equal(response.status, 401);
    assert.equal(upstream.requests.length, 0);
  } finally {
    await proxy.close();
    await upstream.close();
  }
});

test("health and internal service endpoints bypass the Mailpit proxy", async () => {
  const upstream = await startUpstream((_req, res) => res.end("upstream"));
  const proxy = await startProxy(upstream.url);

  try {
    const health = await fetch(`${proxy.url}/health`);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { status: "ok" });

    const internal = await fetch(`${proxy.url}/internal/v1/notifications`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ eventId: "test" }),
    });
    assert.equal(internal.status, 200);
    assert.deepEqual(await internal.json(), {
      local: true,
      received: { eventId: "test" },
    });
    assert.equal(upstream.requests.length, 0);
  } finally {
    await proxy.close();
    await upstream.close();
  }
});

test("proxy forwards POST bodies and upstream error status codes", async () => {
  const upstream = await startUpstream((req, res, requests) => {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      const parsed = JSON.parse(body || "{}");
      res.statusCode = parsed.fail ? 404 : 200;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ body, contentType: req.headers["content-type"], seen: requests.length }));
    });
  });
  const proxy = await startProxy(upstream.url);

  try {
    const ok = await fetch(`${proxy.url}/api/v1/search`, {
      method: "POST",
      headers: { Authorization: BASIC, "Content-Type": "application/json" },
      body: JSON.stringify({ query: "from:test" }),
    });
    assert.equal(ok.status, 200);
    const payload = await ok.json();
    assert.equal(payload.contentType, "application/json");
    assert.match(payload.body, /from:test/);

    const missing = await fetch(`${proxy.url}/api/v1/missing`, {
      method: "POST",
      headers: { Authorization: BASIC, "Content-Type": "application/json" },
      body: JSON.stringify({ fail: true }),
    });
    assert.equal(missing.status, 404);
  } finally {
    await proxy.close();
    await upstream.close();
  }
});

test("misconfigured proxy denies access and unreachable upstream returns 502", async () => {
  const misconfigured = await startProxy("http://127.0.0.1:9", { username: "", password: "" });
  const upstream = await startUpstream((_req, res) => res.end("upstream"));
  const unreachable = await startProxy("http://127.0.0.1:9");

  try {
    const denied = await fetch(`${misconfigured.url}/`);
    assert.equal(denied.status, 503);
    assert.equal((await denied.json()).error.code, "MAILPIT_UI_NOT_CONFIGURED");

    const failed = await fetch(`${unreachable.url}/`, {
      headers: { Authorization: BASIC },
    });
    assert.equal(failed.status, 502);
    assert.equal((await failed.json()).error.code, "MAILPIT_UI_UNAVAILABLE");
  } finally {
    await misconfigured.close();
    await upstream.close();
    await unreachable.close();
  }
});

test("rejects unauthenticated WebSocket upgrades", async () => {
  const upstream = await startUpstream((_req, res) => res.end("upstream"));
  const proxy = await startProxy(upstream.url);

  try {
    const response = await new Promise((resolve, reject) => {
      const socket = net.connect(proxy.port, "127.0.0.1", () => {
        socket.write(
          "GET /api/events HTTP/1.1\r\n"
          + `Host: 127.0.0.1:${proxy.port}\r\n`
          + "Upgrade: websocket\r\n"
          + "Connection: Upgrade\r\n"
          + "Sec-WebSocket-Version: 13\r\n"
          + "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n"
          + "\r\n",
        );
      });
      let data = "";
      socket.setEncoding("utf8");
      socket.on("data", (chunk) => { data += chunk; });
      socket.on("end", () => resolve(data));
      socket.on("error", reject);
    });

    assert.match(response, /^HTTP\/1\.1 401 Unauthorized/);
    assert.match(response, /WWW-Authenticate: Basic/);
    assert.equal(upstream.requests.length, 0);
  } finally {
    await proxy.close();
    await upstream.close();
  }
});

test("authenticated WebSocket upgrades are proxied with sanitized headers", async () => {
  const upgradeRequests = [];
  const upstreamSockets = new Set();
  const upstream = http.createServer();
  upstream.on("upgrade", (req, socket) => {
    upstreamSockets.add(socket);
    socket.once("close", () => upstreamSockets.delete(socket));
    upgradeRequests.push({ url: req.url, headers: req.headers });
    socket.write(
      "HTTP/1.1 101 Switching Protocols\r\n"
      + "Upgrade: websocket\r\n"
      + "Connection: Upgrade\r\n"
      + "\r\n",
    );
    socket.on("data", (chunk) => socket.write(chunk));
  });
  const address = await listen(upstream);
  const upstreamUrl = `http://127.0.0.1:${address.port}`;
  const proxy = await startProxy(upstreamUrl);

  try {
    const response = await new Promise((resolve, reject) => {
      const socket = net.connect(proxy.port, "127.0.0.1", () => {
        socket.write(
          "GET /api/events HTTP/1.1\r\n"
          + `Host: 127.0.0.1:${proxy.port}\r\n`
          + "Upgrade: websocket\r\n"
          + "Connection: Upgrade\r\n"
          + "Sec-WebSocket-Version: 13\r\n"
          + "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n"
          + `Authorization: ${BASIC}\r\n`
          + "Cookie: cinema_mailpit_ui=forged\r\n"
          + "\r\n",
        );
      });
      let switched = false;
      let data = "";
      socket.setEncoding("utf8");
      socket.on("data", (chunk) => {
        data += chunk;
        if (!switched && data.includes("\r\n\r\n")) {
          switched = true;
          socket.write("ping");
          return;
        }
        if (switched && chunk.includes("ping")) {
          socket.destroy();
          resolve(data);
        }
      });
      socket.on("error", reject);
    });

    assert.match(response, /^HTTP\/1\.1 101 Switching Protocols/);
    assert.match(response, /ping$/);
    assert.equal(upgradeRequests.length, 1);
    assert.equal(upgradeRequests[0].url, "/api/events");
    assert.equal(upgradeRequests[0].headers.authorization, undefined);
    assert.equal(upgradeRequests[0].headers.cookie, undefined);
    assert.equal(upgradeRequests[0].headers.host, new URL(upstreamUrl).host);
  } finally {
    await proxy.close();
    for (const socket of upstreamSockets) socket.destroy();
    await new Promise((resolve) => {
      upstream.close(resolve);
      upstream.closeAllConnections?.();
    });
  }
});
