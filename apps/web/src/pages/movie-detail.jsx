import { useState } from "react";
import { Link, useLocation, useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowLeft,
  CalendarDays,
  Clock,
  Film,
  RotateCcw,
  Tag,
} from "lucide-react";
import { Button } from "../components/ui/button";
import { fetchMovie } from "../lib/api";
import { isUuid } from "../lib/validation";
import {
  formatDuration,
  formatReleaseDate,
  getAgeRatingDescription,
  getMovieStatusLabel,
} from "../lib/movie-format";

function DetailPoster({ src, title }) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div className="movie-poster-fallback detail-poster-fallback" role="img" aria-label={`Poster phim ${title}`}>
        <Film size={40} aria-hidden="true" />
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
      className="movie-detail-poster-img"
      onError={() => setFailed(true)}
    />
  );
}

export function Component() {
  const { movieId = "" } = useParams();
  const location = useLocation();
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
          {error?.requestId && (
            <p className="muted">Mã tra cứu lỗi: {error.requestId}</p>
          )}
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
  const trailerUrl = movie.trailerUrl ?? "";
  const trailer = URL.canParse(trailerUrl) ? new URL(trailerUrl) : null;

  return (
    <div className="container catalog-page">
      <Link className="back-link" to={fromCatalog}>
        <ArrowLeft size={16} aria-hidden="true" /> Quay lại danh sách phim
      </Link>

      <article className="movie-detail-layout">
        <div className="movie-detail-poster">
          <DetailPoster src={movie.posterUrl} title={movie.title} />
        </div>

        <div className="movie-detail-copy">
          <div className="movie-meta-row">
            <span className={`movie-status-pill status-${movie.status}`}>
              {getMovieStatusLabel(movie.status)}
            </span>
            <span className="movie-age-pill" title={getAgeRatingDescription(movie.ageRating)}>
              Phân loại: {movie.ageRating}
            </span>
          </div>

          <h1>{movie.title}</h1>
          <p className="movie-age-note">{getAgeRatingDescription(movie.ageRating)}</p>

          <dl className="movie-facts">
            <div>
              <dt>
                <Clock size={15} aria-hidden="true" /> Thời lượng
              </dt>
              <dd>{formatDuration(movie.durationMinutes)}</dd>
            </div>
            <div>
              <dt>
                <CalendarDays size={15} aria-hidden="true" /> Khởi chiếu
              </dt>
              <dd>{formatReleaseDate(movie.releaseDate)}</dd>
            </div>
            <div>
              <dt>
                <Tag size={15} aria-hidden="true" /> Thể loại
              </dt>
              <dd>{movie.genres?.length ? movie.genres.join(", ") : "Đang cập nhật"}</dd>
            </div>
          </dl>

          <section className="movie-synopsis" aria-labelledby="movie-synopsis-heading">
            <h2 id="movie-synopsis-heading">Nội dung phim</h2>
            <p>{movie.synopsis || "Nội dung phim đang được cập nhật."}</p>
          </section>

          <div className="movie-detail-actions">
            {isEnded ? (
              <p className="movie-ended-note">Phim này đã kết thúc lịch chiếu tại hệ thống rạp.</p>
            ) : (
              <Button asChild>
                <Link to={`/showtimes?movieId=${encodeURIComponent(movie.id)}`}>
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
    </div>
  );
}
