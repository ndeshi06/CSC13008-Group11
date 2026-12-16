const DEFAULT_API_BASE_URL = "/api/v1";

export const API_BASE_URL = (
  import.meta.env?.VITE_API_BASE_URL || DEFAULT_API_BASE_URL
).replace(/\/+$/, "");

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

export function buildBookingAuthHeaders({ accessToken, guestToken } = {}) {
  const token = accessToken || guestToken;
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

async function apiRequest(path, { method = "GET", params, headers, body, signal } = {}) {
  const url = `${API_BASE_URL}${path}${buildQueryString(params)}`;
  const requestHeaders = {
    Accept: "application/json",
    ...headers,
  };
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

export function apiGet(path, { params, headers, signal } = {}) {
  return apiRequest(path, { method: "GET", params, headers, signal });
}

export function apiPost(path, { body, headers, signal } = {}) {
  return apiRequest(path, { method: "POST", body, headers, signal });
}

function shouldRetryHoldError(error) {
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

export function fetchMovies({ q, status, sort, page, pageSize } = {}, options = {}) {
  return apiGet("/movies", {
    params: { q, status, sort, page, pageSize },
    signal: options.signal,
  });
}

export function fetchMovie(movieId, options = {}) {
  return apiGet(`/movies/${encodeURIComponent(movieId)}`, {
    signal: options.signal,
  });
}

export function fetchSeatMap(showtimeId, options = {}) {
  return apiGet(`/showtimes/${encodeURIComponent(showtimeId)}/seats`, {
    signal: options.signal,
  });
}

export async function createSeatHold(
  { showtimeId, seatIds, idempotencyKey, accessToken },
  options = {},
) {
  const key = idempotencyKey || generateIdempotencyKey();
  const maxRetries = options.maxRetries ?? 2;
  const baseDelayMs = options.retryDelayMs ?? 250;
  const headers = {
    "Idempotency-Key": key,
    ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
  };
  const payload = { showtimeId, seatIds };

  let attempt = 0;
  while (true) {
    try {
      return await apiPost("/bookings/holds", {
        body: payload,
        headers,
        signal: options.signal,
      });
    } catch (error) {
      if (error?.name === "AbortError") throw error;
      if (attempt >= maxRetries || !shouldRetryHoldError(error)) {
        throw error;
      }
      const backoffMs = baseDelayMs * 2 ** attempt;
      attempt += 1;
      await waitWithSignal(backoffMs, options.signal);
    }
  }
}
