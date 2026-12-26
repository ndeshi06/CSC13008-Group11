const DEFAULT_API_BASE_URL = "/api/v1";

export const API_BASE_URL = (
  import.meta.env?.VITE_API_BASE_URL || DEFAULT_API_BASE_URL
).replace(/\/+$/, "");

let inMemoryAccessToken = null;
let refreshInFlight = null;
let authEpoch = 0;
let authCookieQueue = Promise.resolve();

function announceSession(session) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("cinema:auth-session", { detail: session }));
  }
}

export function setAccessToken(token) {
  inMemoryAccessToken = token || null;
}

export function getAccessToken() {
  return inMemoryAccessToken;
}

export function getAuthEpoch() {
  return authEpoch;
}

function invalidateAuthRequests() {
  authEpoch += 1;
  refreshInFlight = null;
  return authEpoch;
}

function serializeAuthCookieMutation(operation) {
  const locks = globalThis.navigator?.locks;
  if (typeof locks?.request === "function") {
    return locks.request("cinema-auth-cookie-mutation", operation);
  }
  const request = authCookieQueue.then(operation, operation);
  authCookieQueue = request.then(
    () => undefined,
    () => undefined,
  );
  return request;
}

function sessionChangedError() {
  return new ApiError("Phiên đăng nhập đã thay đổi. Vui lòng thử lại.", {
    status: 401,
    code: "AUTH_SESSION_CHANGED",
  });
}

export class ApiError extends Error {
  constructor(
    message,
    { status = 0, code = "REQUEST_FAILED", details, requestId, retryAfterSeconds } = {},
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function parseRetryAfterSeconds(headerValue, nowMs = Date.now()) {
  if (!headerValue) return undefined;
  const trimmed = String(headerValue).trim();
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number.parseInt(trimmed, 10);
    return Number.isSafeInteger(seconds) && seconds >= 0 ? seconds : undefined;
  }
  const parsedDateMs = Date.parse(trimmed);
  if (Number.isNaN(parsedDateMs)) return undefined;
  return Math.max(0, Math.ceil((parsedDateMs - nowMs) / 1000));
}

export function generateIdempotencyKey() {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID().toLowerCase();
  }
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function buildBookingAuthHeaders({ accessToken, guestToken, lookupToken } = {}) {
  const token = accessToken || guestToken || lookupToken;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export function buildQueryString(params = {}) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") {
      search.set(key, String(value));
    }
  }
  const query = search.toString();
  return query ? `?${query}` : "";
}

async function apiRequest(
  path,
  {
    method = "GET",
    params,
    headers,
    body,
    signal,
    credentials,
    keepalive = false,
    authenticated = false,
    accessTokenOverride,
  } = {},
  canRefresh = true,
) {
  const requestAuthEpoch = authEpoch;
  const resolvedAccessToken = accessTokenOverride ?? inMemoryAccessToken;
  const url = `${API_BASE_URL}${path}${buildQueryString(params)}`;
  const requestHeaders = {
    Accept: "application/json",
    ...headers,
  };
  if (authenticated && resolvedAccessToken && !requestHeaders.Authorization) {
    requestHeaders.Authorization = `Bearer ${resolvedAccessToken}`;
  }
  if (body !== undefined) {
    requestHeaders["Content-Type"] = "application/json";
  }

  let response;
  try {
    response = await fetch(url, {
      method,
      headers: requestHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
      ...(credentials ? { credentials: "include" } : {}),
      ...(keepalive ? { keepalive: true } : {}),
    });
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    throw new ApiError("Không thể kết nối đến máy chủ. Vui lòng thử lại.", {
      code: "NETWORK_ERROR",
    });
  }

  const requestIdFromHeader = response.headers.get("X-Request-Id") || undefined;
  const retryAfterSeconds = parseRetryAfterSeconds(response.headers.get("Retry-After"));

  if (response.status === 204) {
    return null;
  }

  let parsedBody = null;
  let invalidJson = false;
  try {
    parsedBody = await response.json();
  } catch {
    parsedBody = null;
    invalidJson = true;
  }

  if (!response.ok) {
    const errorCode = parsedBody?.error?.code;
    // Single-flight refresh & replay đúng 1 lần sau 401 do access token hết hạn; không refresh khi sai mật khẩu (INVALID_CREDENTIALS).
    if (
      response.status === 401 &&
      errorCode !== "INVALID_CREDENTIALS" &&
      authenticated &&
      canRefresh &&
      requestAuthEpoch === authEpoch
    ) {
      try {
        const refreshed = await refreshAuthSession();
        if (requestAuthEpoch !== authEpoch) throw sessionChangedError();
        const replayHeaders = { ...headers };
        delete replayHeaders.Authorization;
        return apiRequest(
          path,
          {
            method,
            params,
            headers: replayHeaders,
            body,
            signal,
            credentials,
            authenticated: true,
            accessTokenOverride: refreshed.accessToken,
          },
          false,
        );
      } catch (refreshError) {
        if (requestAuthEpoch !== authEpoch) throw sessionChangedError();
        if (refreshError?.status !== 401) throw refreshError;
      }
    }

    const apiMessage =
      parsedBody?.error?.message ||
      (response.status === 404
        ? "Không tìm thấy dữ liệu yêu cầu."
        : "Máy chủ trả về lỗi. Vui lòng thử lại sau.");
    throw new ApiError(apiMessage, {
      status: response.status,
      code: parsedBody?.error?.code || `HTTP_${response.status}`,
      details: parsedBody?.error?.details,
      requestId: parsedBody?.requestId || requestIdFromHeader,
      retryAfterSeconds,
    });
  }

  if (invalidJson || parsedBody === null) {
    throw new ApiError("Phản hồi từ máy chủ không hợp lệ. Vui lòng thử lại.", {
      status: response.status,
      code: "INVALID_RESPONSE",
      requestId: requestIdFromHeader,
    });
  }

  return parsedBody;
}

export async function refreshAuthSession() {
  const requestEpoch = authEpoch;
  if (refreshInFlight?.epoch === requestEpoch) return refreshInFlight.promise;

  const promise = serializeAuthCookieMutation(() =>
    apiRequest("/auth/refresh", { method: "POST", credentials: true }, false),
  )
    .then((session) => {
      if (requestEpoch !== authEpoch) throw sessionChangedError();
      setAccessToken(session.accessToken);
      announceSession(session);
      return session;
    })
    .catch((error) => {
      if (requestEpoch !== authEpoch) throw sessionChangedError();
      if (error?.status === 401) {
        invalidateAuthRequests();
        setAccessToken(null);
        announceSession(null);
      }
      throw error;
    })
    .finally(() => {
      if (refreshInFlight?.promise === promise) refreshInFlight = null;
    });

  refreshInFlight = { epoch: requestEpoch, promise };
  return promise;
}

export async function login(credentials) {
  const requestEpoch = invalidateAuthRequests();
  const session = await serializeAuthCookieMutation(() =>
    apiPost("/auth/login", { body: credentials, credentials: true }),
  );
  if (requestEpoch !== authEpoch) throw sessionChangedError();
  setAccessToken(session.accessToken);
  announceSession(session);
  return session;
}

export async function logout() {
  invalidateAuthRequests();
  setAccessToken(null);
  announceSession(null);
  await serializeAuthCookieMutation(() =>
    apiPost("/auth/logout", { credentials: true, keepalive: true }),
  );
}

export function apiGet(
  path,
  { params, headers, signal, authenticated = false, accessTokenOverride } = {},
) {
  return apiRequest(path, {
    method: "GET",
    params,
    headers,
    signal,
    authenticated,
    accessTokenOverride,
  });
}

export function apiPost(
  path,
  {
    body,
    headers,
    signal,
    credentials,
    keepalive,
    authenticated = false,
    accessTokenOverride,
  } = {},
) {
  return apiRequest(path, {
    method: "POST",
    body,
    headers,
    signal,
    credentials,
    keepalive,
    authenticated,
    accessTokenOverride,
  });
}

export function apiPatch(
  path,
  { body, headers, signal, authenticated = false, accessTokenOverride } = {},
) {
  return apiRequest(path, {
    method: "PATCH",
    body,
    headers,
    signal,
    authenticated,
    accessTokenOverride,
  });
}

function shouldRetryIdempotentPost(error) {
  const status = error?.status ?? 0;
  return status === 0 || status === 500 || status === 503;
}

function waitWithSignal(delayMs, signal) {
  if (delayMs <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, delayMs);
    function onAbort() {
      clearTimeout(timer);
      reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function postWithIdempotencyRetry(
  path,
  {
    body,
    headers,
    idempotencyKey,
    signal,
    authenticated = false,
    accessTokenOverride,
    maxRetries = 2,
    retryDelayMs = 250,
  } = {},
) {
  const key = idempotencyKey || generateIdempotencyKey();
  const mergedHeaders = {
    ...headers,
    "Idempotency-Key": key,
  };

  let attempt = 0;
  while (true) {
    try {
      return await apiPost(path, {
        body,
        headers: mergedHeaders,
        signal,
        authenticated,
        accessTokenOverride,
      });
    } catch (error) {
      if (error?.name === "AbortError") throw error;
      if (attempt >= maxRetries || !shouldRetryIdempotentPost(error)) {
        throw error;
      }
      const backoffMs = retryDelayMs * 2 ** attempt;
      attempt += 1;
      await waitWithSignal(backoffMs, signal);
    }
  }
}

export function fetchMovies({ q, status, genre, sort, page, pageSize } = {}, options = {}) {
  return apiGet("/movies", {
    params: { q, status, genre, sort, page, pageSize },
    signal: options.signal,
  });
}

export function fetchGenres({ page = 1, pageSize = 50 } = {}, options = {}) {
  return apiGet("/genres", {
    params: { page, pageSize },
    signal: options.signal,
  });
}

export async function fetchAllMovies(options = {}) {
  const pageSize = 100;
  const firstPage = await fetchMovies({ page: 1, pageSize, sort: "title" }, options);
  const movies = [...(firstPage?.data ?? [])];
  const total = firstPage?.pagination?.total ?? movies.length;
  const totalPages = Math.min(10, Math.ceil(total / pageSize));

  for (let page = 2; page <= totalPages; page += 1) {
    const nextPage = await fetchMovies({ page, pageSize, sort: "title" }, options);
    movies.push(...(nextPage?.data ?? []));
  }

  return movies;
}

export function fetchMovie(movieId, options = {}) {
  return apiGet(`/movies/${encodeURIComponent(movieId)}`, {
    signal: options.signal,
  });
}

export function fetchShowtimes(
  { movieId, cinemaId, date, format, timeFrom, timeTo, page, pageSize } = {},
  options = {},
) {
  return apiGet("/showtimes", {
    params: { movieId, cinemaId, date, format, timeFrom, timeTo, page, pageSize },
    signal: options.signal,
  });
}

export function fetchShowtimeMovies(
  { cinemaId, date, format, timeFrom, timeTo } = {},
  options = {},
) {
  return apiGet("/showtimes/movies", {
    params: { cinemaId, date, format, timeFrom, timeTo },
    signal: options.signal,
  });
}

export function fetchCinemas({ page, pageSize, city } = {}, options = {}) {
  return apiGet("/cinemas", {
    params: { page, pageSize, city },
    signal: options.signal,
  });
}

export async function fetchAllCinemas(options = {}) {
  const pageSize = 100;
  const firstPage = await fetchCinemas({ page: 1, pageSize }, options);
  const cinemas = [...(firstPage?.data ?? [])];
  const total = firstPage?.pagination?.total ?? cinemas.length;
  const totalPages = Math.min(10, Math.ceil(total / pageSize));

  for (let page = 2; page <= totalPages; page += 1) {
    const nextPage = await fetchCinemas({ page, pageSize }, options);
    cinemas.push(...(nextPage?.data ?? []));
  }

  return cinemas;
}

export function fetchSeatMap(showtimeId, options = {}) {
  return apiGet(`/showtimes/${encodeURIComponent(showtimeId)}/seats`, {
    signal: options.signal,
  });
}

export function fetchCombos({ cinemaId, page, pageSize, signal } = {}, options = {}) {
  return apiGet("/combos", {
    params: { cinemaId, page, pageSize },
    signal: options.signal ?? signal,
  });
}

function resolveBookingAuthOptions(options = {}) {
  if (typeof options === "string") options = { guestToken: options };
  const { accessToken, guestToken, lookupToken, authMode } = options;

  if (authMode === "lookup") {
    return {
      headers: buildBookingAuthHeaders({ lookupToken }),
      authenticated: false,
      accessTokenOverride: undefined,
    };
  }
  if (authMode === "guest") {
    return {
      headers: buildBookingAuthHeaders({ guestToken }),
      authenticated: false,
      accessTokenOverride: undefined,
    };
  }
  if (authMode === "account") {
    const resolvedAccessToken = accessToken ?? inMemoryAccessToken;
    return {
      headers: {},
      authenticated: true,
      accessTokenOverride: resolvedAccessToken || undefined,
    };
  }

  // Ưu tiên luồng tài khoản khi caller truyền rõ accessToken.
  if (accessToken) {
    return {
      headers: {},
      authenticated: true,
      accessTokenOverride: accessToken,
    };
  }
  // Khi caller truyền lookupToken hoặc guestToken theo scope booking, không fallback sang JWT tài khoản
  // và không bật refresh JWT khi gặp 401/403.
  if (lookupToken) {
    return {
      headers: buildBookingAuthHeaders({ lookupToken }),
      authenticated: false,
      accessTokenOverride: undefined,
    };
  }
  if (guestToken) {
    return {
      headers: buildBookingAuthHeaders({ guestToken }),
      authenticated: false,
      accessTokenOverride: undefined,
    };
  }
  if (inMemoryAccessToken) {
    return {
      headers: {},
      authenticated: true,
      accessTokenOverride: inMemoryAccessToken,
    };
  }
  return {
    headers: {},
    authenticated: false,
    accessTokenOverride: undefined,
  };
}

export function createSeatHold(
  { showtimeId, seatIds, idempotencyKey, accessToken },
  options = {},
) {
  const resolvedAccessToken = accessToken ?? inMemoryAccessToken;
  return postWithIdempotencyRetry("/bookings/holds", {
    body: { showtimeId, seatIds },
    headers: {},
    authenticated: Boolean(resolvedAccessToken),
    accessTokenOverride: resolvedAccessToken || undefined,
    idempotencyKey,
    signal: options.signal,
    maxRetries: options.maxRetries ?? 2,
    retryDelayMs: options.retryDelayMs ?? 250,
  });
}

export function fetchBooking(bookingId, options = {}, legacyOptions = {}) {
  if (typeof options === "string") options = { ...legacyOptions, guestToken: options };
  const { signal } = options;
  const auth = resolveBookingAuthOptions(options);
  return apiGet(`/bookings/${encodeURIComponent(bookingId)}`, {
    ...auth,
    signal,
  });
}

export function updateBooking(bookingId, body, options = {}) {
  if (typeof options === "string") options = { guestToken: options };
  const auth = resolveBookingAuthOptions(options);
  return apiPatch(`/bookings/${encodeURIComponent(bookingId)}`, {
    body,
    ...auth,
    signal: options.signal,
  });
}

export function createPaymentSession(
  bookingId,
  { idempotencyKey, accessToken, guestToken, authMode } = {},
  options = {},
) {
  const auth = resolveBookingAuthOptions({ accessToken, guestToken, authMode });
  return postWithIdempotencyRetry(
    `/bookings/${encodeURIComponent(bookingId)}/payment-sessions`,
    {
      ...auth,
      idempotencyKey,
      signal: options.signal,
      maxRetries: options.maxRetries ?? 2,
      retryDelayMs: options.retryDelayMs ?? 250,
    },
  );
}

export function fetchPaymentSession(
  bookingId,
  paymentSessionId,
  { accessToken, guestToken, authMode, signal } = {},
) {
  const auth = resolveBookingAuthOptions({ accessToken, guestToken, authMode });
  return apiGet(
    `/bookings/${encodeURIComponent(bookingId)}/payment-sessions/${encodeURIComponent(paymentSessionId)}`,
    {
      ...auth,
      signal,
    },
  );
}

export function cancelPaymentSession(
  bookingId,
  paymentSessionId,
  { accessToken, guestToken, authMode } = {},
) {
  const auth = resolveBookingAuthOptions({ accessToken, guestToken, authMode });
  return postWithIdempotencyRetry(
    `/bookings/${encodeURIComponent(bookingId)}/payment-sessions/${encodeURIComponent(paymentSessionId)}/cancel`,
    { ...auth, idempotencyKey: generateIdempotencyKey(), maxRetries: 0 },
  );
}

export function reconcileCancelledPaymentReturn(
  bookingId,
  paymentSessionId,
  { expiresAt, signature } = {},
) {
  return apiPost(
    `/bookings/${encodeURIComponent(bookingId)}/payment-sessions/${encodeURIComponent(paymentSessionId)}/cancel-return`,
    { body: { expiresAt, signature } },
  );
}

export function simulatePayment(
  bookingId,
  paymentSessionId,
  { outcome, idempotencyKey, accessToken, guestToken, authMode } = {},
  options = {},
) {
  const auth = resolveBookingAuthOptions({ accessToken, guestToken, authMode });
  return postWithIdempotencyRetry(
    `/bookings/${encodeURIComponent(bookingId)}/payment-sessions/${encodeURIComponent(paymentSessionId)}/simulate`,
    {
      body: { outcome },
      ...auth,
      idempotencyKey,
      signal: options.signal,
      maxRetries: options.maxRetries ?? 2,
      retryDelayMs: options.retryDelayMs ?? 250,
    },
  );
}

export function fetchBookingTickets(
  bookingId,
  options = {},
  legacyOptions = {},
) {
  if (typeof options === "string") options = { ...legacyOptions, guestToken: options };
  const { page, pageSize, signal } = options;
  const auth = resolveBookingAuthOptions(options);
  return apiGet(`/bookings/${encodeURIComponent(bookingId)}/tickets`, {
    params: { page, pageSize },
    ...auth,
    signal,
  });
}

export function lookupBooking({ bookingCode, email, accessToken } = {}, options = {}) {
  const resolvedAccessToken = accessToken ?? inMemoryAccessToken;
  return apiPost("/bookings/lookup", {
    body: { bookingCode, email },
    authenticated: Boolean(resolvedAccessToken),
    accessTokenOverride: resolvedAccessToken || undefined,
    signal: options.signal,
  });
}

export function cancelBooking(
  bookingId,
  { idempotencyKey, accessToken, guestToken, lookupToken, authMode, onlyHold } = {},
  options = {},
) {
  const auth = resolveBookingAuthOptions({ accessToken, guestToken, lookupToken, authMode });
  return postWithIdempotencyRetry(`/bookings/${encodeURIComponent(bookingId)}/cancel`, {
    ...auth,
    ...(onlyHold ? { body: { onlyHold: true } } : {}),
    idempotencyKey,
    signal: options.signal,
    maxRetries: options.maxRetries ?? 2,
    retryDelayMs: options.retryDelayMs ?? 250,
  });
}

export function fetchMyBookings({ page, pageSize, category, accessToken } = {}, options = {}) {
  return apiGet("/me/bookings", {
    params: {
      page,
      pageSize,
      ...(category && category !== "all" ? { category } : {}),
    },
    authenticated: true,
    accessTokenOverride: accessToken ?? inMemoryAccessToken ?? undefined,
    signal: options.signal,
  });
}

function getSessionStorage() {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
}

const paymentIdempotencyMemory = new Map();

function paymentIdempotencyStorageKey(ownerId, bookingId) {
  return `cinema:payment-idempotency:${encodeURIComponent(String(ownerId))}:${encodeURIComponent(String(bookingId))}`;
}

function readPaymentAttempt(bookingId, ownerId, storage) {
  const storageKey = paymentIdempotencyStorageKey(ownerId, bookingId);
  let record = paymentIdempotencyMemory.get(storageKey);
  try {
    const stored = storage?.getItem(storageKey);
    if (stored) record = JSON.parse(stored);
  } catch {
    // Keep the in-memory attempt when storage is unavailable or malformed.
  }
  return { storageKey, record };
}

function writePaymentAttempt(storageKey, record, storage) {
  paymentIdempotencyMemory.set(storageKey, record);
  try {
    storage?.setItem(storageKey, JSON.stringify(record));
  } catch {
    // Keep the attempt in memory when browser storage is unavailable.
  }
}

export function getPaymentIdempotencyKey(
  bookingId,
  ownerId,
  expiresAt,
  { rotate = false, fingerprint = null, storage = getSessionStorage(), nowMs = Date.now() } = {},
) {
  const { storageKey, record } = readPaymentAttempt(bookingId, ownerId, storage);
  const bookingExpiry = Date.parse(expiresAt ?? "");
  const validUntil = Math.min(
    Number.isFinite(bookingExpiry) ? bookingExpiry : Number.POSITIVE_INFINITY,
    nowMs + 24 * 60 * 60_000,
  );
  if (!rotate && validUntil > nowMs && record?.key &&
      record.fingerprint === fingerprint && Number(record.expiresAt) > nowMs) {
    paymentIdempotencyMemory.set(storageKey, record);
    return record.key;
  }
  const recordToStore = { key: generateIdempotencyKey(), expiresAt: validUntil, fingerprint };
  writePaymentAttempt(storageKey, recordToStore, storage);
  return recordToStore.key;
}

export function getPaymentSucceededAt(
  bookingId,
  ownerId,
  { storage = getSessionStorage(), nowMs = Date.now() } = {},
) {
  const { record } = readPaymentAttempt(bookingId, ownerId, storage);
  const succeededAt = Number(record?.succeededAt);
  return Number.isFinite(succeededAt) && succeededAt <= nowMs && Number(record?.expiresAt) > nowMs
    ? succeededAt
    : null;
}

export function storePaymentSucceededAt(
  bookingId,
  ownerId,
  succeededAt,
  { storage = getSessionStorage(), nowMs = Date.now() } = {},
) {
  const { storageKey, record } = readPaymentAttempt(bookingId, ownerId, storage);
  if (!record?.key || Number(record.expiresAt) <= nowMs) return null;
  const updated = { ...record, succeededAt: Number(succeededAt) };
  writePaymentAttempt(storageKey, updated, storage);
  return updated.succeededAt;
}

export function registerAccount(input) {
  return apiPost("/auth/register", { body: input });
}

export function verifyEmail(token) {
  return apiPost("/auth/verify-email", { body: { token } });
}

export function setAccountPassword(token, { fullName, password }) {
  return apiPost("/auth/set-password", { body: { token, fullName, password } });
}

export function requestPasswordReset(email) {
  return apiPost("/auth/forgot-password", { body: { email } });
}

export function resetPassword(token, password, fullName) {
  return apiPost("/auth/reset-password", {
    body: { token, password, ...(fullName?.trim() ? { fullName: fullName.trim() } : {}) },
  });
}

export function fetchMe(options = {}) {
  return apiGet("/me", { authenticated: true, ...options });
}

export function updateMe(fullName) {
  return apiPatch("/me", { body: { fullName }, authenticated: true });
}

export function changeMyPassword({ currentPassword, newPassword }) {
  return apiPost("/me/password", {
    body: { currentPassword, newPassword },
    authenticated: true,
  });
}

export function revokeMySessions() {
  return apiPost("/me/sessions/revoke", { authenticated: true });
}

export function apiMutation(path, { method = "POST", body, headers, signal } = {}) {
  return apiRequest(path, { method, body, headers, signal, authenticated: true });
}

export function createBookingPayment(bookingId, token, idempotencyKey = generateIdempotencyKey()) {
  return createPaymentSession(bookingId, { guestToken: token, idempotencyKey });
}

export function fetchBookingPayment(bookingId, paymentId, token, options = {}) {
  return fetchPaymentSession(bookingId, paymentId, { guestToken: token, signal: options.signal });
}
