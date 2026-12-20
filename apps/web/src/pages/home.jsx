import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  CalendarDays,
  Clock,
  Film,
  MapPin,
  Search,
  Ticket,
} from "lucide-react";
import { Button } from "../components/ui/button";
import { fetchAllCinemas, fetchAllMovies, fetchShowtimes } from "../lib/api";
import {
  formatDuration,
  formatReleaseDate,
  getMovieStatusLabel,
} from "../lib/movie-format";
import {
  formatDateTabMeta,
  formatShowDate,
  formatShowTime,
  formatShowTimeRange,
  formatVnd,
  getVietnamDateKey,
} from "../lib/showtime-format";

const MOVIE_TABS = [
  { id: "now_showing", label: "Đang chiếu" },
  { id: "coming_soon", label: "Sắp chiếu" },
  { id: "all", label: "Tất cả phim" },
];

function HomePoster({ src, title }) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div className="movie-poster-fallback" role="img" aria-label={`Poster phim ${title}`}>
        <Film size={28} aria-hidden="true" />
        <span>{title}</span>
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

export function Component() {
  const navigate = useNavigate();

  // Quick booking bar state (CGV / Galaxy style)
  const [quickMovieId, setQuickMovieId] = useState("");
  const [quickCinemaId, setQuickCinemaId] = useState("");
  const [quickShowtimeId, setQuickShowtimeId] = useState("");

  // Movie shelf tab state
  const [movieTab, setMovieTab] = useState("now_showing");

  // MoMo-style 2-column schedule widget state
  const [scheduleCinemaId, setScheduleCinemaId] = useState("");
  const [scheduleDate, setScheduleDate] = useState("");

  const moviesQuery = useQuery({
    queryKey: ["movies", "all"],
    queryFn: ({ signal }) => fetchAllMovies({ signal }),
    staleTime: 5 * 60_000,
    retry: false,
  });

  const cinemasQuery = useQuery({
    queryKey: ["cinemas", "all"],
    queryFn: async ({ signal }) => {
      try {
        return await fetchAllCinemas({ signal });
      } catch (error) {
        if (error?.status === 404) return [];
        throw error;
      }
    },
    staleTime: 5 * 60_000,
    retry: false,
  });

  const showtimesQuery = useQuery({
    queryKey: ["showtimes", "home-upcoming"],
    queryFn: ({ signal }) => fetchShowtimes({ page: 1, pageSize: 50 }, { signal }),
    staleTime: 60_000,
    retry: false,
  });

  const movies = useMemo(() => moviesQuery.data ?? [], [moviesQuery.data]);
  const cinemas = useMemo(
    () => (Array.isArray(cinemasQuery.data) ? cinemasQuery.data : []),
    [cinemasQuery.data],
  );
  const showtimes = useMemo(
    () => showtimesQuery.data?.data ?? [],
    [showtimesQuery.data],
  );

  const moviesById = useMemo(
    () => new Map(movies.map((movie) => [movie.id, movie])),
    [movies],
  );
  const cinemasById = useMemo(
    () => new Map(cinemas.map((cinema) => [cinema.id, cinema])),
    [cinemas],
  );

  const activeMovies = useMemo(
    () => movies.filter((movie) => movie.status !== "ended"),
    [movies],
  );

  const tabCounts = useMemo(
    () => ({
      now_showing: movies.filter((m) => m.status === "now_showing").length,
      coming_soon: movies.filter((m) => m.status === "coming_soon").length,
      all: movies.length,
    }),
    [movies],
  );

  const displayedMovies = useMemo(() => {
    if (movieTab === "all") return movies.slice(0, 8);
    const filtered = movies.filter((movie) => movie.status === movieTab);
    return filtered.slice(0, 8);
  }, [movies, movieTab]);

  // Quick booking dropdown options
  const quickShowtimeOptions = useMemo(() => {
    return showtimes.filter((st) => {
      if (quickMovieId && st.movieId !== quickMovieId) return false;
      if (quickCinemaId && st.cinemaId !== quickCinemaId) return false;
      return true;
    });
  }, [showtimes, quickMovieId, quickCinemaId]);

  const effectiveQuickShowtimeId = quickShowtimeOptions.some((s) => s.id === quickShowtimeId)
    ? quickShowtimeId
    : "";

  function handleQuickBookSubmit(event) {
    event.preventDefault();
    if (effectiveQuickShowtimeId) {
      const st = quickShowtimeOptions.find((item) => item.id === effectiveQuickShowtimeId);
      if (st) {
        const movie = moviesById.get(st.movieId);
        const cinema = cinemasById.get(st.cinemaId);
        navigate(`/booking/${encodeURIComponent(st.id)}/seats`, {
          state: {
            fromShowtimes: "/showtimes",
            showtimeMeta: {
              id: st.id,
              movieId: st.movieId,
              cinemaId: st.cinemaId,
              movieTitle: movie?.title ?? "Phim đang cập nhật",
              cinemaName: cinema?.name ?? "Rạp chiếu",
              roomName: st.roomName,
              startsAt: st.startsAt,
              endsAt: st.endsAt,
              format: st.format,
            },
          },
        });
        return;
      }
    }

    const params = new URLSearchParams();
    if (quickMovieId) params.set("movieId", quickMovieId);
    if (quickCinemaId) params.set("cinemaId", quickCinemaId);
    const query = params.toString();
    navigate(query ? `/showtimes?${query}` : "/showtimes");
  }

  // MoMo-style schedule widget: available dates and grouped movies
  const cinemaFilteredShowtimes = useMemo(() => {
    if (!scheduleCinemaId) return showtimes;
    return showtimes.filter((st) => st.cinemaId === scheduleCinemaId);
  }, [showtimes, scheduleCinemaId]);

  const availableDates = useMemo(() => {
    const keys = [];
    const seen = new Set();
    for (const st of cinemaFilteredShowtimes) {
      const key = getVietnamDateKey(st.startsAt);
      if (key && !seen.has(key)) {
        seen.add(key);
        keys.push(key);
      }
    }
    return keys.sort();
  }, [cinemaFilteredShowtimes]);

  const effectiveScheduleDate =
    scheduleDate && availableDates.includes(scheduleDate) ? scheduleDate : "";

  const scheduleGroups = useMemo(() => {
    const filtered = effectiveScheduleDate
      ? cinemaFilteredShowtimes.filter(
          (st) => getVietnamDateKey(st.startsAt) === effectiveScheduleDate,
        )
      : cinemaFilteredShowtimes;

    const byMovie = new Map();
    for (const st of filtered) {
      if (!byMovie.has(st.movieId)) {
        byMovie.set(st.movieId, {
          movieId: st.movieId,
          movie: moviesById.get(st.movieId) ?? null,
          byFormat: new Map(),
        });
      }
      const entry = byMovie.get(st.movieId);
      const formatKey = st.format || "2D";
      if (!entry.byFormat.has(formatKey)) entry.byFormat.set(formatKey, []);
      entry.byFormat.get(formatKey).push(st);
    }

    return Array.from(byMovie.values()).map((entry) => ({
      ...entry,
      formats: Array.from(entry.byFormat.entries()).map(([format, items]) => ({
        format,
        items,
      })),
    }));
  }, [cinemaFilteredShowtimes, effectiveScheduleDate, moviesById]);

  return (
    <div className="container home-portal">
      {/* Compact Cinema Hero & Quick Ticket Bar */}
      <section className="home-hero-bar">
        <div className="home-hero-top">
          <div>
            <h1>Hẹn nhau ở rạp phim</h1>
            <p className="home-hero-sub">
              Chọn phim, rạp và suất chiếu phù hợp — giữ ghế trực tuyến và nhận mã QR vào rạp ngay.
            </p>
          </div>
          <div className="home-hero-shortcuts">
            <Link to="/showtimes" className="home-shortcut-link">
              <CalendarDays size={15} aria-hidden="true" /> Xem lịch chiếu
            </Link>
            <Link to="/booking-lookup" className="home-shortcut-link">
              <Search size={15} aria-hidden="true" /> Tra cứu vé
            </Link>
          </div>
        </div>

        <form
          className="quick-book-bar"
          onSubmit={handleQuickBookSubmit}
          aria-label="Mua vé nhanh"
        >
          <div className="quick-book-field">
            <label htmlFor="quick-movie">1. Chọn phim</label>
            <select
              id="quick-movie"
              value={quickMovieId}
              onChange={(event) => {
                setQuickMovieId(event.target.value);
                setQuickShowtimeId("");
              }}
            >
              <option value="">Tất cả phim đang mở bán</option>
              {activeMovies.map((movie) => (
                <option key={movie.id} value={movie.id}>
                  {movie.title} ({movie.ageRating})
                </option>
              ))}
            </select>
          </div>

          <div className="quick-book-field">
            <label htmlFor="quick-cinema">2. Chọn rạp</label>
            <select
              id="quick-cinema"
              value={quickCinemaId}
              onChange={(event) => {
                setQuickCinemaId(event.target.value);
                setQuickShowtimeId("");
              }}
            >
              <option value="">Tất cả cụm rạp</option>
              {cinemas.map((cinema) => (
                <option key={cinema.id} value={cinema.id}>
                  {cinema.name} {cinema.city ? `(${cinema.city})` : ""}
                </option>
              ))}
            </select>
          </div>

          <div className="quick-book-field">
            <label htmlFor="quick-showtime">3. Chọn suất chiếu</label>
            <select
              id="quick-showtime"
              value={effectiveQuickShowtimeId}
              onChange={(event) => setQuickShowtimeId(event.target.value)}
              disabled={quickShowtimeOptions.length === 0}
            >
              <option value="">
                {quickShowtimeOptions.length === 0
                  ? "Chưa có suất phù hợp"
                  : `Chọn giờ chiếu (${quickShowtimeOptions.length} suất)`}
              </option>
              {quickShowtimeOptions.map((st) => {
                const movieTitle = moviesById.get(st.movieId)?.title ?? "Phim";
                return (
                  <option key={st.id} value={st.id}>
                    {formatShowDate(st.startsAt)} · {formatShowTime(st.startsAt)} · {st.format} —{" "}
                    {movieTitle}
                  </option>
                );
              })}
            </select>
          </div>

          <Button type="submit" className="quick-book-submit">
            <Ticket size={16} aria-hidden="true" /> Mua vé nhanh
          </Button>
        </form>
      </section>

      {/* Section 1: Phim Đang Chiếu / Sắp Chiếu (MoMo & CGV Movie Shelf) */}
      <section className="home-section" aria-labelledby="home-movies-heading">
        <div className="home-section-header">
          <div className="home-section-title-group">
            <h2 id="home-movies-heading" className="cinema-heading-bar">
              Phim tại rạp
            </h2>
            <div className="home-tabs" role="tablist" aria-label="Phân loại phim">
              {MOVIE_TABS.map((tab) => {
                const active = movieTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`home-tab-btn${active ? " is-active" : ""}`}
                    onClick={() => setMovieTab(tab.id)}
                  >
                    {tab.label}
                    {movies.length > 0 && (
                      <span className="home-tab-count">{tabCounts[tab.id]}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
          <Link to="/movies" className="home-more-link">
            Xem tất cả phim <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </div>

        {moviesQuery.isPending ? (
          <div className="movie-grid" aria-label="Đang tải danh sách phim">
            {Array.from({ length: 4 }).map((_, index) => (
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
        ) : displayedMovies.length === 0 ? (
          <div className="home-empty-box">
            <p>Hiện chưa có phim nào trong mục này.</p>
            <Button asChild variant="outline" size="sm">
              <Link to="/movies">Xem toàn bộ danh mục phim</Link>
            </Button>
          </div>
        ) : (
          <div className="movie-grid">
            {displayedMovies.map((movie) => {
              const isEnded = movie.status === "ended";
              return (
                <article key={movie.id} className="movie-card">
                  <Link
                    to={`/movies/${movie.id}`}
                    className="movie-card-poster-link"
                    tabIndex={-1}
                    aria-hidden="true"
                  >
                    <div className="movie-poster-frame">
                      <HomePoster src={movie.posterUrl} title={movie.title} />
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

                    <h3 className="movie-card-title">
                      <Link to={`/movies/${movie.id}`}>{movie.title}</Link>
                    </h3>

                    {movie.genres?.length > 0 && (
                      <p className="movie-genres">{movie.genres.join(" · ")}</p>
                    )}

                    <p className="movie-release">
                      Khởi chiếu: {formatReleaseDate(movie.releaseDate)}
                    </p>

                    <div className={`movie-card-actions${isEnded ? " is-single" : ""}`}>
                      <Button asChild variant="outline" size="sm" className="movie-card-btn">
                        <Link to={`/movies/${movie.id}`}>Chi tiết</Link>
                      </Button>
                      {!isEnded && (
                        <Button asChild size="sm" className="movie-card-btn">
                          <Link to={`/showtimes?movieId=${encodeURIComponent(movie.id)}`}>
                            <Ticket size={14} aria-hidden="true" /> Đặt vé
                          </Link>
                        </Button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 2: MoMo Cinema-style 2-Column Showtime Schedule */}
      <section className="home-section" aria-labelledby="home-schedule-heading">
        <div className="home-section-header">
          <h2 id="home-schedule-heading" className="cinema-heading-bar">
            Lịch chiếu phim theo rạp
          </h2>
          <Link to="/showtimes" className="home-more-link">
            Bộ lọc lịch chiếu đầy đủ <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </div>

        <div className="momo-schedule-shell">
          {/* Left: Cinema selector */}
          <aside className="momo-cinema-list" aria-label="Chọn cụm rạp">
            <div className="momo-cinema-list-header">Hệ thống rạp ({cinemas.length})</div>
            <button
              type="button"
              className={`momo-cinema-item${!scheduleCinemaId ? " is-active" : ""}`}
              onClick={() => setScheduleCinemaId("")}
            >
              <span className="momo-cinema-icon">
                <Film size={16} aria-hidden="true" />
              </span>
              <span className="momo-cinema-text">
                <strong>Tất cả rạp</strong>
                <span>Xem toàn bộ lịch đang mở bán</span>
              </span>
            </button>
            {cinemas.map((cinema) => {
              const active = scheduleCinemaId === cinema.id;
              return (
                <button
                  key={cinema.id}
                  type="button"
                  className={`momo-cinema-item${active ? " is-active" : ""}`}
                  onClick={() => setScheduleCinemaId(cinema.id)}
                >
                  <span className="momo-cinema-icon">
                    <MapPin size={16} aria-hidden="true" />
                  </span>
                  <span className="momo-cinema-text">
                    <strong>{cinema.name}</strong>
                    <span>
                      {[cinema.address, cinema.city].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                </button>
              );
            })}
          </aside>

          {/* Right: Date tabs + Showtimes grouped by movie & format */}
          <div className="momo-schedule-content">
            <div className="date-strip momo-date-strip" role="group" aria-label="Chọn ngày chiếu">
              <button
                type="button"
                className={`date-strip-btn${!effectiveScheduleDate ? " is-active" : ""}`}
                aria-pressed={!effectiveScheduleDate}
                onClick={() => setScheduleDate("")}
              >
                <span className="date-strip-top">Tất cả</span>
                <strong className="date-strip-bottom">Mọi ngày</strong>
              </button>
              {availableDates.map((dateKey) => {
                const meta = formatDateTabMeta(dateKey);
                const active = effectiveScheduleDate === dateKey;
                return (
                  <button
                    key={dateKey}
                    type="button"
                    className={`date-strip-btn${active ? " is-active" : ""}`}
                    aria-pressed={active}
                    onClick={() => setScheduleDate(dateKey)}
                  >
                    <span className="date-strip-top">{meta.top}</span>
                    <strong className="date-strip-bottom">{meta.bottom}</strong>
                  </button>
                );
              })}
            </div>

            {showtimesQuery.isPending ? (
              <div className="momo-schedule-loading">
                <div className="skeleton-line title" />
                <div className="skeleton-line" />
                <div className="skeleton-line short" />
              </div>
            ) : scheduleGroups.length === 0 ? (
              <div className="momo-schedule-empty">
                <CalendarDays size={24} aria-hidden="true" />
                <p>Chưa có suất chiếu mở bán cho lựa chọn này.</p>
                <Link to="/showtimes" className="home-more-link">
                  Mở trang lịch chiếu <ArrowRight size={14} aria-hidden="true" />
                </Link>
              </div>
            ) : (
              <div className="momo-movie-rows">
                {scheduleGroups.map((group) => {
                  const movie = group.movie;
                  const movieTitle = movie?.title ?? "Phim đang cập nhật";
                  return (
                    <article key={group.movieId} className="momo-movie-row">
                      <Link to={`/movies/${group.movieId}`} className="momo-row-poster">
                        <HomePoster src={movie?.posterUrl} title={movieTitle} />
                      </Link>
                      <div className="momo-row-body">
                        <div className="momo-row-head">
                          {movie?.ageRating && (
                            <span
                              className="movie-age-pill"
                              data-age={movie.ageRating}
                            >
                              {movie.ageRating}
                            </span>
                          )}
                          <h3>
                            <Link to={`/movies/${group.movieId}`}>{movieTitle}</Link>
                          </h3>
                        </div>
                        <p className="momo-row-meta">
                          {movie?.genres?.length > 0 && (
                            <span>{movie.genres.join(", ")}</span>
                          )}
                          {movie?.durationMinutes && (
                            <span>· {formatDuration(movie.durationMinutes)}</span>
                          )}
                        </p>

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
                                  const cinema = cinemasById.get(st.cinemaId);
                                  const cinemaName = cinema?.name ?? "Rạp chiếu";
                                  const priceLabel = formatVnd(st.fromPrice);
                                  return (
                                    <Link
                                      key={st.id}
                                      to={`/booking/${encodeURIComponent(st.id)}/seats`}
                                      state={{
                                        fromShowtimes: "/showtimes",
                                        showtimeMeta: {
                                          id: st.id,
                                          movieId: st.movieId,
                                          cinemaId: st.cinemaId,
                                          movieTitle,
                                          cinemaName,
                                          roomName: st.roomName,
                                          startsAt: st.startsAt,
                                          endsAt: st.endsAt,
                                          format: st.format,
                                        },
                                      }}
                                      className="momo-slot-btn"
                                      aria-label={`Đặt ghế suất ${formatShowTimeRange(st.startsAt, st.endsAt)} phim ${movieTitle}`}
                                    >
                                      <span className="momo-slot-time">
                                        <strong>{formatShowTime(st.startsAt)}</strong>
                                        <span>~ {formatShowTime(st.endsAt)}</span>
                                      </span>
                                      <span className="momo-slot-sub">
                                        {!effectiveScheduleDate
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
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
