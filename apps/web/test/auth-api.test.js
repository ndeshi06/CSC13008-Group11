import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import {
  apiGet,
  getAccessToken,
  login,
  setAccessToken,
} from "../src/lib/api.js";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  setAccessToken(null);
});

test("login keeps the access token in module memory and sends the refresh cookie request", async () => {
  let requestOptions;
  globalThis.fetch = async (_url, options) => {
    requestOptions = options;
    return Response.json({
      accessToken: "memory-only-token",
      expiresIn: 900,
      user: { id: "user-1", role: "customer" },
    });
  };

  const session = await login({ email: "demo@example.com", password: "secret-password" });
  assert.equal(session.accessToken, "memory-only-token");
  assert.equal(getAccessToken(), "memory-only-token");
  assert.equal(requestOptions.credentials, "include");
  assert.deepEqual(JSON.parse(requestOptions.body), {
    email: "demo@example.com",
    password: "secret-password",
  });
});

test("concurrent expired requests share one refresh and replay once", async () => {
  setAccessToken("expired-token");
  const calls = [];
  let protectedCalls = 0;
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith("/auth/refresh")) {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return Response.json({
        accessToken: "rotated-token",
        expiresIn: 900,
        user: { id: "user-1", role: "customer" },
      });
    }
    protectedCalls += 1;
    if (options.headers.Authorization === "Bearer expired-token") {
      return Response.json({ error: { code: "TOKEN_EXPIRED", message: "Expired" } }, { status: 401 });
    }
    return Response.json({ data: true });
  };

  const [one, two] = await Promise.all([
    apiGet("/me", { authenticated: true }),
    apiGet("/me/bookings", { authenticated: true }),
  ]);

  assert.deepEqual(one, { data: true });
  assert.deepEqual(two, { data: true });
  assert.equal(calls.filter(({ url }) => url.endsWith("/auth/refresh")).length, 1);
  assert.equal(protectedCalls, 4);
  assert.equal(getAccessToken(), "rotated-token");
  assert.equal(calls.filter(({ url }) => url.endsWith("/auth/refresh"))[0].options.credentials, "include");
});

test("ordinary public requests do not send browser credentials", async () => {
  let requestOptions;
  globalThis.fetch = async (_url, options) => {
    requestOptions = options;
    return Response.json({ data: [] });
  };
  await apiGet("/movies");
  assert.equal(requestOptions.credentials, undefined);
});
