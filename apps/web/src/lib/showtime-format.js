export const VIETNAM_TIME_ZONE = "Asia/Ho_Chi_Minh";

export const SHOWTIME_FORMAT_OPTIONS = [
  { value: "", label: "Tất cả định dạng" },
  { value: "2D", label: "2D" },
  { value: "3D", label: "3D" },
  { value: "IMAX", label: "IMAX" },
];

export const SHOWTIME_TIME_PRESETS = [
  { id: "all", label: "Cả ngày", timeFrom: "", timeTo: "" },
  { id: "morning", label: "Sáng (06:00–11:59)", timeFrom: "06:00", timeTo: "11:59" },
  { id: "afternoon", label: "Chiều (12:00–17:59)", timeFrom: "12:00", timeTo: "17:59" },
  { id: "evening", label: "Tối (18:00–23:59)", timeFrom: "18:00", timeTo: "23:59" },
];

const datePartsFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: VIETNAM_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const vnDateFormatter = new Intl.DateTimeFormat("vi-VN", {
  timeZone: VIETNAM_TIME_ZONE,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

const vnHeadingFormatter = new Intl.DateTimeFormat("vi-VN", {
  timeZone: VIETNAM_TIME_ZONE,
  weekday: "long",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

const vnTimeFormatter = new Intl.DateTimeFormat("vi-VN", {
  timeZone: VIETNAM_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const vndFormatter = new Intl.NumberFormat("vi-VN", {
  style: "currency",
  currency: "VND",
  maximumFractionDigits: 0,
});

export function getVietnamDateKey(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "";
  return datePartsFormatter.format(date);
}

export function formatShowDate(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "Đang cập nhật";
  return vnDateFormatter.format(date);
}

export function formatShowDateHeading(dateKey) {
  if (!dateKey) return "Lịch chiếu";
  const date = new Date(`${dateKey}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return dateKey;
  const formatted = vnHeadingFormatter.format(date);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

export function formatShowTime(isoString) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "--:--";
  return vnTimeFormatter.format(date);
}

export function formatShowTimeRange(startsAt, endsAt) {
  const startLabel = formatShowTime(startsAt);
  if (!endsAt) return startLabel;
  const endLabel = formatShowTime(endsAt);
  const startDay = getVietnamDateKey(startsAt);
  const endDay = getVietnamDateKey(endsAt);
  const crossesMidnight = Boolean(startDay && endDay && endDay !== startDay);
  return crossesMidnight ? `${startLabel} – ${endLabel} (+1 ngày)` : `${startLabel} – ${endLabel}`;
}

export function formatVnd(amount) {
  if (typeof amount !== "number" || !Number.isFinite(amount)) return null;
  return vndFormatter.format(amount);
}

export function formatFallbackCinemaLabel(cinemaId) {
  if (typeof cinemaId !== "string" || !cinemaId) return "Rạp chiếu";
  return `Rạp · ${cinemaId.slice(-8)}`;
}
