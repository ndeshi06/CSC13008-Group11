import { useEffect, useId, useMemo, useState } from "react";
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
  Ticket,
  X,
} from "lucide-react";
import { Button } from "../components/ui/button";
import { FeaturedMoviesCarousel } from "../components/movies/featured-movies-carousel";
import { MoviePosterArt } from "../components/movies/movie-poster";
import { fetchAllMovies, fetchGenres, fetchMovies, fetchShowtimes } from "../lib/api";
import { isLocalDate, limitCodePoints, parsePositivePage } from "../lib/validation";
import {
  MOVIE_STATUS_OPTIONS,
  filterCustomerMovies,
  formatDuration,
  formatReleaseDate,
  getMovieStatusLabel,
} from "../lib/movie-format";

const PAGE_SIZE = 12;
const ALLOWED_STATUSES = new Set(["now_showing", "coming_soon"]);

function readMovieFilters(searchParams) {
  const rawQuery = limitCodePoints((searchParams.get("q") ?? "").trim(), 100);
  const rawStatus = searchParams.get("status") ?? "";
  const rawGenre = limitCodePoints((searchParams.get("genre") ?? "").trim(), 100);
  const rawDate = (searchParams.get("date") ?? "").trim();

  return {
    q: rawQuery,
    status: ALLOWED_STATUSES.has(rawStatus) ? rawStatus : "",
    genre: rawGenre,
    date: isLocalDate(rawDate) ? rawDate : "",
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

function MovieCard({ movie, catalogUrl, selectedDate }) {
  const detailState = { fromCatalog: catalogUrl };
  const isEnded = movie.status === "ended";
  const showtimesHref = selectedDate
    ? `/showtimes?movieId=${encodeURIComponent(movie.id)}&date=${encodeURIComponent(selectedDate)}`
    : `/showtimes?movieId=${encodeURIComponent(movie.id)}`;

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
          <MoviePosterArt
            src={movie.posterUrl}
            title={movie.title}
            genres={movie.genres}
          />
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
          <Button asChild variant="outline" size="sm" className="movie-card-btn">
            <Link
              to={`/movies/${movie.id}`}
              state={detailState}
              aria-label={`Xem chi tiết phim ${movie.title}`}
            >
              Chi tiết <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </Button>
          {!isEnded && (
            <Button asChild size="sm" className="movie-card-btn">
              <Link
                to={showtimesHref}
                aria-label={`Xem lịch chiếu phim ${movie.title}`}
              >
                <Ticket size={14} aria-hidden="true" /> Đặt vé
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
    genre: filters.genre || undefined,
    sort: "releaseDate",
    page: filters.page,
    pageSize: PAGE_SIZE,
  };

  const hasDateFilter = Boolean(filters.date);

  const genresQuery = useQuery({
    queryKey: ["public-genres"],
    queryFn: ({ signal }) => fetchGenres({ page: 1, pageSize: 50 }, { signal }),
    staleTime: 5 * 60_000,
    retry: false,
  });

  const { data, isPending, isError, error, refetch, isFetching } = useQuery({
    queryKey: ["movies", queryParams],
    queryFn: ({ signal }) => fetchMovies(queryParams, { signal }),
    enabled: !hasDateFilter,
  });

  // When filtering by screening date, load the full movie catalog so movies on page 2+ are not dropped.
  const allMoviesForDateQuery = useQuery({
    queryKey: ["movies", "all"],
    queryFn: ({ signal }) => fetchAllMovies({ signal }),
    enabled: hasDateFilter,
    staleTime: 5 * 60_000,
  });

  // Fetch showtimes on the selected date to find screening movie IDs.
  const dateShowtimesQuery = useQuery({
    queryKey: ["showtimes", "movies-by-date", filters.date],
    queryFn: ({ signal }) =>
      fetchShowtimes({ date: filters.date, page: 1, pageSize: 100 }, { signal }),
    enabled: hasDateFilter,
    staleTime: 60_000,
    retry: false,
  });

  const autocompleteParams = {
    q: debouncedInput,
    status: filters.status || undefined,
    genre: filters.genre || undefined,
    page: 1,
    pageSize: 5,
  };

  const autocompleteQuery = useQuery({
    queryKey: ["movies-autocomplete", autocompleteParams],
    queryFn: ({ signal }) => fetchMovies(autocompleteParams, { signal }),
    enabled: suggestionsOpen && isDebounceSettled && debouncedInput.length >= 2,
  });

  const suggestions = useMemo(() => {
    if (!isDebounceSettled) return [];
    return filterCustomerMovies(autocompleteQuery.data?.data ?? [], { days: 7 });
  }, [autocompleteQuery.data, isDebounceSettled]);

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
      if (value === undefined || value === null || value === "" || (key === "page" && value <= 1)) {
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

  const rawMovies = useMemo(() => {
    if (!hasDateFilter) return data?.data ?? [];
    const normalizedQ = filters.q.toLocaleLowerCase("vi");
    const normalizedGenre = filters.genre.toLocaleLowerCase("vi");
    return (allMoviesForDateQuery.data ?? []).filter((movie) => {
      if (filters.status && movie.status !== filters.status) return false;
      if (
        normalizedGenre &&
        !(movie.genres ?? []).some((g) => g.toLocaleLowerCase("vi") === normalizedGenre)
      ) {
        return false;
      }
      if (normalizedQ && !(movie.title ?? "").toLocaleLowerCase("vi").includes(normalizedQ)) {
        return false;
      }
      return true;
    });
  }, [hasDateFilter, data, allMoviesForDateQuery.data, filters.q, filters.status, filters.genre]);

  const genreOptions = useMemo(() => {
    const names = new Set((genresQuery.data?.data ?? []).map((g) => g.name).filter(Boolean));
    for (const movie of rawMovies) {
      for (const g of movie.genres ?? []) {
        if (g) names.add(g);
      }
    }
    if (filters.genre) names.add(filters.genre);
    return Array.from(names).sort((a, b) => a.localeCompare(b, "vi"));
  }, [genresQuery.data, rawMovies, filters.genre]);

  const customerMovies = useMemo(
    () => filterCustomerMovies(rawMovies, { days: 7 }),
    [rawMovies],
  );

  const screeningMovieIdsOnDate = useMemo(() => {
    if (!hasDateFilter || !dateShowtimesQuery.data?.data) return null;
    return new Set(dateShowtimesQuery.data.data.map((st) => st.movieId));
  }, [hasDateFilter, dateShowtimesQuery.data]);

  const visibleMovies = useMemo(() => {
    if (!hasDateFilter) return customerMovies;
    if (!screeningMovieIdsOnDate) return [];
    return customerMovies.filter((movie) => screeningMovieIdsOnDate.has(movie.id));
  }, [customerMovies, hasDateFilter, screeningMovieIdsOnDate]);

  const featuredMovies = useMemo(() => {
    const nowShowing = customerMovies.filter((m) => m.status === "now_showing");
    const comingSoon = customerMovies.filter((m) => m.status === "coming_soon");
    return [...nowShowing, ...comingSoon].slice(0, 6);
  }, [customerMovies]);

  const pagination = data?.pagination ?? {
    page: filters.page,
    pageSize: PAGE_SIZE,
    total: 0,
  };
  const totalPages = Math.max(1, Math.ceil(pagination.total / (pagination.pageSize || PAGE_SIZE)));
  const isOutOfRangePage =
    !hasDateFilter && !isPending && !isError && pagination.total > 0 && filters.page > totalPages;
  const hasActiveFilters = Boolean(filters.q || filters.status || filters.genre || filters.date);
  const isLoadingResults = hasDateFilter
    ? allMoviesForDateQuery.isPending || dateShowtimesQuery.isPending
    : isPending || isOutOfRangePage;
  const effectiveIsError = hasDateFilter
    ? allMoviesForDateQuery.isError || dateShowtimesQuery.isError
    : isError;
  const effectiveError = hasDateFilter
    ? allMoviesForDateQuery.error || dateShowtimesQuery.error
    : error;
  const effectiveIsFetching = hasDateFilter
    ? allMoviesForDateQuery.isFetching || dateShowtimesQuery.isFetching
    : isFetching;
  const handleRetry = () => {
    if (hasDateFilter) {
      allMoviesForDateQuery.refetch();
      dateShowtimesQuery.refetch();
    } else {
      refetch();
    }
  };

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

  const showFeaturedCarousel =
    !isLoadingResults &&
    !isError &&
    !hasActiveFilters &&
    filters.page === 1 &&
    featuredMovies.length > 0;

  return (
    <div className="container catalog-page">
      <div className="page-heading">
        <p className="eyebrow">CINEMA / PHIM</p>
        <h1>Khám phá phim</h1>
        <p>Tìm nhanh theo tên phim hoặc ngày chiếu — chỉ hiển thị phim đang chiếu và sắp chiếu trong 7 ngày tới.</p>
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
            <label htmlFor="movie-date">Ngày chiếu</label>
            <input
              id="movie-date"
              name="date"
              type="date"
              value={filters.date}
              onChange={(e) => updateUrlParams({ date: e.target.value, page: 1 })}
            />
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

          {genreOptions.length > 0 && (
            <div className="filter-field">
              <label htmlFor="movie-genre">Thể loại</label>
              <select
                id="movie-genre"
                name="genre"
                value={filters.genre}
                onChange={(e) => updateUrlParams({ genre: e.target.value, page: 1 })}
              >
                <option value="">Tất cả thể loại</option>
                {genreOptions.map((genreName) => (
                  <option key={genreName} value={genreName}>
                    {genreName}
                  </option>
                ))}
              </select>
            </div>
          )}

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

      {showFeaturedCarousel && (
        <FeaturedMoviesCarousel movies={featuredMovies} heading="Phim nổi bật" />
      )}

      {isLoadingResults ? (
        <section aria-label="Đang tải danh sách phim" role="status">
          <p className="sr-only">Đang tải danh sách phim...</p>
          <div className="movie-grid">
            {Array.from({ length: 8 }).map((_, index) => (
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
      ) : effectiveIsError ? (
        <section className="state-panel" role="alert">
          <span className="empty-icon">
            <AlertCircle size={28} aria-hidden="true" />
          </span>
          <h2>Không thể tải danh sách phim</h2>
          <p>{effectiveError?.message || "Đã xảy ra lỗi khi kết nối tới máy chủ."}</p>
          {effectiveError?.requestId && (
            <p className="muted">Mã tra cứu lỗi: {effectiveError.requestId}</p>
          )}
          <div className="state-actions">
            <Button type="button" onClick={handleRetry}>
              <RotateCcw size={16} aria-hidden="true" /> Thử lại
            </Button>
          </div>
        </section>
      ) : visibleMovies.length === 0 ? (
        <section className="state-panel" role="status">
          <span className="empty-icon">
            <Film size={28} aria-hidden="true" />
          </span>
          <h2>Không tìm thấy bộ phim phù hợp</h2>
          <p>
            {filters.date
              ? `Chưa có phim nào có suất chiếu mở bán vào ngày ${formatReleaseDate(filters.date)}.`
              : hasActiveFilters
                ? "Thử thay đổi từ khóa tìm kiếm hoặc đặt lại bộ lọc để xem các phim đang chiếu."
                : "Hiện chưa có phim đang chiếu hoặc sắp chiếu trong 7 ngày tới."}
          </p>
          {hasActiveFilters && (
            <div className="state-actions">
              <Button type="button" variant="outline" onClick={handleResetFilters}>
                Xem tất cả phim đang chiếu
              </Button>
            </div>
          )}
        </section>
      ) : (
        <>
          <div className="movies-list-header">
            <h2 className="cinema-heading-bar">
              {filters.date
                ? `Phim có suất chiếu ngày ${formatReleaseDate(filters.date)}`
                : filters.status === "coming_soon"
                  ? "Phim sắp chiếu trong 7 ngày tới"
                  : "Phim hay đang chiếu"}
            </h2>
            <div className="catalog-summary" aria-live="polite">
              <span>
                Hiển thị <strong>{visibleMovies.length}</strong> phim
              </span>
              {effectiveIsFetching && <span className="muted">Đang cập nhật…</span>}
            </div>
          </div>

          <section className="movie-grid" aria-label="Danh sách phim">
            {visibleMovies.map((movie) => (
              <MovieCard
                key={movie.id}
                movie={movie}
                catalogUrl={catalogUrl}
                selectedDate={filters.date}
              />
            ))}
          </section>

          {!filters.date && totalPages > 1 && (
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
