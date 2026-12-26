const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^\+?[0-9]{9,15}$/;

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

export function isValidEmail(value) {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= 254 && EMAIL_PATTERN.test(trimmed);
}

// Khách hay gõ hoặc dán số có khoảng trắng, dấu chấm, gạch ngang.
export function normalizePhone(value) {
  return String(value ?? "").replace(/[\s.()-]/g, "");
}

export function isValidPhone(value) {
  if (typeof value !== "string") return false;
  return PHONE_PATTERN.test(normalizePhone(value));
}

export function validateContactForm({ fullName = "", email = "", phone = "" } = {}) {
  const errors = {};
  const trimmedName = String(fullName).trim();
  const trimmedEmail = String(email).trim();
  const trimmedPhone = normalizePhone(phone);

  if (trimmedName.length < 2) {
    errors.fullName = "Họ và tên phải có ít nhất 2 ký tự.";
  } else if ([...trimmedName].length > 100) {
    errors.fullName = "Họ và tên tối đa 100 ký tự.";
  }

  if (!trimmedEmail) {
    errors.email = "Vui lòng nhập email nhận vé.";
  } else if (!isValidEmail(trimmedEmail)) {
    errors.email = "Email chưa đúng định dạng.";
  }

  if (!trimmedPhone) {
    errors.phone = "Vui lòng nhập số điện thoại liên hệ.";
  } else if (!isValidPhone(trimmedPhone)) {
    errors.phone = "Số điện thoại gồm 9–15 chữ số, có thể bắt đầu bằng dấu +.";
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    normalized: {
      fullName: trimmedName,
      email: trimmedEmail.toLowerCase(),
      phone: trimmedPhone,
    },
  };
}

export function validateBookingLookupForm({ bookingCode = "", email = "" } = {}) {
  const errors = {};
  const trimmedCode = String(bookingCode).trim().toUpperCase();
  const trimmedEmail = String(email).trim();

  if (!trimmedCode) {
    errors.bookingCode = "Vui lòng nhập mã đặt chỗ.";
  } else if (trimmedCode.length < 8 || trimmedCode.length > 32) {
    errors.bookingCode = "Mã đặt chỗ cần có từ 8 đến 32 ký tự.";
  }

  if (!trimmedEmail) {
    errors.email = "Vui lòng nhập email đã dùng khi đặt vé.";
  } else if (!isValidEmail(trimmedEmail)) {
    errors.email = "Email chưa đúng định dạng.";
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    normalized: {
      bookingCode: trimmedCode,
      email: trimmedEmail.toLowerCase(),
    },
  };
}
