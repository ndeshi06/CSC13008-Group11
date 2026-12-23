import { useState } from "react";
import { AlertTriangle, RotateCcw, SlidersHorizontal } from "lucide-react";
import { Button } from "../ui/button";
import {
  SHOWTIME_FORMAT_OPTIONS,
  SHOWTIME_TIME_PRESETS,
  formatFallbackCinemaLabel,
} from "../../lib/showtime-format";
import { isLocalDate, validateTimeRange } from "../../lib/validation";

export function ShowtimeFilters({
  appliedFilters,
  urlErrors,
  apiFieldErrors,
  movies,
  moviesLoading,
  moviesError,
  onRetryMovies,
  cinemas,
  discoveredCinemaIds,
  cinemasUnavailable,
  cinemasError,
  onRetryCinemas,
  onApply,
  onReset,
}) {
  const [draft, setDraft] = useState({
    movieId: appliedFilters.movieId,
    cinemaId: appliedFilters.cinemaId,
    date: appliedFilters.date,
    format: appliedFilters.format,
    timeFrom: appliedFilters.timeFrom,
    timeTo: appliedFilters.timeTo,
  });
  const [syncedKey, setSyncedKey] = useState(() => JSON.stringify(appliedFilters));
  const [draftErrors, setDraftErrors] = useState({});

  const appliedKey = JSON.stringify(appliedFilters);
  if (appliedKey !== syncedKey) {
    setSyncedKey(appliedKey);
    setDraft({
      movieId: appliedFilters.movieId,
      cinemaId: appliedFilters.cinemaId,
      date: appliedFilters.date,
      format: appliedFilters.format,
      timeFrom: appliedFilters.timeFrom,
      timeTo: appliedFilters.timeTo,
    });
    setDraftErrors({});
  }

  const fieldErrors = {
    ...urlErrors,
    ...apiFieldErrors,
    ...draftErrors,
  };

  function validateDraft(nextDraft) {
    const errors = {};
    if (nextDraft.date && !isLocalDate(nextDraft.date)) {
      errors.date = "Ngày chiếu không hợp lệ (định dạng YYYY-MM-DD).";
    }
    Object.assign(errors, validateTimeRange(nextDraft.timeFrom, nextDraft.timeTo));
    return errors;
  }

  function applyNextDraft(nextDraft) {
    const errors = validateDraft(nextDraft);
    setDraftErrors(errors);
    if (Object.keys(errors).length > 0) return;
    onApply({ ...nextDraft, page: 1 });
  }

  function handleSelectChange(field, value) {
    const nextDraft = { ...draft, [field]: value };
    setDraft(nextDraft);
    applyNextDraft(nextDraft);
  }

  function handleTimePreset(preset) {
    const nextDraft = {
      ...draft,
      timeFrom: preset.timeFrom,
      timeTo: preset.timeTo,
    };
    setDraft(nextDraft);
    applyNextDraft(nextDraft);
  }

  function handleSubmit(event) {
    event.preventDefault();
    applyNextDraft(draft);
  }

  const cinemaOptions = [];
  const seenCinemaIds = new Set();

  if (Array.isArray(cinemas)) {
    for (const cinema of cinemas) {
      if (!cinema?.id || seenCinemaIds.has(cinema.id)) continue;
      seenCinemaIds.add(cinema.id);
      cinemaOptions.push({
        id: cinema.id,
        label: cinema.city ? `${cinema.name} (${cinema.city})` : cinema.name,
      });
    }
  } else {
    for (const cinemaId of discoveredCinemaIds) {
      if (!cinemaId || seenCinemaIds.has(cinemaId)) continue;
      seenCinemaIds.add(cinemaId);
      cinemaOptions.push({
        id: cinemaId,
        label: formatFallbackCinemaLabel(cinemaId),
      });
    }
  }

  if (draft.cinemaId && !seenCinemaIds.has(draft.cinemaId)) {
    cinemaOptions.unshift({
      id: draft.cinemaId,
      label: formatFallbackCinemaLabel(draft.cinemaId),
    });
  }

  const movieOptions = [];
  const seenMovieIds = new Set();
  for (const movie of movies) {
    if (!movie?.id || movie.status === "ended" || seenMovieIds.has(movie.id)) continue;
    seenMovieIds.add(movie.id);
    movieOptions.push({ id: movie.id, label: movie.title });
  }

  const hasActiveFilters = Boolean(
    appliedFilters.movieId ||
      appliedFilters.cinemaId ||
      appliedFilters.date ||
      appliedFilters.format ||
      appliedFilters.timeFrom ||
      appliedFilters.timeTo ||
      Object.keys(urlErrors).length > 0,
  );

  return (
    <section className="filter-bar showtime-filter-bar" aria-label="Bộ lọc lịch chiếu">
      <div className="showtime-filter-header">
        <span className="showtime-filter-heading">
          <SlidersHorizontal size={15} aria-hidden="true" /> Lọc suất chiếu theo nhu cầu
        </span>
        <span className="showtime-tz-note">Giờ hiển thị theo Asia/Ho_Chi_Minh (GMT+7)</span>
      </div>

      {cinemasError && (
        <div className="inline-notice inline-notice-warn" role="status">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>Không thể tải danh sách tên rạp. Bạn vẫn có thể xem và lọc lịch chiếu.</span>
          <button type="button" className="inline-notice-action" onClick={onRetryCinemas}>
            <RotateCcw size={13} aria-hidden="true" /> Thử lại
          </button>
        </div>
      )}

      {!cinemasError && cinemasUnavailable && (
        <div className="inline-notice" role="status">
          <span>
            Danh mục tên rạp chưa khả dụng từ API; hệ thống đang hiển thị mã rạp tạm theo các suất chiếu tìm thấy.
          </span>
        </div>
      )}

      <form className="showtime-filter-form" onSubmit={handleSubmit} noValidate>
        <div className="filter-field">
          <label htmlFor="showtime-movie">Phim</label>
          {moviesError && (
            <p className="field-error" role="status">
              Không thể tải danh sách phim phù hợp. <button type="button" className="inline-notice-action" onClick={onRetryMovies}>Thử lại</button>
            </p>
          )}
          <select
            id="showtime-movie"
            name="movieId"
            value={draft.movieId}
            disabled={moviesLoading || moviesError}
            aria-invalid={Boolean(fieldErrors.movieId)}
            aria-describedby={fieldErrors.movieId ? "showtime-movie-error" : undefined}
            onChange={(e) => handleSelectChange("movieId", e.target.value)}
          >
            <option value="">Tất cả phim</option>
            {movieOptions.map((movie) => (
              <option key={movie.id} value={movie.id}>
                {movie.label}
              </option>
            ))}
          </select>
          {fieldErrors.movieId && (
            <p id="showtime-movie-error" className="field-error" role="alert">
              {fieldErrors.movieId}
            </p>
          )}
        </div>

        <div className="filter-field">
          <label htmlFor="showtime-cinema">Rạp chiếu</label>
          <select
            id="showtime-cinema"
            name="cinemaId"
            value={draft.cinemaId}
            aria-invalid={Boolean(fieldErrors.cinemaId)}
            aria-describedby={fieldErrors.cinemaId ? "showtime-cinema-error" : undefined}
            onChange={(e) => handleSelectChange("cinemaId", e.target.value)}
          >
            <option value="">Tất cả rạp</option>
            {cinemaOptions.map((cinema) => (
              <option key={cinema.id} value={cinema.id}>
                {cinema.label}
              </option>
            ))}
          </select>
          {fieldErrors.cinemaId && (
            <p id="showtime-cinema-error" className="field-error" role="alert">
              {fieldErrors.cinemaId}
            </p>
          )}
        </div>

        <div className="filter-field">
          <label htmlFor="showtime-date">Ngày chiếu</label>
          <input
            id="showtime-date"
            name="date"
            type="date"
            value={draft.date}
            aria-invalid={Boolean(fieldErrors.date)}
            aria-describedby={fieldErrors.date ? "showtime-date-error" : undefined}
            onChange={(e) => handleSelectChange("date", e.target.value)}
          />
          {fieldErrors.date && (
            <p id="showtime-date-error" className="field-error" role="alert">
              {fieldErrors.date}
            </p>
          )}
        </div>

        <div className="filter-field">
          <label htmlFor="showtime-format">Định dạng</label>
          <select
            id="showtime-format"
            name="format"
            value={draft.format}
            aria-invalid={Boolean(fieldErrors.format)}
            aria-describedby={fieldErrors.format ? "showtime-format-error" : undefined}
            onChange={(e) => handleSelectChange("format", e.target.value)}
          >
            {SHOWTIME_FORMAT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          {fieldErrors.format && (
            <p id="showtime-format-error" className="field-error" role="alert">
              {fieldErrors.format}
            </p>
          )}
        </div>

        <div className="filter-field">
          <label htmlFor="showtime-time-from">Từ giờ</label>
          <input
            id="showtime-time-from"
            name="timeFrom"
            type="time"
            value={draft.timeFrom}
            aria-invalid={Boolean(fieldErrors.timeFrom)}
            aria-describedby={fieldErrors.timeFrom ? "showtime-time-from-error" : undefined}
            onChange={(e) => {
              const nextDraft = { ...draft, timeFrom: e.target.value };
              setDraft(nextDraft);
              setDraftErrors(validateDraft(nextDraft));
            }}
          />
          {fieldErrors.timeFrom && (
            <p id="showtime-time-from-error" className="field-error" role="alert">
              {fieldErrors.timeFrom}
            </p>
          )}
        </div>

        <div className="filter-field">
          <label htmlFor="showtime-time-to">Đến giờ</label>
          <input
            id="showtime-time-to"
            name="timeTo"
            type="time"
            value={draft.timeTo}
            aria-invalid={Boolean(fieldErrors.timeTo)}
            aria-describedby={fieldErrors.timeTo ? "showtime-time-to-error" : undefined}
            onChange={(e) => {
              const nextDraft = { ...draft, timeTo: e.target.value };
              setDraft(nextDraft);
              setDraftErrors(validateDraft(nextDraft));
            }}
          />
          {fieldErrors.timeTo && (
            <p id="showtime-time-to-error" className="field-error" role="alert">
              {fieldErrors.timeTo}
            </p>
          )}
        </div>

        <div className="showtime-filter-footer">
          <div className="time-preset-group" role="group" aria-label="Chọn nhanh khung giờ">
            {SHOWTIME_TIME_PRESETS.map((preset) => {
              const isActive =
                draft.timeFrom === preset.timeFrom && draft.timeTo === preset.timeTo;
              return (
                <button
                  key={preset.id}
                  type="button"
                  className={`time-preset-btn${isActive ? " is-active" : ""}`}
                  aria-pressed={isActive}
                  onClick={() => handleTimePreset(preset)}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <div className="filter-submit-group">
            <Button type="submit">Áp dụng bộ lọc</Button>
            {hasActiveFilters && (
              <Button type="button" variant="outline" onClick={onReset}>
                Xóa bộ lọc
              </Button>
            )}
          </div>
        </div>
      </form>
    </section>
  );
}
