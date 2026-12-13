const DEFAULT_API_BASE_URL = "/api/v1";

export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || DEFAULT_API_BASE_URL
).replace(/\/+$/, "");

export class ApiError extends Error {
  constructor(message, { status = 0, code = "REQUEST_FAILED", details, requestId } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }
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

export async function apiGet(path, { params, signal } = {}) {
  const url = `${API_BASE_URL}${path}${buildQueryString(params)}`;

  let response;
  try {
    response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    });
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    throw new ApiError("Không thể kết nối đến máy chủ. Vui lòng thử lại.", {
      code: "NETWORK_ERROR",
    });
  }

  let body = null;
  let invalidJson = false;
  try {
    body = await response.json();
  } catch {
    body = null;
    invalidJson = true;
  }

  if (!response.ok) {
    const apiMessage =
      body?.error?.message ||
      (response.status === 404
        ? "Không tìm thấy dữ liệu yêu cầu."
        : "Máy chủ trả về lỗi. Vui lòng thử lại sau.");
    throw new ApiError(apiMessage, {
      status: response.status,
      code: body?.error?.code || `HTTP_${response.status}`,
      details: body?.error?.details,
      requestId: body?.requestId || response.headers.get("X-Request-Id") || undefined,
    });
  }

  if (invalidJson || body === null) {
    throw new ApiError("Phản hồi từ máy chủ không hợp lệ. Vui lòng thử lại.", {
      status: response.status,
      code: "INVALID_RESPONSE",
      requestId: response.headers.get("X-Request-Id") || undefined,
    });
  }

  return body;
}

export function fetchMovies({ q, status, sort, page, pageSize } = {}, options = {}) {
  return apiGet("/movies", {
    params: { q, status, sort, page, pageSize },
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
