// Bỏ dấu tiếng Việt để "chuyen tau dem" vẫn khớp "Chuyến tàu đêm".
export function searchKey(text) {
  return String(text ?? "").normalize("NFD").replace(/\p{Mn}/gu, "").replace(/[đĐ]/g, "d").toLowerCase();
}

export const MOVIE_STATUS_OPTIONS = [
  { value: "", label: "Đang & sắp chiếu" },
  { value: "now_showing", label: "Đang chiếu" },
  { value: "coming_soon", label: "Sắp chiếu (7 ngày)" },
];

export const MOVIE_SORT_OPTIONS = [
  { value: "releaseDate", label: "Ngày khởi chiếu" },
  { value: "title", label: "Tên phim (A–Z)" },
];

const STATUS_LABELS = {
  now_showing: "Đang chiếu",
  coming_soon: "Sắp chiếu",
  ended: "Đã kết thúc",
};

const AGE_RATING_DESCRIPTIONS = {
  P: "Phổ biến với mọi độ tuổi",
  K: "Dưới 13 tuổi cần người bảo hộ đi kèm",
  T13: "Dành cho khán giả từ đủ 13 tuổi trở lên",
  T16: "Dành cho khán giả từ đủ 16 tuổi trở lên",
  T18: "Dành cho khán giả từ đủ 18 tuổi trở lên",
  C: "Không phổ biến",
};

const dateFormatter = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "Asia/Ho_Chi_Minh",
});

export function getMovieStatusLabel(status) {
  return STATUS_LABELS[status] ?? status;
}

export function getAgeRatingDescription(ageRating) {
  return AGE_RATING_DESCRIPTIONS[ageRating] ?? ageRating;
}

export function formatReleaseDate(dateString) {
  if (!dateString) return "Đang cập nhật";
  // Ngày khởi chiếu dạng YYYY-MM-DD: gắn 12:00Z để tránh lệch ngày theo múi giờ.
  const date = new Date(`${dateString}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return dateString;
  return dateFormatter.format(date);
}

export function formatDuration(minutes) {
  if (!Number.isFinite(minutes) || minutes <= 0) return "Đang cập nhật";
  return `${minutes} phút`;
}

const vnIsoDateFormatter = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "Asia/Ho_Chi_Minh",
});

export function getTodayVietnamDateKey() {
  return vnIsoDateFormatter.format(new Date());
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isComingSoonWithinDays(releaseDate, days = 7, todayKey = getTodayVietnamDateKey()) {
  if (!releaseDate) return true;
  if (typeof releaseDate !== "string" || !ISO_DATE_RE.test(releaseDate)) return false;
  const releaseMs = Date.parse(`${releaseDate}T12:00:00Z`);
  const todayMs = Date.parse(`${todayKey}T12:00:00Z`);
  if (Number.isNaN(releaseMs) || Number.isNaN(todayMs)) return false;
  const diffDays = (releaseMs - todayMs) / 86_400_000;
  return diffDays <= days;
}

export function filterCustomerMovies(movies, { days = 7, todayKey = getTodayVietnamDateKey() } = {}) {
  if (!Array.isArray(movies)) return [];
  return movies.filter((movie) => {
    if (!movie || movie.status === "ended") return false;
    if (movie.status === "now_showing") return true;
    if (movie.status === "coming_soon") {
      return isComingSoonWithinDays(movie.releaseDate, days, todayKey);
    }
    return false;
  });
}
