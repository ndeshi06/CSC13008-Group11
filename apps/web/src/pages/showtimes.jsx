import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router";
import { useQueries, useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Film,
  MapPin,
  RotateCcw,
  Ticket,
} from "lucide-react";
import { Button } from "../components/ui/button";
import { ShowtimeFilters } from "../components/showtimes/showtime-filters";
import {
  fetchAllCinemas,
  fetchAllMovies,
  fetchMovie,
  fetchShowtimeMovies,
  fetchShowtimes,
} from "../lib/api";
import {
  buildShowtimeSearchParams,
  mapApiFieldErrors,
  readShowtimeUrlState,
} from "../lib/showtime-query";
import {
  buildUpcomingVietnamDates,
  formatDateTabMeta,
  formatFallbackCinemaLabel,
  formatShowDateHeading,
  formatShowTimeRange,
  formatVnd,
  getVietnamDateKey,
} from "../lib/showtime-format";

const PAGE_SIZE = 20;

function groupShowtimesByVietnamDate(showtimes) {
  const groups = new Map();
  for (const showtime of showtimes) {
    const dateKey = getVietnamDateKey(showtime.startsAt);
    if (!groups.has(dateKey)) groups.set(dateKey, []);
    groups.get(dateKey).push(showtime);
  }
  return Array.from(groups.entries()).map(([dateKey, items]) => ({
    dateKey,
    heading: formatShowDateHeading(dateKey),
    items,
  }));
}

function ShowtimeCard({ showtime, movie, cinema, showtimesUrl }) {
  const movieTitle = movie?.title ?? "Phim đang cập nhật";
  const cinemaName = cinema?.name ?? formatFallbackCinemaLabel(showtime.cinemaId);
  const priceLabel = formatVnd(showtime.fromPrice);
  const bookingState = {
    fromShowtimes: showtimesUrl,
    showtimeMeta: {
      id: showtime.id,
      movieId: showtime.movieId,
      cinemaId: showtime.cinemaId,
      movieTitle,
      cinemaName,
      roomName: showtime.roomName,
      startsAt: showtime.startsAt,
      endsAt: showtime.endsAt,
      format: showtime.format,
    },
  };

  return (
    <article className="showtime-card">
      <div className="showtime-card-top">
        <div className="showtime-card-movie">
          <h3 className="showtime-movie-title">
            <Link to={`/movies/${showtime.movieId}`}>{movieTitle}</Link>
          </h3>
          {movie?.ageRating && (
            <span
              className="movie-age-pill"
              data-age={movie.ageRating}
              aria-label={`Phân loại độ tuổi ${movie.ageRating}`}
            >
              {movie.ageRating}
            </span>
          )}
        </div>
        <span className={`showtime-format-badge format-${showtime.format.toLowerCase()}`}>
          {showtime.format}
        </span>
      </div>

      <p className="showtime-venue">
        <MapPin size={14} aria-hidden="true" />
        <span>
          {cinemaName} · {showtime.roomName}
        </span>
      </p>

      <div className="showtime-time-row">
        <Clock size={16} aria-hidden="true" />
        <span className="showtime-clock">
          {formatShowTimeRange(showtime.startsAt, showtime.endsAt)}
        </span>
      </div>

      <div className="showtime-card-bottom">
        <div className="showtime-price">
          {priceLabel ? (
            <>
              <span className="showtime-price-label">Giá vé từ</span>
              <strong>{priceLabel}</strong>
            </>
          ) : (
            <span className="showtime-price-label">Giá đang cập nhật</span>
          )}
        </div>

        <Button asChild className="showtime-book-btn">
          <Link
            to={`/booking/${encodeURIComponent(showtime.id)}/seats`}
            state={bookingState}
            aria-label={`Chọn ghế suất ${formatShowTimeRange(showtime.startsAt, showtime.endsAt)} phim ${movieTitle}`}
          >
            <Ticket size={15} aria-hidden="true" /> Chọn ghế
          </Link>
        </Button>
      </div>
    </article>
  );
}

export function Component() {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [discoveredCinemaIds, setDiscoveredCinemaIds] = useState([]);
  const showtimesUrl = `${location.pathname}${location.search}`;
  const urlState = readShowtimeUrlState(searchParams);
  const { filters, errors: urlErrors, hasErrors: hasUrlErrors } = urlState;

  const queryParams = {
    movieId: filters.movieId || undefined,
    cinemaId: filters.cinemaId || undefined,
    date: filters.date || undefined,
    format: filters.format || undefined,
    timeFrom: filters.timeFrom || undefined,
    timeTo: filters.timeTo || undefined,
    page: filters.page,
    pageSize: PAGE_SIZE,
  };

  const showtimesQuery = useQuery({
    queryKey: ["showtimes", queryParams],
    queryFn: ({ signal }) => fetchShowtimes(queryParams, { signal }),
    enabled: !hasUrlErrors,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  const cinemasQuery = useQuery({
    queryKey: ["cinemas", "all"],
    queryFn: async ({ signal }) => {
      try {
        return await fetchAllCinemas({ signal });
      } catch (error) {
        if (error?.status === 404) return null;
        throw error;
      }
    },
    staleTime: 5 * 60_000,
  });

  const moviesCatalogQuery = useQuery({
    queryKey: ["movies", "all"],
    queryFn: ({ signal }) => fetchAllMovies({ signal }),
    staleTime: 5 * 60_000,
  });

  const showtimeMovieFilters = {
    cinemaId: filters.cinemaId || undefined,
    date: filters.date || undefined,
    format: filters.format || undefined,
    timeFrom: filters.timeFrom || undefined,
    timeTo: filters.timeTo || undefined,
  };
  const showtimeMoviesQuery = useQuery({
    queryKey: ["showtime-movies", showtimeMovieFilters],
    queryFn: ({ signal }) => fetchShowtimeMovies(showtimeMovieFilters, { signal }),
    enabled: !hasUrlErrors,
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  const showtimes = showtimesQuery.data?.data ?? [];
  const catalogMovies = moviesCatalogQuery.data ?? [];
  const catalogMoviesById = new Map(catalogMovies.map((movie) => [movie.id, movie]));

  // Derive unique movieIds missing from the catalog list so we reuse #14's ["movie", movieId] cache without duplicate requests.
  const unresolvedMovieIds = Array.from(
    new Set([
      ...(filters.movieId ? [filters.movieId] : []),
      ...showtimes.map((item) => item.movieId),
    ]),
  ).filter((movieId) => movieId && !catalogMoviesById.has(movieId));

  const extraMovieQueries = useQueries({
    queries: unresolvedMovieIds.map((movieId) => ({
      queryKey: ["movie", movieId],
      queryFn: ({ signal }) => fetchMovie(movieId, { signal }),
      staleTime: 5 * 60_000,
    })),
  });

  const moviesById = new Map(catalogMoviesById);
  unresolvedMovieIds.forEach((movieId, index) => {
    const movieData = extraMovieQueries[index]?.data;
    if (movieData) moviesById.set(movieId, movieData);
  });

  const cinemas = Array.isArray(cinemasQuery.data) ? cinemasQuery.data : null;
  const cinemasById = new Map((cinemas ?? []).map((cinema) => [cinema.id, cinema]));
  const cinemasUnavailable =
    cinemasQuery.data === null && !cinemasQuery.isPending && !cinemasQuery.isError;

  // Keep discovered cinema IDs across filter selections when GET /cinemas is unavailable.
  const incomingCinemaIds = showtimes.map((item) => item.cinemaId).filter(Boolean);
  const missingDiscovered = incomingCinemaIds.filter((id) => !discoveredCinemaIds.includes(id));
  if (missingDiscovered.length > 0) {
    setDiscoveredCinemaIds((prev) => Array.from(new Set([...prev, ...missingDiscovered])));
  }

  const selectedMovie = filters.movieId ? (moviesById.get(filters.movieId) ?? null) : null;
  const availableShowtimeMovies = useMemo(
    () => showtimeMoviesQuery.data?.data ?? [],
    [showtimeMoviesQuery.data?.data],
  );

  const pagination = showtimesQuery.data?.pagination ?? {
    page: filters.page,
    pageSize: PAGE_SIZE,
    total: 0,
  };
  const totalPages = Math.max(
    1,
    Math.ceil(pagination.total / (pagination.pageSize || PAGE_SIZE)),
  );
  const isOutOfRangePage =
    !hasUrlErrors &&
    !showtimesQuery.isPending &&
    !showtimesQuery.isError &&
    pagination.total > 0 &&
    filters.page > totalPages;

  useEffect(() => {
    if (!isOutOfRangePage) return;
    setSearchParams(buildShowtimeSearchParams({ ...filters, page: totalPages }), {
      replace: true,
    });
  }, [filters, isOutOfRangePage, setSearchParams, totalPages]);

  useEffect(() => {
    if (!filters.movieId || showtimeMoviesQuery.isPending || showtimeMoviesQuery.isError) return;
    if (availableShowtimeMovies.some((movie) => movie.id === filters.movieId)) return;
    setSearchParams(buildShowtimeSearchParams({ ...filters, movieId: "", page: 1 }), {
      replace: true,
    });
  }, [
    availableShowtimeMovies,
    filters,
    setSearchParams,
    showtimeMoviesQuery.isError,
    showtimeMoviesQuery.isPending,
  ]);

  function handleApplyFilters(nextFilters) {
    setSearchParams(buildShowtimeSearchParams(nextFilters));
  }

  function handleResetFilters() {
    setSearchParams(new URLSearchParams());
  }

  function handlePageChange(nextPage) {
    setSearchParams(buildShowtimeSearchParams({ ...filters, page: nextPage }));
  }

  const apiFieldErrors = mapApiFieldErrors(showtimesQuery.error?.details);
  const groupedShowtimes = groupShowtimesByVietnamDate(showtimes);
  const hasActiveFilters = Boolean(
    filters.movieId ||
      filters.cinemaId ||
      filters.date ||
      filters.format ||
      filters.timeFrom ||
      filters.timeTo,
  );

  return (
    <div className="container catalog-page">
      <div className="page-heading">
        <p className="eyebrow">CINEMA / LỊCH CHIẾU</p>
        <h1>Lịch chiếu</h1>
        <p>Chọn rạp, ngày chiếu, định dạng và khung giờ phù hợp để đặt chỗ ngay.</p>
      </div>

      {selectedMovie && (
        <div className="selected-movie-banner" role="region" aria-label="Phim đang lọc">
          <div className="selected-movie-info">
            <span className="eyebrow">ĐANG XEM LỊCH CHIẾU PHIM</span>
            <strong>{selectedMovie.title}</strong>
          </div>
          <div className="selected-movie-actions">
            <Link className="text-link" to={`/movies/${selectedMovie.id}`}>
              Xem chi tiết phim <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
        </div>
      )}

      <ShowtimeFilters
        appliedFilters={filters}
        urlErrors={urlErrors}
        apiFieldErrors={apiFieldErrors}
        movies={availableShowtimeMovies}
        moviesLoading={showtimeMoviesQuery.isPending && !hasUrlErrors}
        moviesError={showtimeMoviesQuery.isError}
        onRetryMovies={() => showtimeMoviesQuery.refetch()}
        cinemas={cinemas}
        discoveredCinemaIds={discoveredCinemaIds}
        cinemasUnavailable={cinemasUnavailable}
        cinemasError={cinemasQuery.isError}
        onRetryCinemas={() => cinemasQuery.refetch()}
        onApply={handleApplyFilters}
        onReset={handleResetFilters}
      />

      <div className="date-strip" role="group" aria-label="Chọn nhanh ngày chiếu">
        <button
          type="button"
          className={`date-strip-btn${!filters.date ? " is-active" : ""}`}
          aria-pressed={!filters.date}
          onClick={() => handleApplyFilters({ ...filters, date: "", page: 1 })}
        >
          <span className="date-strip-top">Tất cả</span>
          <strong className="date-strip-bottom">Mọi ngày</strong>
        </button>
        {buildUpcomingVietnamDates(7).map((dateKey) => {
          const meta = formatDateTabMeta(dateKey);
          const isActive = filters.date === dateKey;
          return (
            <button
              key={dateKey}
              type="button"
              className={`date-strip-btn${isActive ? " is-active" : ""}`}
              aria-pressed={isActive}
              onClick={() => handleApplyFilters({ ...filters, date: dateKey, page: 1 })}
            >
              <span className="date-strip-top">{meta.top}</span>
              <strong className="date-strip-bottom">{meta.bottom}</strong>
            </button>
          );
        })}
      </div>

      {hasUrlErrors ? (
        <section className="state-panel" role="alert">
          <span className="empty-icon">
            <AlertCircle size={28} aria-hidden="true" />
          </span>
          <h2>Bộ lọc trên đường dẫn chưa hợp lệ</h2>
          <p>
            Vui lòng kiểm tra lại các trường báo đỏ ở trên hoặc đặt lại bộ lọc để xem toàn bộ lịch chiếu.
          </p>
          <div className="state-actions">
            <Button type="button" onClick={handleResetFilters}>
              Đặt lại bộ lọc
            </Button>
          </div>
        </section>
      ) : showtimesQuery.isPending || isOutOfRangePage ? (
        <section aria-label="Đang tải lịch chiếu" role="status">
          <p className="sr-only">Đang tải danh sách suất chiếu...</p>
          <div className="showtime-grid">
            {Array.from({ length: 6 }).map((_, index) => (
              <div key={index} className="showtime-card showtime-card-skeleton" aria-hidden="true">
                <div className="skeleton-line title" />
                <div className="skeleton-line short" />
                <div className="skeleton-line" />
              </div>
            ))}
          </div>
        </section>
      ) : showtimesQuery.isError ? (
        <section className="state-panel" role="alert">
          <span className="empty-icon">
            <AlertCircle size={28} aria-hidden="true" />
          </span>
          <h2>Không thể tải lịch chiếu</h2>
          <p>{showtimesQuery.error?.message || "Đã xảy ra lỗi khi kết nối tới máy chủ."}</p>
          {showtimesQuery.error?.requestId && (
            <p className="muted">Mã tra cứu lỗi: {showtimesQuery.error.requestId}</p>
          )}
          <div className="state-actions">
            <Button type="button" onClick={() => showtimesQuery.refetch()}>
              <RotateCcw size={16} aria-hidden="true" /> Thử lại
            </Button>
            {hasActiveFilters && (
              <Button type="button" variant="outline" onClick={handleResetFilters}>
                Xóa bộ lọc
              </Button>
            )}
          </div>
        </section>
      ) : showtimes.length === 0 ? (
        <section className="state-panel" role="status">
          <span className="empty-icon">
            <CalendarDays size={28} aria-hidden="true" />
          </span>
          <h2>Không tìm thấy phim có suất chiếu phù hợp với bộ lọc hiện tại.</h2>
          <p>
            {hasActiveFilters
              ? "Thử đổi ngày chiếu, rạp, định dạng hoặc khung giờ để xem thêm suất chiếu."
              : "Hiện chưa có suất chiếu nào đang mở bán."}
          </p>
          <div className="state-actions">
            {hasActiveFilters && (
              <Button type="button" variant="outline" onClick={handleResetFilters}>
                Xem tất cả suất chiếu
              </Button>
            )}
            <Button asChild>
              <Link to="/movies">
                <Film size={16} aria-hidden="true" /> Khám phá phim <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </section>
      ) : (
        <>
          <div className="catalog-summary" aria-live="polite">
            <span>
              Hiển thị <strong>{showtimes.length}</strong> / <strong>{pagination.total}</strong> suất chiếu
            </span>
            {showtimesQuery.isFetching && <span className="muted">Đang cập nhật…</span>}
          </div>

          <div className="showtime-groups">
            {groupedShowtimes.map((group) => (
              <section
                key={group.dateKey || "unknown"}
                className="showtime-day-group"
                aria-label={`Suất chiếu ngày ${group.heading}`}
              >
                <h2 className="showtime-day-heading">
                  <CalendarDays size={18} aria-hidden="true" />
                  <span>{group.heading}</span>
                </h2>
                <div className="showtime-grid">
                  {group.items.map((showtime) => (
                    <ShowtimeCard
                      key={showtime.id}
                      showtime={showtime}
                      movie={moviesById.get(showtime.movieId) ?? null}
                      cinema={cinemasById.get(showtime.cinemaId) ?? null}
                      showtimesUrl={showtimesUrl}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>

          {totalPages > 1 && (
            <nav className="pagination-bar" aria-label="Phân trang lịch chiếu">
              <Button
                type="button"
                variant="outline"
                disabled={filters.page <= 1}
                onClick={() => handlePageChange(filters.page - 1)}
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
                onClick={() => handlePageChange(filters.page + 1)}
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
