export const MOVIE_STATUS_OPTIONS = [
  { value: "", label: "Tất cả trạng thái" },
  { value: "now_showing", label: "Đang chiếu" },
  { value: "coming_soon", label: "Sắp chiếu" },
  { value: "ended", label: "Đã kết thúc" },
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
