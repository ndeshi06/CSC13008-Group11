import {
  isLocalDate,
  isUuid,
  parsePositivePage,
  validateTimeRange,
} from "./validation.js";

export const ALLOWED_FORMATS = new Set(["2D", "3D", "IMAX"]);

export function readShowtimeUrlState(searchParams) {
  const movieId = (searchParams.get("movieId") ?? "").trim();
  const cinemaId = (searchParams.get("cinemaId") ?? "").trim();
  const date = (searchParams.get("date") ?? "").trim();
  const format = (searchParams.get("format") ?? "").trim();
  const timeFrom = (searchParams.get("timeFrom") ?? "").trim();
  const timeTo = (searchParams.get("timeTo") ?? "").trim();
  const page = parsePositivePage(searchParams.get("page") ?? "1");

  const errors = {};
  if (movieId && !isUuid(movieId)) {
    errors.movieId = "Mã phim trên đường dẫn không hợp lệ.";
  }
  if (cinemaId && !isUuid(cinemaId)) {
    errors.cinemaId = "Mã rạp trên đường dẫn không hợp lệ.";
  }
  if (date && !isLocalDate(date)) {
    errors.date = "Ngày chiếu không hợp lệ (định dạng YYYY-MM-DD).";
  }
  if (format && !ALLOWED_FORMATS.has(format)) {
    errors.format = "Định dạng chiếu phải là 2D, 3D hoặc IMAX.";
  }
  Object.assign(errors, validateTimeRange(timeFrom, timeTo));

  const filters = {
    movieId: movieId && !errors.movieId ? movieId : "",
    cinemaId: cinemaId && !errors.cinemaId ? cinemaId : "",
    date: date && !errors.date ? date : "",
    format: format && !errors.format ? format : "",
    timeFrom: timeFrom && !errors.timeFrom ? timeFrom : "",
    timeTo: timeTo && !errors.timeTo && !errors.timeFrom ? timeTo : "",
    page,
  };

  return {
    raw: { movieId, cinemaId, date, format, timeFrom, timeTo, page },
    filters,
    errors,
    hasErrors: Object.keys(errors).length > 0,
  };
}

export function buildShowtimeSearchParams(filters) {
  const next = new URLSearchParams();
  const orderedKeys = ["movieId", "cinemaId", "date", "format", "timeFrom", "timeTo", "page"];
  for (const key of orderedKeys) {
    const value = filters[key];
    if (value === undefined || value === null || value === "") continue;
    if (key === "page" && Number(value) <= 1) continue;
    next.set(key, String(value));
  }
  return next;
}

export function mapApiFieldErrors(details) {
  if (!Array.isArray(details)) return {};
  const mapped = {};
  for (const item of details) {
    if (item?.field && item?.message && !mapped[item.field]) {
      mapped[item.field] = item.message;
    }
  }
  return mapped;
}
