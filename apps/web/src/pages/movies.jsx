import { useEffect, useId, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Film,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import { Button } from "../components/ui/button";
import { fetchMovies } from "../lib/api";
import { limitCodePoints, parsePositivePage } from "../lib/validation";
import {
  MOVIE_SORT_OPTIONS,
  MOVIE_STATUS_OPTIONS,
  formatDuration,
  formatReleaseDate,
  getMovieStatusLabel,
} from "../lib/movie-format";

const PAGE_SIZE = 12;
const ALLOWED_STATUSES = new Set(["now_showing", "coming_soon", "ended"]);
const ALLOWED_SORTS = new Set(["releaseDate", "title"]);

function readMovieFilters(searchParams) {
  const rawQuery = limitCodePoints((searchParams.get("q") ?? "").trim(), 100);
  const rawStatus = searchParams.get("status") ?? "";
  const rawSort = searchParams.get("sort") ?? "releaseDate";

  return {
    q: rawQuery,
    status: ALLOWED_STATUSES.has(rawStatus) ? rawStatus : "",
    sort: ALLOWED_SORTS.has(rawSort) ? rawSort : "releaseDate",
    page: parsePositivePage(searchParams.get("page") ?? "1"),
  };
}

function useDebouncedValue(value, delayMs = 300) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

function MoviePoster({ src, title }) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div className="movie-poster-fallback" role="img" aria-label={`Poster phim ${title}`}>
        <Film size={32} aria-hidden="true" />
        <span>Chưa có ảnh poster</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={`Poster phim ${title}`}
      width={600}
      height={900}
      className="movie-poster-img"
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}

function MovieCard({ movie, catalogUrl }) {
  const detailState = { fromCatalog: catalogUrl };
  const isEnded = movie.status === "ended";

  return (
    <article className="movie-card">
      <Link
        to={`/movies/${movie.id}`}
        state={detailState}
        className="movie-card-poster-link"
        tabIndex={-1}
        aria-hidden="true"
      >
        <div className="movie-poster-frame">
          <MoviePoster src={movie.posterUrl} title={movie.title} />
          <span
            className="movie-age-badge"
            data-age={movie.ageRating}
            aria-label={`Phân loại độ tuổi ${movie.ageRating}`}
          >
            {movie.ageRating}
          </span>
        </div>
      </Link>

      <div className="movie-card-body">
        <div className="movie-meta-row">
          <span className={`movie-status-pill status-${movie.status}`}>
            {getMovieStatusLabel(movie.status)}
          </span>
          <span className="movie-duration">
            <Clock size={13} aria-hidden="true" />
            {formatDuration(movie.durationMinutes)}
          </span>
        </div>

        <h2 className="movie-card-title">
          <Link to={`/movies/${movie.id}`} state={detailState}>
            {movie.title}
          </Link>
        </h2>

        {movie.genres?.length > 0 && (
          <p className="movie-genres">{movie.genres.join(" · ")}</p>
        )}

        <p className="movie-release">
          Khởi chiếu: {formatReleaseDate(movie.releaseDate)}
        </p>

        <div className={`movie-card-actions${isEnded ? " is-single" : ""}`}>
          <Button asChild variant="outline" className="movie-card-btn">
            <Link
              to={`/movies/${movie.id}`}
              state={detailState}
              aria-label={`Xem chi tiết phim ${movie.title}`}
            >
              Chi tiết <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </Button>
          {!isEnded && (
            <Button asChild className="movie-card-btn">
              <Link
                to={`/showtimes?movieId=${encodeURIComponent(movie.id)}`}
                aria-label={`Xem lịch chiếu phim ${movie.title}`}
              >
                <CalendarDays size={15} aria-hidden="true" /> Lịch chiếu
              </Link>
            </Button>
          )}
        </div>
      </div>
    </article>
  );
}

export function Component() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = readMovieFilters(searchParams);
  const [searchInput, setSearchInput] = useState(filters.q);
  const [syncedQuery, setSyncedQuery] = useState(filters.q);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [activeSuggestionIndex, setActiveSuggestionIndex] = useState(-1);
  const suggestionsId = useId();
  const catalogUrl = `${location.pathname}${location.search}`;

  if (filters.q !== syncedQuery) {
    setSyncedQuery(filters.q);
    setSearchInput(filters.q);
  }

  const trimmedInput = limitCodePoints(searchInput.trim(), 100);
  const debouncedInput = useDebouncedValue(trimmedInput, 300);
  const isDebounceSettled = debouncedInput === trimmedInput;

  const queryParams = {
    q: filters.q || undefined,
    status: filters.status || undefined,
    sort: filters.sort,
    page: filters.page,
    pageSize: PAGE_SIZE,
  };

  const { data, isPending, isError, error, refetch, isFetching } = useQuery({
    queryKey: ["movies", queryParams],
    queryFn: ({ signal }) => fetchMovies(queryParams, { signal }),
  });

  const autocompleteParams = {
    q: debouncedInput,
    status: filters.status || undefined,
    page: 1,
    pageSize: 5,
  };

  const autocompleteQuery = useQuery({
    queryKey: ["movies-autocomplete", autocompleteParams],
    queryFn: ({ signal }) => fetchMovies(autocompleteParams, { signal }),
    enabled: suggestionsOpen && isDebounceSettled && debouncedInput.length >= 2,
  });

  const suggestions = isDebounceSettled ? (autocompleteQuery.data?.data ?? []) : [];
  const showSuggestions =
    suggestionsOpen &&
    isDebounceSettled &&
    debouncedInput.length >= 2 &&
    (autocompleteQuery.isFetching || suggestions.length > 0);
  const clampedActiveIndex =
    showSuggestions && activeSuggestionIndex >= 0 && activeSuggestionIndex < suggestions.length
      ? activeSuggestionIndex
      : -1;
  const activeSuggestion = clampedActiveIndex >= 0 ? suggestions[clampedActiveIndex] : null;
  const activeOptionId = activeSuggestion
    ? `${suggestionsId}-option-${activeSuggestion.id}`
    : undefined;

  function updateUrlParams(updates) {
    const next = new URLSearchParams(searchParams);
    for (const [key, value] of Object.entries(updates)) {
      if (value === undefined || value === null || value === "" || (key === "page" && value <= 1) || (key === "sort" && value === "releaseDate")) {
        next.delete(key);
      } else {
        next.set(key, String(value));
      }
    }
    setSearchParams(next);
  }

  function selectSuggestion(movie) {
    setSuggestionsOpen(false);
    setActiveSuggestionIndex(-1);
    navigate(`/movies/${movie.id}`, { state: { fromCatalog: catalogUrl } });
  }

  function handleSearchSubmit(event) {
    event.preventDefault();
    setSuggestionsOpen(false);
    setActiveSuggestionIndex(-1);
    updateUrlParams({ q: limitCodePoints(searchInput.trim(), 100), page: 1 });
  }

  function handleResetFilters() {
    setSearchInput("");
    setSuggestionsOpen(false);
    setActiveSuggestionIndex(-1);
    setSearchParams(new URLSearchParams());
  }

  const movies = data?.data ?? [];
  const pagination = data?.pagination ?? {
    page: filters.page,
    pageSize: PAGE_SIZE,
    total: 0,
  };
  const totalPages = Math.max(1, Math.ceil(pagination.total / (pagination.pageSize || PAGE_SIZE)));
  const isOutOfRangePage = !isPending && !isError && pagination.total > 0 && filters.page > totalPages;
  const hasActiveFilters = Boolean(filters.q || filters.status || filters.sort !== "releaseDate");

  useEffect(() => {
    if (!isOutOfRangePage) return;
    const next = new URLSearchParams(searchParams);
    if (totalPages <= 1) {
      next.delete("page");
    } else {
      next.set("page", String(totalPages));
    }
    setSearchParams(next, { replace: true });
  }, [isOutOfRangePage, searchParams, setSearchParams, totalPages]);

  return (
    <div className="container catalog-page">
      <div className="page-heading">
        <p className="eyebrow">CINEMA / PHIM</p>
        <h1>Khám phá phim</h1>
        <p>Tìm bộ phim yêu thích, lọc theo trạng thái chiếu và chọn ngay suất chiếu phù hợp.</p>
      </div>

      <section className="filter-bar" aria-label="Tìm kiếm và lọc phim">
        <form className="filter-form" onSubmit={handleSearchSubmit} role="search">
          <div className="filter-field filter-field-search">
            <label htmlFor="movie-search">Tìm theo tên phim</label>
            <div
              className="search-input-wrap"
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget)) {
                  setSuggestionsOpen(false);
                  setActiveSuggestionIndex(-1);
                }
              }}
            >
              <Search size={16} className="search-input-icon" aria-hidden="true" />
              <input
                id="movie-search"
                name="q"
                type="search"
                role="combobox"
                aria-autocomplete="list"
                aria-expanded={showSuggestions}
                aria-controls={suggestionsId}
                aria-activedescendant={activeOptionId}
                autoComplete="off"
                value={searchInput}
                onFocus={() => setSuggestionsOpen(true)}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  setSuggestionsOpen(true);
                  setActiveSuggestionIndex(-1);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    setSuggestionsOpen(false);
                    setActiveSuggestionIndex(-1);
                    return;
                  }
                  if (!showSuggestions || suggestions.length === 0) return;
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setActiveSuggestionIndex((prev) =>
                      prev < suggestions.length - 1 ? prev + 1 : 0,
                    );
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setActiveSuggestionIndex((prev) =>
                      prev > 0 ? prev - 1 : suggestions.length - 1,
                    );
                  } else if (e.key === "Enter" && activeSuggestion) {
                    e.preventDefault();
                    selectSuggestion(activeSuggestion);
                  }
                }}
                placeholder="Nhập tên phim, ví dụ: Chuyến tàu đêm..."
                maxLength={100}
              />
              {searchInput && (
                <button
                  type="button"
                  className="search-clear-btn"
                  aria-label="Xóa từ khóa tìm kiếm"
                  onClick={() => {
                    setSearchInput("");
                    setSuggestionsOpen(false);
                    setActiveSuggestionIndex(-1);
                    if (filters.q) updateUrlParams({ q: "", page: 1 });
                  }}
                >
                  <X size={15} aria-hidden="true" />
                </button>
              )}
              {showSuggestions && (
                <ul
                  id={suggestionsId}
                  className="search-suggestions"
                  role="listbox"
                  aria-label="Gợi ý phim"
                >
                  {autocompleteQuery.isFetching && suggestions.length === 0 ? (
                    <li className="search-suggestion-status">Đang tìm gợi ý…</li>
                  ) : (
                    suggestions.map((movie, index) => {
                      const isActive = index === clampedActiveIndex;
                      return (
                        <li
                          key={movie.id}
                          id={`${suggestionsId}-option-${movie.id}`}
                          role="option"
                          aria-selected={isActive}
                          className={`search-suggestion-item${isActive ? " is-active" : ""}`}
                          onMouseEnter={() => setActiveSuggestionIndex(index)}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => selectSuggestion(movie)}
                        >
                          <span className="suggestion-title">{movie.title}</span>
                          <span className="suggestion-meta">
                            {movie.ageRating} · {getMovieStatusLabel(movie.status)}
                          </span>
                        </li>
                      );
                    })
                  )}
                </ul>
              )}
            </div>
          </div>

          <div className="filter-field">
            <label htmlFor="movie-status">Trạng thái</label>
            <select
              id="movie-status"
              name="status"
              value={filters.status}
              onChange={(e) => updateUrlParams({ status: e.target.value, page: 1 })}
            >
              {MOVIE_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="filter-field">
            <label htmlFor="movie-sort">Sắp xếp</label>
            <select
              id="movie-sort"
              name="sort"
              value={filters.sort}
              onChange={(e) => updateUrlParams({ sort: e.target.value, page: 1 })}
            >
              {MOVIE_SORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="filter-submit-group">
            <Button type="submit">Tìm kiếm</Button>
            {hasActiveFilters && (
              <Button type="button" variant="outline" onClick={handleResetFilters}>
                Đặt lại
              </Button>
            )}
          </div>
        </form>
      </section>

      {isPending || isOutOfRangePage ? (
        <section aria-label="Đang tải danh sách phim" role="status">
          <p className="sr-only">Đang tải danh sách phim...</p>
          <div className="movie-grid">
            {Array.from({ length: 6 }).map((_, index) => (
              <div key={index} className="movie-card movie-card-skeleton" aria-hidden="true">
                <div className="skeleton-poster" />
                <div className="movie-card-body">
                  <div className="skeleton-line short" />
                  <div className="skeleton-line title" />
                  <div className="skeleton-line" />
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : isError ? (
        <section className="state-panel" role="alert">
          <span className="empty-icon">
            <AlertCircle size={28} aria-hidden="true" />
          </span>
          <h2>Không thể tải danh sách phim</h2>
          <p>{error?.message || "Đã xảy ra lỗi khi kết nối tới máy chủ."}</p>
          {error?.requestId && (
            <p className="muted">Mã tra cứu lỗi: {error.requestId}</p>
          )}
          <div className="state-actions">
            <Button type="button" onClick={() => refetch()}>
              <RotateCcw size={16} aria-hidden="true" /> Thử lại
            </Button>
          </div>
        </section>
      ) : movies.length === 0 ? (
        <section className="state-panel" role="status">
          <span className="empty-icon">
            <Film size={28} aria-hidden="true" />
          </span>
          <h2>Không tìm thấy bộ phim phù hợp</h2>
          <p>
            {filters.q || filters.status
              ? "Thử đổi từ khóa hoặc xóa bộ lọc hiện tại để xem thêm phim."
              : "Hiện chưa có bộ phim nào trong danh mục."}
          </p>
          {hasActiveFilters && (
            <div className="state-actions">
              <Button type="button" variant="outline" onClick={handleResetFilters}>
                Xem tất cả phim
              </Button>
            </div>
          )}
        </section>
      ) : (
        <>
          <div className="catalog-summary" aria-live="polite">
            <span>
              Hiển thị <strong>{movies.length}</strong> / <strong>{pagination.total}</strong> phim
              {filters.q ? ` cho “${filters.q}”` : ""}
            </span>
            {isFetching && <span className="muted">Đang cập nhật…</span>}
          </div>

          <section aria-label="Danh sách phim" className="movie-grid">
            {movies.map((movie) => (
              <MovieCard key={movie.id} movie={movie} catalogUrl={catalogUrl} />
            ))}
          </section>

          {totalPages > 1 && (
            <nav className="pagination-bar" aria-label="Phân trang danh sách phim">
              <Button
                type="button"
                variant="outline"
                disabled={filters.page <= 1}
                onClick={() => updateUrlParams({ page: filters.page - 1 })}
              >
                <ChevronLeft size={16} aria-hidden="true" /> Trang trước
              </Button>
              <span className="pagination-info" aria-current="page">
                Trang {filters.page} / {totalPages}
              </span>
              <Button
                type="button"
                variant="outline"
                disabled={filters.page >= totalPages}
                onClick={() => updateUrlParams({ page: filters.page + 1 })}
              >
                Trang sau <ChevronRight size={16} aria-hidden="true" />
              </Button>
            </nav>
          )}
        </>
      )}
    </div>
  );
}
