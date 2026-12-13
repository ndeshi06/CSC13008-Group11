const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export function isUuid(value) {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

export function parsePositivePage(value) {
  if (typeof value !== "string" || !/^\d+$/.test(value)) return 1;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : 1;
}

export function limitCodePoints(value, maxLength = 100) {
  if (typeof value !== "string") return "";
  return [...value].slice(0, maxLength).join("");
}

export function isLocalDate(value) {
  if (typeof value !== "string" || !DATE_PATTERN.test(value) || value.startsWith("0000")) {
    return false;
  }
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function isLocalTime(value) {
  return typeof value === "string" && TIME_PATTERN.test(value);
}

export function validateTimeRange(timeFrom, timeTo) {
  const errors = {};
  if (timeFrom && !isLocalTime(timeFrom)) {
    errors.timeFrom = "Giờ bắt đầu phải theo định dạng HH:mm.";
  }
  if (timeTo && !isLocalTime(timeTo)) {
    errors.timeTo = "Giờ kết thúc phải theo định dạng HH:mm.";
  }
  if (isLocalTime(timeFrom) && isLocalTime(timeTo) && timeFrom > timeTo) {
    errors.timeTo = "Giờ kết thúc phải bằng hoặc sau giờ bắt đầu.";
  }
  return errors;
}
