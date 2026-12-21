import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { ChevronLeft, ChevronRight, Clock, Film, Pause, Play, Ticket } from "lucide-react";
import { formatDuration, getMovieStatusLabel } from "../../lib/movie-format";

const BUFFER = 2;

function CarouselPoster({ src, title }) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div className="featured-poster-fallback" aria-hidden="true">
        <Film size={32} aria-hidden="true" />
        <span>{title}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt=""
      width={600}
      height={900}
      className="featured-poster-img"
      draggable={false}
      onError={() => setFailed(true)}
    />
  );
}

function FeaturedCarouselInner({ movies, heading, intervalMs }) {
  const count = movies.length;
  const isLoopable = count > 1;
  const [trackIndex, setTrackIndex] = useState(isLoopable ? BUFFER : 0);
  const [animated, setAnimated] = useState(true);
  const [hoverPaused, setHoverPaused] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const paused = hoverPaused || userPaused;
  const rafRef = useRef(0);
  const touchStartX = useRef(null);
  const timerStartRef = useRef(0);
  const remainingMsRef = useRef(intervalMs);

  // Build circular slide strip with 2 clones on each side so left/right neighbors always peek smoothly.
  const slides = useMemo(() => {
    if (!isLoopable) {
      return movies.map((movie, realIndex) => ({
        key: `real-${movie.id}`,
        movie,
        realIndex,
      }));
    }
    const list = [];
    for (let i = -BUFFER; i < count + BUFFER; i += 1) {
      const realIndex = ((i % count) + count) % count;
      const movie = movies[realIndex];
      list.push({
        key: `slot-${i}-${movie.id}`,
        movie,
        realIndex,
      });
    }
    return list;
  }, [movies, count, isLoopable]);

  const activeRealIndex = isLoopable
    ? (((trackIndex - BUFFER) % count) + count) % count
    : 0;

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  useEffect(() => {
    if (!isLoopable) return undefined;
    if (
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      return undefined;
    }

    if (paused) {
      if (timerStartRef.current > 0) {
        const elapsed = Date.now() - timerStartRef.current;
        remainingMsRef.current = Math.max(1200, intervalMs - elapsed);
        timerStartRef.current = 0;
      }
      return undefined;
    }

    const delay = Math.min(intervalMs, Math.max(1200, remainingMsRef.current));
    timerStartRef.current = Date.now();
    const timer = setTimeout(() => {
      remainingMsRef.current = intervalMs;
      timerStartRef.current = 0;
      setAnimated(true);
      setTrackIndex((prev) => {
        if (prev >= BUFFER + count) return BUFFER + 1;
        return prev + 1;
      });
    }, delay);

    return () => clearTimeout(timer);
  }, [isLoopable, paused, intervalMs, count, trackIndex]);

  function reenableAnimationNextFrame() {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = requestAnimationFrame(() => {
        setAnimated(true);
      });
    });
  }

  function handleTransitionEnd(event) {
    if (event.target !== event.currentTarget || event.propertyName !== "transform") return;
    if (!isLoopable) return;

    if (trackIndex >= BUFFER + count) {
      setAnimated(false);
      setTrackIndex(BUFFER + ((trackIndex - BUFFER) % count));
      reenableAnimationNextFrame();
    } else if (trackIndex < BUFFER) {
      setAnimated(false);
      setTrackIndex(BUFFER + (((trackIndex - BUFFER) % count) + count) % count);
      reenableAnimationNextFrame();
    }
  }

  function cancelPendingSnap() {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
  }

  function stepBy(delta) {
    if (!isLoopable) return;
    cancelPendingSnap();
    remainingMsRef.current = intervalMs;
    setAnimated(true);
    setTrackIndex((prev) => {
      const next = prev + delta;
      const minBound = 0;
      const maxBound = slides.length - 1;
      return Math.min(maxBound, Math.max(minBound, next));
    });
  }

  function jumpToRealIndex(targetRealIndex) {
    if (!isLoopable) return;
    cancelPendingSnap();
    remainingMsRef.current = intervalMs;
    setAnimated(true);
    setTrackIndex(BUFFER + targetRealIndex);
  }

  function handleTouchStart(event) {
    touchStartX.current = event.touches[0]?.clientX ?? null;
    setHoverPaused(true);
  }

  function handleTouchEnd(event) {
    const startX = touchStartX.current;
    touchStartX.current = null;
    setHoverPaused(false);
    if (startX === null) return;
    const endX = event.changedTouches[0]?.clientX ?? startX;
    const diff = startX - endX;
    if (Math.abs(diff) > 36) {
      stepBy(diff > 0 ? 1 : -1);
    }
  }

  return (
    <section
      className="featured-carousel-section"
      aria-roledescription="carousel"
      aria-label={heading}
      onMouseEnter={() => setHoverPaused(true)}
      onMouseLeave={() => setHoverPaused(false)}
      onFocusCapture={() => setHoverPaused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setHoverPaused(false);
        }
      }}
    >
      <div className="featured-carousel-header">
        <h2 className="cinema-heading-bar">{heading}</h2>
        {isLoopable && (
          <div className="featured-carousel-controls">
            <button
              type="button"
              className="featured-nav-btn"
              onClick={() => setUserPaused((prev) => !prev)}
              aria-pressed={userPaused}
              aria-label={userPaused ? "Tiếp tục tự chuyển phim" : "Tạm dừng tự chuyển phim"}
            >
              {userPaused ? <Play size={16} aria-hidden="true" /> : <Pause size={16} aria-hidden="true" />}
            </button>
            <button
              type="button"
              className="featured-nav-btn"
              onClick={() => stepBy(-1)}
              aria-label="Phim nổi bật trước"
            >
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="featured-nav-btn"
              onClick={() => stepBy(1)}
              aria-label="Phim nổi bật kế tiếp"
            >
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      <div
        className="featured-viewport"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        <div
          className={`featured-track${animated ? " is-animated" : ""}`}
          style={{ "--track-index": trackIndex }}
          onTransitionEnd={handleTransitionEnd}
        >
          {slides.map((slide, slotIndex) => {
            const { movie, realIndex } = slide;
            const isActive = slotIndex === trackIndex;
            const distance = Math.abs(slotIndex - trackIndex);

            return (
              <div
                key={slide.key}
                className={`featured-slide${isActive ? " is-active" : ""}${distance === 1 ? " is-neighbor" : ""}`}
                aria-hidden={!isActive}
              >
                {isActive ? (
                  <Link
                    to={`/showtimes?movieId=${encodeURIComponent(movie.id)}`}
                    className="featured-slide-card"
                    aria-label={`Đặt vé phim nổi bật ${movie.title}`}
                  >
                    <div className="featured-poster-wrap">
                      <CarouselPoster src={movie.posterUrl} title={movie.title} />
                      <span className="movie-age-badge" data-age={movie.ageRating}>
                        {movie.ageRating}
                      </span>
                      <span className="featured-rank" aria-hidden="true">
                        {realIndex + 1}
                      </span>
                      <span className="featured-book-cta">
                        <Ticket size={14} aria-hidden="true" /> Đặt vé ngay
                      </span>
                    </div>
                    <div className="featured-center-info">
                      <div className="featured-center-meta">
                        <span className={`movie-status-pill status-${movie.status}`}>
                          {getMovieStatusLabel(movie.status)}
                        </span>
                        <span className="movie-duration">
                          <Clock size={13} aria-hidden="true" />
                          {formatDuration(movie.durationMinutes)}
                        </span>
                      </div>
                      <strong className="featured-center-title">{movie.title}</strong>
                      {movie.genres?.length > 0 && (
                        <span className="featured-center-genres">{movie.genres.join(", ")}</span>
                      )}
                    </div>
                  </Link>
                ) : (
                  <button
                    type="button"
                    tabIndex={-1}
                    className="featured-slide-card featured-slide-peek"
                    onClick={() => stepBy(slotIndex > trackIndex ? 1 : -1)}
                    aria-label={`Xem phim ${movie.title}`}
                  >
                    <div className="featured-poster-wrap">
                      <CarouselPoster src={movie.posterUrl} title={movie.title} />
                      <span className="movie-age-badge" data-age={movie.ageRating}>
                        {movie.ageRating}
                      </span>
                      <span className="featured-rank" aria-hidden="true">
                        {realIndex + 1}
                      </span>
                    </div>
                    <div className="featured-center-info">
                      <strong className="featured-center-title">{movie.title}</strong>
                      {movie.genres?.length > 0 && (
                        <span className="featured-center-genres">{movie.genres.join(", ")}</span>
                      )}
                    </div>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {isLoopable && (
        <div className="featured-dots" role="tablist" aria-label="Chọn phim nổi bật">
          {movies.map((movie, index) => {
            const active = index === activeRealIndex;
            return (
              <button
                key={movie.id}
                type="button"
                role="tab"
                aria-selected={active}
                aria-label={`Xem phim nổi bật ${index + 1}: ${movie.title}`}
                className={`featured-dot${active ? " is-active" : ""}`}
                onClick={() => jumpToRealIndex(index)}
              />
            );
          })}
        </div>
      )}
    </section>
  );
}

export function FeaturedMoviesCarousel({
  movies = [],
  heading = "Phim nổi bật",
  intervalMs = 3500,
}) {
  if (!movies || movies.length === 0) return null;
  const moviesKey = movies.map((m) => m.id).join(",");
  return (
    <FeaturedCarouselInner
      key={moviesKey}
      movies={movies}
      heading={heading}
      intervalMs={intervalMs}
    />
  );
}
