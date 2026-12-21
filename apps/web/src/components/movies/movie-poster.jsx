import { useState } from "react";
import { Film } from "lucide-react";

const POSTER_THEMES = [
  "cinema-poster-ocean",
  "cinema-poster-crimson",
  "cinema-poster-violet",
  "cinema-poster-emerald",
  "cinema-poster-amber",
];

function pickPosterTheme(title = "", genres = []) {
  const joinedGenres = (Array.isArray(genres) ? genres.join(" ") : "").toLocaleLowerCase("vi");
  if (/hành động|hình sự|kinh dị|giật gân/.test(joinedGenres)) return "cinema-poster-crimson";
  if (/tình cảm|lãng mạn|tâm lý/.test(joinedGenres)) return "cinema-poster-violet";
  if (/phiêu lưu|viễn tưởng|khoa học/.test(joinedGenres)) return "cinema-poster-ocean";
  if (/hoạt hình|gia đình|hài/.test(joinedGenres)) return "cinema-poster-amber";

  let hash = 0;
  for (let i = 0; i < title.length; i += 1) {
    hash = (hash * 31 + title.charCodeAt(i)) >>> 0;
  }
  return POSTER_THEMES[hash % POSTER_THEMES.length];
}

export function MoviePosterArt({
  src,
  title = "Phim đang cập nhật",
  genres = [],
  className = "movie-poster-img",
  compact = false,
  decorative = false,
  loading = "lazy",
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    const themeClass = pickPosterTheme(title, genres);
    return (
      <div
        className={`cinema-typo-poster ${themeClass}${compact ? " is-compact" : ""}`}
        role={decorative ? undefined : "img"}
        aria-label={decorative ? undefined : `Poster phim ${title}`}
        aria-hidden={decorative ? "true" : undefined}
      >
        <span className="cinema-typo-kicker" aria-hidden="true">
          <Film size={compact ? 12 : 14} aria-hidden="true" />
          <span>CINEMA</span>
        </span>
        <span className="cinema-typo-title" aria-hidden="true">
          {title}
        </span>
        {!compact && genres?.length > 0 && (
          <span className="cinema-typo-genres" aria-hidden="true">
            {genres.slice(0, 2).join(" · ")}
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={decorative ? "" : `Poster phim ${title}`}
      width={600}
      height={900}
      className={className}
      loading={loading}
      draggable={decorative ? false : undefined}
      onError={() => setFailed(true)}
    />
  );
}
