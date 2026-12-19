import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import {
  apiGet,
  createSeatHold,
  getAccessToken,
  login,
  logout,
  refreshAuthSession,
  setAccessToken,
} from "../src/lib/api.js";

const originalFetch = globalThis.fetch;
const originalWindow = globalThis.window;

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalWindow === undefined) delete globalThis.window;
  else globalThis.window = originalWindow;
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

test("a replay uses the refreshed token even while AuthProvider clears the previous principal", async () => {
  const browserEvents = new EventTarget();
  browserEvents.addEventListener("cinema:auth-session", (event) => {
    if (!event.detail) return;
    setAccessToken(null);
    queueMicrotask(() => setAccessToken(event.detail.accessToken));
  });
  globalThis.window = browserEvents;
  setAccessToken("expired-token");
  const protectedHeaders = [];
  globalThis.fetch = async (url, options) => {
    if (url.endsWith("/auth/refresh")) {
      return Response.json({ accessToken: "refreshed-token", user: { id: "user-1", role: "customer" } });
    }
    protectedHeaders.push(options.headers.Authorization);
    if (options.headers.Authorization === "Bearer expired-token") {
      return Response.json({ error: { code: "TOKEN_EXPIRED", message: "Expired" } }, { status: 401 });
    }
    return Response.json({ data: true });
  };

  assert.deepEqual(await apiGet("/me", { authenticated: true }), { data: true });
  assert.deepEqual(protectedHeaders, ["Bearer expired-token", "Bearer refreshed-token"]);
  assert.equal(getAccessToken(), "refreshed-token");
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

test("a refresh started by account A cannot restore A after logout", async () => {
  const refreshStarted = deferred();
  const refreshResponse = deferred();
  const sessions = [];
  let refreshCookie = "refresh-A";
  let logoutCookie;
  let logoutStarted = false;
  const browserEvents = new EventTarget();
  browserEvents.addEventListener("cinema:auth-session", (event) => sessions.push(event.detail));
  globalThis.window = browserEvents;
  setAccessToken("account-A-token");

  let protectedRequests = 0;
  globalThis.fetch = async (url) => {
    if (url.endsWith("/auth/refresh")) {
      refreshStarted.resolve();
      const response = await refreshResponse.promise;
      refreshCookie = "refresh-A-rotated";
      return response;
    }
    if (url.endsWith("/auth/logout")) {
      logoutStarted = true;
      logoutCookie = refreshCookie;
      refreshCookie = null;
      return new Response(null, { status: 204 });
    }
    protectedRequests += 1;
    return Response.json({ error: { code: "TOKEN_EXPIRED", message: "Expired" } }, { status: 401 });
  };

  const pendingRequest = apiGet("/me", { authenticated: true });
  await refreshStarted.promise;
  const pendingLogout = logout();
  assert.equal(getAccessToken(), null);
  await Promise.resolve();
  assert.equal(logoutStarted, false);
  refreshResponse.resolve(Response.json({
    accessToken: "late-account-A-token",
    user: { id: "account-A", role: "customer" },
  }));

  await pendingLogout;
  await assert.rejects(pendingRequest);
  assert.equal(protectedRequests, 1);
  assert.equal(getAccessToken(), null);
  assert.equal(logoutCookie, "refresh-A-rotated");
  assert.equal(refreshCookie, null);
  assert.deepEqual(sessions, [null]);
});

test("a refresh started by account A cannot replace a later login as account B", async () => {
  const refreshStarted = deferred();
  const refreshResponse = deferred();
  const sessions = [];
  let refreshCookie = "refresh-A";
  let loginCookie;
  let loginStarted = false;
  const browserEvents = new EventTarget();
  browserEvents.addEventListener("cinema:auth-session", (event) => sessions.push(event.detail));
  globalThis.window = browserEvents;
  setAccessToken("account-A-token");

  let protectedRequests = 0;
  globalThis.fetch = async (url) => {
    if (url.endsWith("/auth/refresh")) {
      refreshStarted.resolve();
      const response = await refreshResponse.promise;
      refreshCookie = "refresh-A-rotated";
      return response;
    }
    if (url.endsWith("/auth/login")) {
      loginStarted = true;
      loginCookie = refreshCookie;
      refreshCookie = "refresh-B";
      return Response.json({ accessToken: "account-B-token", user: { id: "account-B", role: "customer" } });
    }
    protectedRequests += 1;
    return Response.json({ error: { code: "TOKEN_EXPIRED", message: "Expired" } }, { status: 401 });
  };

  const pendingRequest = apiGet("/me", { authenticated: true });
  await refreshStarted.promise;
  const pendingLogin = login({ email: "b@example.com", password: "secret-password" });
  await Promise.resolve();
  assert.equal(loginStarted, false);
  refreshResponse.resolve(Response.json({
    accessToken: "late-account-A-token",
    user: { id: "account-A", role: "customer" },
  }));

  await pendingLogin;
  await assert.rejects(pendingRequest);
  assert.equal(protectedRequests, 1);
  assert.equal(loginCookie, "refresh-A-rotated");
  assert.equal(refreshCookie, "refresh-B");
  assert.equal(getAccessToken(), "account-B-token");
  assert.deepEqual(sessions.map((session) => session?.user?.id), ["account-B"]);
});

test("a superseded startup refresh cannot reject a later login session", async () => {
  const refreshStarted = deferred();
  const refreshResponse = deferred();
  const sessions = [];
  let loginStarted = false;
  const browserEvents = new EventTarget();
  browserEvents.addEventListener("cinema:auth-session", (event) => sessions.push(event.detail));
  globalThis.window = browserEvents;

  globalThis.fetch = async (url) => {
    if (url.endsWith("/auth/refresh")) {
      refreshStarted.resolve();
      return refreshResponse.promise;
    }
    if (url.endsWith("/auth/login")) {
      loginStarted = true;
      return Response.json({ accessToken: "account-B-token", user: { id: "account-B", role: "customer" } });
    }
    throw new Error(`Unexpected request: ${url}`);
  };

  const pendingStartupRefresh = refreshAuthSession();
  await refreshStarted.promise;
  const pendingLogin = login({ email: "b@example.com", password: "secret-password" });
  await Promise.resolve();
  assert.equal(loginStarted, false);
  refreshResponse.resolve(Response.json({
    accessToken: "late-account-A-token",
    user: { id: "account-A", role: "customer" },
  }));

  await pendingLogin;
  await assert.rejects(pendingStartupRefresh, (error) => error.code === "AUTH_SESSION_CHANGED");
  assert.equal(getAccessToken(), "account-B-token");
  assert.deepEqual(sessions.map((session) => session?.user?.id), ["account-B"]);
});

test("a superseded startup refresh 5xx cannot clear a later login session", async () => {
  const refreshStarted = deferred();
  const refreshResponse = deferred();
  const sessions = [];
  let loginStarted = false;
  const browserEvents = new EventTarget();
  browserEvents.addEventListener("cinema:auth-session", (event) => sessions.push(event.detail));
  globalThis.window = browserEvents;

  globalThis.fetch = async (url) => {
    if (url.endsWith("/auth/refresh")) {
      refreshStarted.resolve();
      return refreshResponse.promise;
    }
    if (url.endsWith("/auth/login")) {
      loginStarted = true;
      return Response.json({ accessToken: "account-B-token", user: { id: "account-B", role: "customer" } });
    }
    throw new Error(`Unexpected request: ${url}`);
  };

  const pendingStartupRefresh = refreshAuthSession();
  await refreshStarted.promise;
  const pendingLogin = login({ email: "b@example.com", password: "secret-password" });
  await Promise.resolve();
  assert.equal(loginStarted, false);
  refreshResponse.resolve(Response.json({ error: { code: "SERVICE_UNAVAILABLE", message: "Try later" } }, { status: 503 }));

  await pendingLogin;
  await assert.rejects(pendingStartupRefresh, (error) => error.code === "AUTH_SESSION_CHANGED");
  assert.equal(getAccessToken(), "account-B-token");
  assert.deepEqual(sessions.map((session) => session?.user?.id), ["account-B"]);
});

test("a rejected refresh clears the active session, while network and 5xx errors preserve it", async () => {
  const sessions = [];
  const browserEvents = new EventTarget();
  browserEvents.addEventListener("cinema:auth-session", (event) => sessions.push(event.detail));
  globalThis.window = browserEvents;
  setAccessToken("expired-token");
  globalThis.fetch = async (url) => url.endsWith("/auth/refresh")
    ? Response.json({ error: { code: "UNAUTHENTICATED", message: "Expired" } }, { status: 401 })
    : Response.json({ error: { code: "TOKEN_EXPIRED", message: "Expired" } }, { status: 401 });

  await assert.rejects(apiGet("/me", { authenticated: true }));
  assert.equal(getAccessToken(), null);
  assert.deepEqual(sessions, [null]);

  sessions.length = 0;
  setAccessToken("temporarily-unrefreshable-token");
  globalThis.fetch = async (url) => url.endsWith("/auth/refresh")
    ? Response.json({ error: { code: "SERVICE_UNAVAILABLE", message: "Try later" } }, { status: 503 })
    : Response.json({ error: { code: "TOKEN_EXPIRED", message: "Expired" } }, { status: 401 });

  await assert.rejects(apiGet("/me", { authenticated: true }), (error) => error.status === 503);
  assert.equal(getAccessToken(), "temporarily-unrefreshable-token");
  assert.deepEqual(sessions, []);
});

test("a rejected refresh does not retry an authenticated seat hold as a guest", async () => {
  setAccessToken("expired-customer-token");
  const holdRequests = [];
  globalThis.fetch = async (url, options) => {
    if (url.endsWith("/auth/refresh")) {
      return Response.json({ error: { code: "UNAUTHENTICATED", message: "Expired" } }, { status: 401 });
    }
    holdRequests.push(options.headers.Authorization);
    return Response.json({ error: { code: "TOKEN_EXPIRED", message: "Expired" } }, { status: 401 });
  };

  await assert.rejects(createSeatHold({
    showtimeId: "5db5b71b-e7bd-4708-a970-000000000020",
    seatIds: ["5db5b71b-e7bd-4708-a970-000000000010"],
    idempotencyKey: "8b04a1bc-af8f-4f20-86c4-542c4f910004",
    accessToken: "expired-customer-token",
  }), (error) => error.status === 401);

  assert.deepEqual(holdRequests, ["Bearer expired-customer-token"]);
  assert.equal(getAccessToken(), null);
});
