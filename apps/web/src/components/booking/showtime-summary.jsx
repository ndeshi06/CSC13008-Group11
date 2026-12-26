import { CalendarClock, MapPin } from "lucide-react";
import { formatDateTimeHoChiMinh } from "../../lib/booking-flow";

export function ShowtimeSummary({ showtime }) {
  if (!showtime?.movieTitle) return null;
  const venue = [showtime.cinemaName, showtime.roomName].filter(Boolean).join(" · ");

  return (
    <div className="history-showtime-block" role="group" aria-label="Thông tin suất chiếu">
      <div className="history-showtime-movie">
        <strong>{showtime.movieTitle}</strong>
        {showtime.format && <span className="history-format-pill">{showtime.format}</span>}
        {showtime.ageRating && <span className="history-age-pill">{showtime.ageRating}</span>}
      </div>
      <div className="history-showtime-details">
        {venue && (
          <span>
            <MapPin size={13} aria-hidden="true" /> {venue}
          </span>
        )}
        {showtime.startsAt && (
          <span>
            <CalendarClock size={13} aria-hidden="true" /> Suất chiếu{" "}
            {formatDateTimeHoChiMinh(showtime.startsAt)}
          </span>
        )}
      </div>
    </div>
  );
}
