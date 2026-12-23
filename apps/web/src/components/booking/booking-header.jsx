import { Link } from "react-router";
import { AlertCircle, ArrowLeft, Check, Clock, ShieldCheck } from "lucide-react";
import { Button } from "../ui/button";
import { StatePanel } from "../ui/state-panel";
import { StatusBadge } from "../ui/status-badge";
import { formatTimeHoChiMinh } from "../../lib/seat-booking";
import { getBookingStatusMeta } from "../../lib/booking-flow";
import { BOOKING_STEPS } from "../../lib/booking-hooks";
import { useAuth } from "../../state/auth-context";

export function BookingStepHeader({
  showtimeId,
  activeStep,
  title,
  description,
  backTo = "/showtimes",
  backLabel = "Quay lại lịch chiếu",
  booking,
  countdown,
  showtimeMeta,
}) {
  const statusMeta = booking ? getBookingStatusMeta(booking.status) : null;
  const activeIndex = BOOKING_STEPS.findIndex(([step]) => step === activeStep);

  return (
    <>
      <Link className="back-link" to={backTo}>
        <ArrowLeft size={16} aria-hidden="true" /> {backLabel}
      </Link>

      <div className="page-heading seat-page-heading">
        <p className="eyebrow">CINEMA / ĐẶT VÉ</p>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>

      <nav className="booking-steps" aria-label="Các bước đặt vé">
        <ol className="booking-steps-list">
          {BOOKING_STEPS.map(([step, label], index) => {
            const isCurrent = step === activeStep;
            const isCompleted = activeIndex > index;
            return (
              <li
                key={step}
                className={`booking-step-item${isCompleted ? " is-done" : ""}${isCurrent ? " is-current" : ""}`}
              >
                <Link
                  to={`/booking/${encodeURIComponent(showtimeId || "demo-showtime")}/${step}`}
                  aria-current={isCurrent ? "step" : undefined}
                >
                  {isCompleted && (
                    <span className="booking-step-check" aria-hidden="true">
                      <Check size={12} strokeWidth={3} />
                    </span>
                  )}
                  <span>{label}</span>
                </Link>
              </li>
            );
          })}
        </ol>
      </nav>

      {(booking || showtimeMeta) && (
        <div className="booking-context-bar" aria-live="polite">
          <div className="booking-context-info">
            {showtimeMeta?.movieTitle && (
              <strong className="booking-context-movie">{showtimeMeta.movieTitle}</strong>
            )}
            {showtimeMeta?.cinemaName && (
              <span className="booking-context-meta">
                {showtimeMeta.cinemaName}
                {showtimeMeta.roomName ? ` · ${showtimeMeta.roomName}` : ""}
                {showtimeMeta.format ? ` · ${showtimeMeta.format}` : ""}
              </span>
            )}
            {statusMeta && (
              <StatusBadge tone={statusMeta.tone}>{statusMeta.label}</StatusBadge>
            )}
          </div>

          {countdown &&
            !countdown.expired &&
            booking?.status !== "confirmed" &&
            booking?.status !== "cancelled" && (
              <span
                className={`seat-countdown-pill${countdown.remainingSeconds <= 60 ? " is-urgent" : ""}`}
                aria-label={`Thời gian giữ ghế còn lại ${countdown.formatted}`}
              >
                <Clock size={14} aria-hidden="true" />
                Còn {countdown.formatted}
                {booking?.expiresAt && (
                  <span className="sr-only">
                    {" "}
                    (hết hạn lúc {formatTimeHoChiMinh(booking.expiresAt)})
                  </span>
                )}
              </span>
            )}
        </div>
      )}
    </>
  );
}

export function MissingHoldPanel({
  showtimeId,
  validShowtimeId,
  expired = false,
}) {
  const { user } = useAuth();
  return (
    <StatePanel
      role="alert"
      tone={expired ? "warning" : "neutral"}
      icon={
        expired ? (
          <Clock size={28} aria-hidden="true" />
        ) : (
          <AlertCircle size={28} aria-hidden="true" />
        )
      }
      title={
        !validShowtimeId
          ? "Mã suất chiếu không hợp lệ"
          : expired
            ? "Phiên giữ ghế đã hết hạn"
            : "Chưa có phiên giữ ghế đang hoạt động"
      }
      description={
        !validShowtimeId
          ? "Định dạng mã suất chiếu trên đường dẫn không hợp lệ. Vui lòng chọn lại từ trang lịch chiếu."
          : expired
            ? "Thời gian giữ ghế tạm thời (5 phút) đã kết thúc. Vui lòng quay lại chọn ghế để tạo phiên giữ chỗ mới."
            : "Phiên giữ ghế (guest token) chỉ được lưu trong bộ nhớ trình duyệt. Hãy chọn và giữ ghế trước khi tiếp tục, hoặc tra cứu lại vé đã xác nhận."
      }
      actions={
        <>
          {validShowtimeId && (
            <Button asChild>
              <Link to={`/booking/${encodeURIComponent(showtimeId)}/seats`}>
                Quay lại chọn ghế
              </Link>
            </Button>
          )}
          <Button asChild variant={validShowtimeId ? "outline" : "default"}>
            <Link to="/showtimes">Xem lịch chiếu</Link>
          </Button>
          <Button asChild variant="outline">
            <Link to={user ? "/account/bookings" : "/booking-lookup"}>
              {user ? "Lịch sử đặt vé" : "Tra cứu vé"}
            </Link>
          </Button>
        </>
      }
    />
  );
}

export function GuestTokenMemoryNote({ visible }) {
  if (!visible) return null;
  return (
    <p className="seat-security-note">
      <ShieldCheck size={15} aria-hidden="true" />
      <span>
        Phiên khách (guest token) chỉ được giữ trong bộ nhớ phiên này, không lưu vào URL hay
        localStorage.
      </span>
    </p>
  );
}
