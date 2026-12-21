import { useEffect, useState } from "react";
import { Link } from "react-router";
import { ChevronLeft, ChevronRight, Clock, Film, Ticket } from "lucide-react";
import { formatDuration, getMovieStatusLabel } from "../../lib/movie-format";

function CarouselPoster({ src, title }) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div className="featured-poster-fallback" aria-hidden="true">
        <Film size={34} aria-hidden="true" />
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
      onError={() => setFailed(true)}
    />
  );
}

export function FeaturedMoviesCarousel({
  movies = [],
  heading = "Phim nổi bật",
  intervalMs = 3500,
}) {
  const [rawIndex, setRawIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  const count = movies.length;
  const activeIndex = count > 0 ? ((rawIndex % count) + count) % count : 0;

  useEffect(() => {
    if (count <= 1 || paused) return undefined;
    if (
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      return undefined;
    }
    const timer = setInterval(() => {
      setRawIndex((prev) => (prev + 1) % count);
    }, intervalMs);
    return () => clearInterval(timer);
  }, [count, paused, intervalMs]);

  if (count === 0) return null;

  const prevIndex = (activeIndex - 1 + count) % count;
  const nextIndex = (activeIndex + 1) % count;
  const activeMovie = movies[activeIndex];
  const prevMovie = count > 1 ? movies[prevIndex] : null;
  const nextMovie = count > 1 ? movies[nextIndex] : null;

  function handlePrev() {
    setRawIndex((prev) => (prev - 1 + count) % count);
  }

  function handleNext() {
    setRawIndex((prev) => (prev + 1) % count);
  }

  return (
    <section
      className="featured-carousel-section"
      aria-roledescription="carousel"
      aria-label={heading}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setPaused(false);
        }
      }}
    >
      <div className="featured-carousel-header">
        <h2 className="cinema-heading-bar">{heading}</h2>
        {count > 1 && (
          <div className="featured-carousel-controls">
            <button
              type="button"
              className="featured-nav-btn"
              onClick={handlePrev}
              aria-label="Phim nổi bật trước"
            >
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="featured-nav-btn"
              onClick={handleNext}
              aria-label="Phim nổi bật kế tiếp"
            >
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      <div className="featured-stage">
        {prevMovie && (
          <button
            type="button"
            className="featured-side-card is-prev"
            onClick={handlePrev}
            aria-label={`Chuyển sang phim ${prevMovie.title}`}
          >
            <div className="featured-poster-wrap">
              <CarouselPoster src={prevMovie.posterUrl} title={prevMovie.title} />
              <span className="movie-age-badge" data-age={prevMovie.ageRating}>
                {prevMovie.ageRating}
              </span>
              <span className="featured-rank" aria-hidden="true">
                {prevIndex + 1}
              </span>
            </div>
            <div className="featured-side-caption">
              <strong>{prevMovie.title}</strong>
              {prevMovie.genres?.length > 0 && <span>{prevMovie.genres.join(", ")}</span>}
            </div>
          </button>
        )}

        <Link
          key={activeMovie.id}
          to={`/showtimes?movieId=${encodeURIComponent(activeMovie.id)}`}
          className="featured-center-card"
          aria-label={`Đặt vé phim nổi bật ${activeMovie.title}`}
        >
          <div className="featured-poster-wrap">
            <CarouselPoster src={activeMovie.posterUrl} title={activeMovie.title} />
            <span className="movie-age-badge" data-age={activeMovie.ageRating}>
              {activeMovie.ageRating}
            </span>
            <span className="featured-rank" aria-hidden="true">
              {activeIndex + 1}
            </span>
            <span className="featured-book-cta">
              <Ticket size={15} aria-hidden="true" /> Đặt vé ngay
            </span>
          </div>

          <div className="featured-center-info">
            <div className="featured-center-meta">
              <span className={`movie-status-pill status-${activeMovie.status}`}>
                {getMovieStatusLabel(activeMovie.status)}
              </span>
              <span className="movie-duration">
                <Clock size={13} aria-hidden="true" />
                {formatDuration(activeMovie.durationMinutes)}
              </span>
            </div>
            <strong className="featured-center-title">{activeMovie.title}</strong>
            {activeMovie.genres?.length > 0 && (
              <span className="featured-center-genres">{activeMovie.genres.join(", ")}</span>
            )}
          </div>
        </Link>

        {nextMovie && (
          <button
            type="button"
            className="featured-side-card is-next"
            onClick={handleNext}
            aria-label={`Chuyển sang phim ${nextMovie.title}`}
          >
            <div className="featured-poster-wrap">
              <CarouselPoster src={nextMovie.posterUrl} title={nextMovie.title} />
              <span className="movie-age-badge" data-age={nextMovie.ageRating}>
                {nextMovie.ageRating}
              </span>
              <span className="featured-rank" aria-hidden="true">
                {nextIndex + 1}
              </span>
            </div>
            <div className="featured-side-caption">
              <strong>{nextMovie.title}</strong>
              {nextMovie.genres?.length > 0 && <span>{nextMovie.genres.join(", ")}</span>}
            </div>
          </button>
        )}
      </div>

      {count > 1 && (
        <div className="featured-dots" role="tablist" aria-label="Chọn phim nổi bật">
          {movies.map((movie, index) => {
            const active = index === activeIndex;
            return (
              <button
                key={movie.id}
                type="button"
                role="tab"
                aria-selected={active}
                aria-label={`Xem phim nổi bật ${index + 1}: ${movie.title}`}
                className={`featured-dot${active ? " is-active" : ""}`}
                onClick={() => setRawIndex(index)}
              />
            );
          })}
        </div>
      )}
    </section>
  );
}
