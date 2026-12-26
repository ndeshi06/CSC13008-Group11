import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowLeft,
  CalendarDays,
  Clock,
  MapPin,
  MessageSquare,
  RotateCcw,
  Star,
} from "lucide-react";
import { Button } from "../components/ui/button";
import { MoviePosterArt } from "../components/movies/movie-poster";
import { fetchAllCinemas, fetchMovie, fetchShowtimes } from "../lib/api";
import { isUuid } from "../lib/validation";
import {
  formatDuration,
  formatReleaseDate,
  getAgeRatingDescription,
  getMovieStatusLabel,
} from "../lib/movie-format";
import {
  formatDateTabMeta,
  formatFallbackCinemaLabel,
  formatShowTime,
  formatShowTimeRange,
  formatVnd,
  getVietnamDateKey,
} from "../lib/showtime-format";

const RATING_BUCKETS = ["9-10", "7-8", "5-6", "3-4", "1-2"];

export function Component() {
  const { movieId = "" } = useParams();
  const location = useLocation();
  const [selectedDate, setSelectedDate] = useState("");
  const fromCatalog =
    typeof location.state?.fromCatalog === "string" &&
    location.state.fromCatalog.startsWith("/movies")
      ? location.state.fromCatalog
      : "/movies";
  const validMovieId = isUuid(movieId);

  const { data: movie, isPending, isError, error, refetch } = useQuery({
    queryKey: ["movie", movieId],
    queryFn: ({ signal }) => fetchMovie(movieId, { signal }),
    enabled: validMovieId,
  });

  const showtimesQuery = useQuery({
    queryKey: ["showtimes", "movie-detail", movieId],
    queryFn: ({ signal }) => fetchShowtimes({ movieId, page: 1, pageSize: 50 }, { signal }),
    enabled: validMovieId && Boolean(movie) && movie.status !== "ended",
    staleTime: 60_000,
    retry: false,
  });

  const cinemasQuery = useQuery({
    queryKey: ["cinemas", "all"],
    queryFn: async ({ signal }) => {
      try {
        return await fetchAllCinemas({ signal });
      } catch (err) {
        if (err?.status === 404) return [];
        throw err;
      }
    },
    enabled: validMovieId && Boolean(movie) && movie.status !== "ended",
    staleTime: 5 * 60_000,
    retry: false,
  });

  const movieShowtimes = useMemo(
    () => showtimesQuery.data?.data ?? [],
    [showtimesQuery.data],
  );
  const cinemas = useMemo(
    () => (Array.isArray(cinemasQuery.data) ? cinemasQuery.data : []),
    [cinemasQuery.data],
  );
  const cinemasById = useMemo(
    () => new Map(cinemas.map((cinema) => [cinema.id, cinema])),
    [cinemas],
  );

  const availableDates = useMemo(() => {
    const keys = [];
    const seen = new Set();
    for (const st of movieShowtimes) {
      const key = getVietnamDateKey(st.startsAt);
      if (key && !seen.has(key)) {
        seen.add(key);
        keys.push(key);
      }
    }
    return keys.sort();
  }, [movieShowtimes]);

  const effectiveDate =
    selectedDate && availableDates.includes(selectedDate) ? selectedDate : "";

  const cinemaGroups = useMemo(() => {
    const filtered = effectiveDate
      ? movieShowtimes.filter((st) => getVietnamDateKey(st.startsAt) === effectiveDate)
      : movieShowtimes;

    const byCinema = new Map();
    for (const st of filtered) {
      if (!byCinema.has(st.cinemaId)) {
        byCinema.set(st.cinemaId, {
          cinemaId: st.cinemaId,
          cinema: cinemasById.get(st.cinemaId) ?? null,
          byFormat: new Map(),
        });
      }
      const entry = byCinema.get(st.cinemaId);
      const formatKey = st.format || "2D";
      if (!entry.byFormat.has(formatKey)) entry.byFormat.set(formatKey, []);
      entry.byFormat.get(formatKey).push(st);
    }

    return Array.from(byCinema.values()).map((entry) => ({
      ...entry,
      formats: Array.from(entry.byFormat.entries()).map(([format, items]) => ({
        format,
        items,
      })),
    }));
  }, [movieShowtimes, effectiveDate, cinemasById]);

  useEffect(() => {
    if (location.hash !== "#movie-showtimes" || !movie) return;
    const target = document.getElementById("movie-showtimes");
    if (target) {
      requestAnimationFrame(() => {
        target.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  }, [location.hash, movie]);

  if (!validMovieId) {
    return (
      <div className="container catalog-page">
        <Link className="back-link" to={fromCatalog}>
          <ArrowLeft size={16} aria-hidden="true" /> Quay lại danh sách phim
        </Link>
        <section className="state-panel" role="alert">
          <span className="empty-icon">
            <AlertCircle size={28} aria-hidden="true" />
          </span>
          <h1>Đường dẫn phim không hợp lệ</h1>
          <p>Mã phim trong địa chỉ không đúng định dạng. Vui lòng chọn lại từ danh sách phim.</p>
          <div className="state-actions">
            <Button asChild>
              <Link to={fromCatalog}>Về danh sách phim</Link>
            </Button>
          </div>
        </section>
      </div>
    );
  }

  if (isPending) {
    return (
      <div className="container catalog-page" role="status" aria-label="Đang tải thông tin phim">
        <Link className="back-link" to={fromCatalog}>
          <ArrowLeft size={16} aria-hidden="true" /> Quay lại danh sách phim
        </Link>
        <div className="movie-detail-layout movie-detail-skeleton" aria-hidden="true">
          <div className="skeleton-poster" />
          <div className="movie-detail-copy">
            <div className="skeleton-line short" />
            <div className="skeleton-line title" />
            <div className="skeleton-line" />
            <div className="skeleton-line" />
          </div>
        </div>
        <p className="sr-only">Đang tải chi tiết phim...</p>
      </div>
    );
  }

  if (isError || !movie) {
    const isNotFound = error?.status === 404;
    const isBadRequest = error?.status === 400;
    const canRetry = !isNotFound && !isBadRequest;
    const heading = isBadRequest
      ? "Đường dẫn phim không hợp lệ"
      : isNotFound
        ? "Không tìm thấy phim"
        : "Không thể tải chi tiết phim";
    const description = isBadRequest
      ? "Mã phim trong địa chỉ không đúng định dạng."
      : isNotFound
        ? "Bộ phim này không tồn tại hoặc đã bị gỡ khỏi danh mục."
        : error?.message || "Đã xảy ra lỗi khi kết nối tới máy chủ.";

    return (
      <div className="container catalog-page">
        <Link className="back-link" to={fromCatalog}>
          <ArrowLeft size={16} aria-hidden="true" /> Quay lại danh sách phim
        </Link>
        <section className="state-panel" role="alert">
          <span className="empty-icon">
            <AlertCircle size={28} aria-hidden="true" />
          </span>
          <h1>{heading}</h1>
          <p>{description}</p>
          {error?.requestId && <p className="muted">Mã tra cứu lỗi: {error.requestId}</p>}
          <div className="state-actions">
            {canRetry && (
              <Button type="button" onClick={() => refetch()}>
                <RotateCcw size={16} aria-hidden="true" /> Thử lại
              </Button>
            )}
            <Button asChild variant={canRetry ? "outline" : "default"}>
              <Link to={fromCatalog}>Về danh sách phim</Link>
            </Button>
          </div>
        </section>
      </div>
    );
  }

  const isEnded = movie.status === "ended";
  const detailShowtimesUrl = `/showtimes?movieId=${encodeURIComponent(movie.id)}`;
  const trailerUrl = movie.trailerUrl ?? "";
  const trailer = URL.canParse(trailerUrl) ? new URL(trailerUrl) : null;

  return (
    <div className="container catalog-page movie-detail-page">
      <Link className="back-link" to={fromCatalog}>
        <ArrowLeft size={16} aria-hidden="true" /> Quay lại danh sách phim
      </Link>

      {/* Main MoMo-inspired Movie Header Card (with inline synopsis to balance poster height on desktop) */}
      <article className="movie-detail-layout">
        <div className="movie-detail-poster">
          <MoviePosterArt
            src={movie.posterUrl}
            title={movie.title}
            genres={movie.genres}
            className="movie-detail-poster-img"
            loading="eager"
          />
        </div>

        <div className="movie-detail-copy">
          <div className="movie-meta-row">
            <span className={`movie-status-pill status-${movie.status}`}>
              {getMovieStatusLabel(movie.status)}
            </span>
          </div>

          <h1>{movie.title}</h1>

          {movie.genres?.length > 0 && (
            <p className="movie-detail-genres-line">{movie.genres.join(", ")}</p>
          )}

          <div className="movie-age-explain-row">
            <span
              className="movie-age-pill"
              data-age={movie.ageRating}
              title={getAgeRatingDescription(movie.ageRating)}
            >
              {movie.ageRating}
            </span>
            <p className="movie-age-note">{getAgeRatingDescription(movie.ageRating)}</p>
          </div>

          {/* 3-Column Quick Facts Bar (Screenshot 1 style) */}
          <dl className="movie-facts-strip">
            <div>
              <dt>Khởi chiếu</dt>
              <dd>{formatReleaseDate(movie.releaseDate)}</dd>
            </div>
            <div>
              <dt>Thời lượng</dt>
              <dd>{formatDuration(movie.durationMinutes)}</dd>
            </div>
            <div>
              <dt>Trạng thái</dt>
              <dd>{getMovieStatusLabel(movie.status)}</dd>
            </div>
          </dl>

          <section className="movie-inline-synopsis" aria-labelledby="movie-synopsis-heading">
            <h2 id="movie-synopsis-heading">Nội dung phim</h2>
            <p>{movie.synopsis || "Nội dung phim đang được cập nhật."}</p>
          </section>

          <div className="movie-detail-actions">
            {isEnded ? (
              <p className="movie-ended-note">Phim này đã kết thúc lịch chiếu tại hệ thống rạp.</p>
            ) : (
              <Button asChild>
                <Link to={detailShowtimesUrl}>
                  <CalendarDays size={17} aria-hidden="true" /> Xem lịch chiếu phim này
                </Link>
              </Button>
            )}
            {trailer && ["https:", "http:"].includes(trailer.protocol) && (
              <Button asChild variant="outline">
                <a href={trailer.href} target="_blank" rel="noopener noreferrer">Xem trailer</a>
              </Button>
            )}
            <Button asChild variant={isEnded ? "default" : "outline"}>
              <Link to={fromCatalog}>Khám phá phim khác</Link>
            </Button>
          </div>
        </div>
      </article>

      {/* Inline Showtimes by Date & Cinema (front and center right below movie header) */}
      {!isEnded && (
        <section
          id="movie-showtimes"
          className="detail-card detail-showtimes-card"
          aria-labelledby="movie-showtimes-heading"
        >
          <div className="home-section-header">
            <h2 id="movie-showtimes-heading" className="cinema-heading-bar">
              Lịch chiếu {movie.title}
            </h2>
            <Link to={detailShowtimesUrl} className="home-more-link">
              Mở bộ lọc đầy đủ
            </Link>
          </div>

          {availableDates.length > 0 && (
            <div className="date-strip" role="group" aria-label="Chọn ngày chiếu">
              <button
                type="button"
                className={`date-strip-btn${!effectiveDate ? " is-active" : ""}`}
                aria-pressed={!effectiveDate}
                onClick={() => setSelectedDate("")}
              >
                <span className="date-strip-top">Tất cả</span>
                <strong className="date-strip-bottom">Mọi ngày</strong>
              </button>
              {availableDates.map((dateKey) => {
                const meta = formatDateTabMeta(dateKey);
                const active = effectiveDate === dateKey;
                return (
                  <button
                    key={dateKey}
                    type="button"
                    className={`date-strip-btn${active ? " is-active" : ""}`}
                    aria-pressed={active}
                    onClick={() => setSelectedDate(dateKey)}
                  >
                    <span className="date-strip-top">{meta.top}</span>
                    <strong className="date-strip-bottom">{meta.bottom}</strong>
                  </button>
                );
              })}
            </div>
          )}

          {showtimesQuery.isPending ? (
            <div className="momo-schedule-loading">
              <div className="skeleton-line title" />
              <div className="skeleton-line" />
            </div>
          ) : cinemaGroups.length === 0 ? (
            <div className="home-empty-box">
              <p>Hiện chưa có suất chiếu nào đang mở bán cho phim này.</p>
              <Button asChild variant="outline" size="sm">
                <Link to="/showtimes">Xem lịch chiếu các phim khác</Link>
              </Button>
            </div>
          ) : (
            <div className="detail-cinema-list">
              {cinemaGroups.map((group) => {
                const cinemaName =
                  group.cinema?.name ?? formatFallbackCinemaLabel(group.cinemaId);
                const cinemaAddress = [group.cinema?.address, group.cinema?.city]
                  .filter(Boolean)
                  .join(", ");
                return (
                  <div key={group.cinemaId} className="detail-cinema-card">
                    <div className="detail-cinema-head">
                      <span className="detail-cinema-icon">
                        <MapPin size={18} aria-hidden="true" />
                      </span>
                      <div>
                        <h3>{cinemaName}</h3>
                        {cinemaAddress && <p>{cinemaAddress}</p>}
                      </div>
                    </div>

                    <div className="momo-format-groups">
                      {group.formats.map(({ format, items }) => (
                        <div key={format} className="momo-format-block">
                          <span
                            className={`showtime-format-badge format-${format.toLowerCase()}`}
                          >
                            {format}
                          </span>
                          <div className="momo-slot-grid">
                            {items.map((st) => {
                              const priceLabel = formatVnd(st.fromPrice);
                              return (
                                <Link
                                  key={st.id}
                                  to={`/booking/${encodeURIComponent(st.id)}/seats`}
                                  state={{
                                    fromShowtimes: detailShowtimesUrl,
                                    showtimeMeta: {
                                      id: st.id,
                                      movieId: st.movieId,
                                      cinemaId: st.cinemaId,
                                      movieTitle: movie.title,
                                      cinemaName,
                                      roomName: st.roomName,
                                      startsAt: st.startsAt,
                                      endsAt: st.endsAt,
                                      format: st.format,
                                    },
                                  }}
                                  className="momo-slot-btn"
                                  aria-label={`Chọn ghế suất ${formatShowTimeRange(st.startsAt, st.endsAt)} tại ${cinemaName}`}
                                >
                                  <span className="momo-slot-time">
                                    <strong>{formatShowTime(st.startsAt)}</strong>
                                    <span>~ {formatShowTime(st.endsAt)}</span>
                                  </span>
                                  <span className="momo-slot-sub">
                                    <Clock size={11} aria-hidden="true" />
                                    {!effectiveDate
                                      ? `${formatDateTabMeta(getVietnamDateKey(st.startsAt)).bottom} · `
                                      : ""}
                                    {priceLabel ?? st.roomName}
                                  </span>
                                </Link>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Audience Rating Card (below Showtimes) */}
      <section className="detail-card detail-rating-card" aria-labelledby="movie-rating-heading">
        <div className="detail-rating-header">
          <h2 id="movie-rating-heading" className="detail-rating-title">
            <Star size={18} aria-hidden="true" className="detail-rating-star" />
            Đánh giá khán giả
          </h2>
          <span className="detail-rating-badge">Sắp ra mắt</span>
        </div>

        <div className="detail-rating-body">
          <div className="detail-rating-score">
            <Star size={24} aria-hidden="true" className="detail-rating-star" />
            <strong>--</strong>
            <span>/10</span>
          </div>

          <div className="detail-rating-bars" aria-hidden="true">
            {RATING_BUCKETS.map((label) => (
              <div key={label} className="detail-rating-bar-row">
                <span>{label}</span>
                <div className="detail-rating-track" />
              </div>
            ))}
          </div>
        </div>

        <p className="detail-rating-empty-note">
          <MessageSquare size={15} aria-hidden="true" />
          <span>
            Tính năng đánh giá khán giả đang phát triển — điểm xếp hạng và bình luận sẽ hiển thị
            khi hệ thống mở API đánh giá.
          </span>
        </p>
      </section>
    </div>
  );
}
