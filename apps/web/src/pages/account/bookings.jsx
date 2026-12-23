import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  CalendarClock,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Film,
  MapPin,
  RotateCcw,
  Ticket,
} from "lucide-react";
import { Button } from "../../components/ui/button";
import { StatePanel } from "../../components/ui/state-panel";
import { StatusBadge } from "../../components/ui/status-badge";
import { TicketList } from "../../components/booking/ticket-list";
import {
  cancelBooking,
  fetchBookingTickets,
  fetchMyBookings,
  generateIdempotencyKey,
} from "../../lib/api";
import {
  describeFlowApiError,
  formatDateTimeHoChiMinh,
  getBookingStatusMeta,
} from "../../lib/booking-flow";
import { formatCurrencyVnd } from "../../lib/seat-booking";
import { parsePositivePage } from "../../lib/validation";
import { useAuth } from "../../state/auth-context";
import { BOOKING_ACTIONS, useBooking } from "../../state/booking-store";

const PAGE_SIZE = 10;
const EMPTY_BOOKINGS = [];

const CATEGORY_TABS = [
  { key: "all", label: "Tất cả đơn" },
  { key: "active", label: "Còn hiệu lực" },
  { key: "used", label: "Vé đã dùng" },
  { key: "cancelled", label: "Đơn hủy" },
  { key: "expired", label: "Hết thời hạn" },
];

const VALID_CATEGORIES = new Set(CATEGORY_TABS.map((item) => item.key));

function resolveEffectiveStatus(booking, nowMs = Date.now()) {
  if (
    (booking.status === "held" || booking.status === "pending_payment") &&
    booking.expiresAt &&
    Date.parse(booking.expiresAt) <= nowMs
  ) {
    return "expired";
  }
  if (booking.effectiveStatus) return booking.effectiveStatus;
  return booking.status;
}

function isBookingCancellable(booking, nowMs = Date.now()) {
  if (!booking.canCancel) return false;
  if (
    (booking.status === "held" || booking.status === "pending_payment") &&
    booking.expiresAt &&
    Date.parse(booking.expiresAt) <= nowMs
  ) {
    return false;
  }
  if (
    booking.status === "confirmed" &&
    booking.showtime?.startsAt &&
    Date.parse(booking.showtime.startsAt) <= nowMs + 60 * 60_000
  ) {
    return false;
  }
  return true;
}

function resolveBookingBadges(booking, nowMs = Date.now()) {
  const effectiveStatus = resolveEffectiveStatus(booking, nowMs);
  if (effectiveStatus === "confirmed") {
    if (booking.usageStatus === "used") {
      return {
        primary: { label: "Đã sử dụng", tone: "info" },
        secondary:
          booking.ticketCount > 0
            ? { label: `Check-in ${booking.checkedInCount}/${booking.ticketCount} vé`, tone: "neutral" }
            : null,
      };
    }
    if (booking.usageStatus === "partial") {
      return {
        primary: { label: "Đã xác nhận", tone: "success" },
        secondary: {
          label: `Đã sử dụng ${booking.checkedInCount}/${booking.ticketCount} vé`,
          tone: "info",
        },
      };
    }
  }
  const meta = getBookingStatusMeta(effectiveStatus);
  return {
    primary: { label: meta.label, tone: meta.tone },
    secondary: null,
  };
}

function BookingHistoryTicketsDrawer({ bookingId, bookingCode, accessToken }) {
  const ticketsQuery = useQuery({
    queryKey: ["account-booking-tickets", bookingId],
    queryFn: ({ signal }) =>
      fetchBookingTickets(bookingId, {
        page: 1,
        pageSize: 50,
        accessToken: accessToken || undefined,
        authMode: "account",
        signal,
      }),
    enabled: Boolean(accessToken),
    staleTime: 15_000,
  });

  if (ticketsQuery.isPending) {
    return (
      <div className="history-tickets-drawer" role="status">
        Đang tải chi tiết vé điện tử…
      </div>
    );
  }

  if (ticketsQuery.isError) {
    return (
      <div className="history-tickets-drawer" role="alert">
        <p className="field-error">
          {describeFlowApiError(ticketsQuery.error, "booking").message}
        </p>
        <Button
          type="button"
          variant="outline"
          onClick={() => ticketsQuery.refetch()}
        >
          <RotateCcw size={14} aria-hidden="true" /> Thử lại
        </Button>
      </div>
    );
  }

  return (
    <div className="history-tickets-drawer">
      <TicketList
        tickets={ticketsQuery.data?.data ?? []}
        bookingCode={bookingCode}
      />
    </div>
  );
}

export function Component() {
  const queryClient = useQueryClient();
  const { accessToken, user, getSessionSnapshot, isSessionCurrent } = useAuth();
  const { dispatch } = useBooking();
  const [searchParams, setSearchParams] = useSearchParams();

  const rawCategory = searchParams.get("category") ?? "all";
  const category = VALID_CATEGORIES.has(rawCategory) ? rawCategory : "all";
  const page = parsePositivePage(searchParams.get("page") ?? "1");

  const [expandedBookingId, setExpandedBookingId] = useState(null);
  const [confirmCancelId, setConfirmCancelId] = useState(null);
  const [cancelErrorById, setCancelErrorById] = useState({});
  const [showExpiredInAll, setShowExpiredInAll] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const cancelKeysRef = useRef(new Map());

  const userId = user?.id ?? "me";
  const isAuthenticated = Boolean(accessToken);
  const queryKey = ["my-bookings", userId, category, page, PAGE_SIZE];

  const bookingsQuery = useQuery({
    queryKey,
    queryFn: ({ signal }) =>
      fetchMyBookings(
        {
          page,
          pageSize: PAGE_SIZE,
          category,
          accessToken: accessToken || undefined,
        },
        { signal },
      ),
    enabled: isAuthenticated,
    staleTime: 15_000,
  });

  const cancelMutation = useMutation({
    mutationFn: async (bookingId) => {
      const snapshot = getSessionSnapshot?.();
      if (!cancelKeysRef.current.has(bookingId)) {
        cancelKeysRef.current.set(bookingId, generateIdempotencyKey());
      }
      const updatedBooking = await cancelBooking(bookingId, {
        idempotencyKey: cancelKeysRef.current.get(bookingId),
        accessToken: accessToken || undefined,
        authMode: "account",
      });
      return { updatedBooking, snapshot };
    },
    onSuccess: ({ updatedBooking, snapshot }, bookingId) => {
      cancelKeysRef.current.delete(bookingId);
      if (isSessionCurrent && !isSessionCurrent(snapshot)) return;
      setConfirmCancelId(null);
      setCancelErrorById((prev) => {
        const next = { ...prev };
        delete next[bookingId];
        return next;
      });
      if (expandedBookingId === bookingId) {
        setExpandedBookingId(null);
      }
      queryClient.removeQueries({ queryKey: ["account-booking-tickets", bookingId] });
      queryClient.invalidateQueries({ queryKey: ["seat-map"] });
      dispatch({
        type: BOOKING_ACTIONS.SYNC_BOOKING,
        booking: updatedBooking,
      });
      queryClient.setQueryData(queryKey, (previous) => {
        if (!previous?.data) return previous;
        return {
          ...previous,
          data: previous.data.map((item) =>
            item.id === updatedBooking.id
              ? { ...item, ...updatedBooking, effectiveStatus: updatedBooking.status }
              : item,
          ),
        };
      });
      queryClient.invalidateQueries({ queryKey: ["my-bookings", userId] });
    },
    onError: (err, bookingId) => {
      if (err?.status >= 400 && err?.status < 500 && err?.status !== 429) {
        cancelKeysRef.current.delete(bookingId);
      }
      if (err?.code === "AUTH_SESSION_CHANGED") return;
      setCancelErrorById((prev) => ({
        ...prev,
        [bookingId]: describeFlowApiError(err, "booking"),
      }));
      if (err?.status === 409) {
        bookingsQuery.refetch();
      }
    },
  });

  const bookings = bookingsQuery.data?.data ?? EMPTY_BOOKINGS;

  useEffect(() => {
    let nearestDeadlineMs = Number.POSITIVE_INFINITY;
    for (const item of bookings) {
      if (item.status === "held" || item.status === "pending_payment") {
        const parsed = Date.parse(item.expiresAt ?? "");
        if (Number.isFinite(parsed) && parsed > nowMs && parsed < nearestDeadlineMs) {
          nearestDeadlineMs = parsed;
        }
      }
    }
    if (!Number.isFinite(nearestDeadlineMs)) return undefined;
    const delayMs = Math.max(50, Math.min(2_147_483_647, nearestDeadlineMs - Date.now() + 200));
    const timer = setTimeout(() => {
      setNowMs(Date.now());
      queryClient.invalidateQueries({ queryKey: ["my-bookings", userId] });
    }, delayMs);
    return () => clearTimeout(timer);
  }, [bookings, nowMs, queryClient, userId]);
  const summary = bookingsQuery.data?.summary ?? null;
  const pagination = bookingsQuery.data?.pagination ?? {
    page,
    pageSize: PAGE_SIZE,
    total: 0,
  };
  const totalPages = Math.max(
    1,
    Math.ceil(pagination.total / (pagination.pageSize || PAGE_SIZE)),
  );
  const isOutOfRangePage =
    !bookingsQuery.isPending &&
    !bookingsQuery.isError &&
    pagination.total > 0 &&
    page > totalPages;

  useEffect(() => {
    if (!isOutOfRangePage) return;
    const next = new URLSearchParams(searchParams);
    if (totalPages <= 1) next.delete("page");
    else next.set("page", String(totalPages));
    setSearchParams(next, { replace: true });
  }, [isOutOfRangePage, searchParams, setSearchParams, totalPages]);

  function changeCategory(nextCategory) {
    const next = new URLSearchParams(searchParams);
    next.delete("page");
    if (nextCategory === "all") next.delete("category");
    else next.set("category", nextCategory);
    setExpandedBookingId(null);
    setConfirmCancelId(null);
    setSearchParams(next);
  }

  function changePage(nextPage) {
    const next = new URLSearchParams(searchParams);
    if (nextPage <= 1) next.delete("page");
    else next.set("page", String(nextPage));
    setSearchParams(next);
  }

  function renderBookingCard(booking, { muted = false } = {}) {
    const effectiveStatus = resolveEffectiveStatus(booking, nowMs);
    const canCancel = isBookingCancellable(booking, nowMs);
    const badges = resolveBookingBadges(booking, nowMs);
    const isExpanded = expandedBookingId === booking.id;
    const isConfirmingCancel = confirmCancelId === booking.id;
    const cancelErr = cancelErrorById[booking.id];
    const showtime = booking.showtime ?? null;

    return (
      <article
        key={booking.id}
        className={`booking-card history-card${muted ? " history-card-expired" : ""}`}
      >
        <div className="history-card-top">
          <div className="history-card-title">
            <span className="seat-booking-code">{booking.bookingCode}</span>
            <StatusBadge tone={badges.primary.tone}>{badges.primary.label}</StatusBadge>
            {badges.secondary && (
              <StatusBadge tone={badges.secondary.tone}>{badges.secondary.label}</StatusBadge>
            )}
          </div>
          <strong className="seat-total-price">{formatCurrencyVnd(booking.total)}</strong>
        </div>

        {showtime && (
          <div className="history-showtime-block">
            <div className="history-showtime-movie">
              <strong>{showtime.movieTitle}</strong>
              {showtime.format && (
                <span className="history-format-pill">{showtime.format}</span>
              )}
              {showtime.ageRating && (
                <span className="history-age-pill">{showtime.ageRating}</span>
              )}
            </div>
            <div className="history-showtime-details">
              <span>
                <MapPin size={13} aria-hidden="true" /> {showtime.cinemaName} · {showtime.roomName}
              </span>
              <span>
                <CalendarClock size={13} aria-hidden="true" /> Suất chiếu{" "}
                {formatDateTimeHoChiMinh(showtime.startsAt) || "—"}
              </span>
            </div>
          </div>
        )}

        <div className="history-card-meta">
          <span>{booking.seatIds.length} ghế</span>
          <span>Đặt lúc {formatDateTimeHoChiMinh(booking.createdAt) || "—"}</span>
          {booking.combos?.length > 0 && (
            <span>
              Combo:{" "}
              {booking.combos
                .map((c) => `${c.name || `Combo #${c.comboId.slice(-6)}`} × ${c.quantity}`)
                .join(", ")}
            </span>
          )}
        </div>

        {cancelErr && (
          <div className="seat-alert seat-alert-error" role="alert">
            <AlertCircle size={16} aria-hidden="true" className="seat-alert-icon" />
            <div className="seat-alert-body">
              <p>{cancelErr.message}</p>
              {cancelErr.requestId && (
                <p className="seat-alert-meta">Mã lỗi: {cancelErr.requestId}</p>
              )}
            </div>
          </div>
        )}

        <div className="result-actions-bar">
          {effectiveStatus === "confirmed" && (
            <>
              <Button
                type="button"
                variant="outline"
                aria-expanded={isExpanded}
                onClick={() => setExpandedBookingId(isExpanded ? null : booking.id)}
              >
                <Ticket size={15} aria-hidden="true" />
                {isExpanded ? "Ẩn chi tiết vé" : "Xem chi tiết vé"}
                {isExpanded ? (
                  <ChevronUp size={15} aria-hidden="true" />
                ) : (
                  <ChevronDown size={15} aria-hidden="true" />
                )}
              </Button>

              <Button asChild variant="outline">
                <Link
                  to={`/bookings/${encodeURIComponent(booking.id)}/success`}
                  state={{ fromAccount: true }}
                >
                  Trang kết quả
                </Link>
              </Button>
            </>
          )}

          {(effectiveStatus === "held" || effectiveStatus === "pending_payment") && (
            <Button asChild variant="outline">
              <Link
                to={`/bookings/${encodeURIComponent(booking.id)}/success`}
                state={{ fromAccount: true }}
              >
                <Clock size={15} aria-hidden="true" /> Xem trạng thái đơn
              </Link>
            </Button>
          )}

          {canCancel && !isConfirmingCancel && (
            <Button
              type="button"
              variant="danger-outline"
              onClick={() => setConfirmCancelId(booking.id)}
            >
              Hủy đặt vé
            </Button>
          )}
        </div>

        {isConfirmingCancel && canCancel && (
          <div
            className="cancel-confirm-box"
            role="alertdialog"
            aria-label={`Xác nhận hủy đơn ${booking.bookingCode}`}
          >
            <p>
              Bạn có chắc muốn hủy đơn đặt vé <strong>{booking.bookingCode}</strong>?
            </p>
            <div className="cancel-confirm-actions">
              <Button
                type="button"
                variant="outline"
                autoFocus
                disabled={cancelMutation.isPending}
                onClick={() => setConfirmCancelId(null)}
              >
                Giữ lại
              </Button>
              <Button
                type="button"
                variant="danger"
                disabled={cancelMutation.isPending}
                onClick={() => cancelMutation.mutate(booking.id)}
              >
                {cancelMutation.isPending && cancelMutation.variables === booking.id
                  ? "Đang hủy…"
                  : "Xác nhận hủy vé"}
              </Button>
            </div>
          </div>
        )}

        {isExpanded && effectiveStatus === "confirmed" && (
          <BookingHistoryTicketsDrawer
            bookingId={booking.id}
            bookingCode={booking.bookingCode}
            accessToken={accessToken}
          />
        )}
      </article>
    );
  }

  const primaryBookings =
    category === "all"
      ? bookings.filter((item) => resolveEffectiveStatus(item, nowMs) !== "expired")
      : bookings;
  const expiredBookingsInAll =
    category === "all"
      ? bookings.filter((item) => resolveEffectiveStatus(item, nowMs) === "expired")
      : [];

  const totalAccountBookings = summary?.all ?? pagination.total;

  return (
    <section className="account-page">
      <div className="page-heading seat-page-heading">
        <p className="eyebrow">CINEMA / TÀI KHOẢN</p>
        <h1>Lịch sử đặt vé</h1>
        <p>
          Theo dõi các đơn đặt vé thuộc tài khoản của bạn, ưu tiên hiển thị vé còn hiệu lực và vé
          điện tử QR.
        </p>
      </div>

      <div className="history-filter-bar" role="group" aria-label="Lọc lịch sử đặt vé theo trạng thái">
        {CATEGORY_TABS.map((tab) => {
          const isSelected = category === tab.key;
          const count = summary ? summary[tab.key] : undefined;
          return (
            <button
              key={tab.key}
              type="button"
              className={`history-filter-chip${isSelected ? " is-active" : ""}`}
              aria-pressed={isSelected}
              onClick={() => changeCategory(tab.key)}
            >
              <span>{tab.label}</span>
              {typeof count === "number" && (
                <span className="history-filter-count">{count}</span>
              )}
            </button>
          );
        })}
      </div>

      {!isAuthenticated || bookingsQuery.isPending || isOutOfRangePage ? (
        <section
          className="history-list"
          role="status"
          aria-label="Đang tải lịch sử đặt vé"
        >
          <p className="sr-only">Đang tải lịch sử đặt vé...</p>
          {Array.from({ length: 3 }).map((_, idx) => (
            <div key={idx} className="booking-card" aria-hidden="true">
              <div className="skeleton-line short" />
              <div className="skeleton-line title" />
              <div className="skeleton-line" />
            </div>
          ))}
        </section>
      ) : bookingsQuery.isError ? (
        <section className="state-panel" role="alert">
          <span className="empty-icon">
            <AlertCircle size={28} aria-hidden="true" />
          </span>
          <h2>Không thể tải lịch sử đặt vé</h2>
          <p>{describeFlowApiError(bookingsQuery.error, "account").message}</p>
          {bookingsQuery.error?.requestId && (
            <p className="muted">Mã tra cứu lỗi: {bookingsQuery.error.requestId}</p>
          )}
          <div className="state-actions">
            <Button type="button" onClick={() => bookingsQuery.refetch()}>
              <RotateCcw size={16} aria-hidden="true" /> Thử lại
            </Button>
            <Button asChild variant="outline">
              <Link to="/showtimes">Xem lịch chiếu</Link>
            </Button>
          </div>
        </section>
      ) : bookings.length === 0 ? (
        category !== "all" && totalAccountBookings > 0 ? (
          <StatePanel
            role="status"
            tone="neutral"
            icon={<Ticket size={28} aria-hidden="true" />}
            title="Không có đơn đặt vé trong nhóm này"
            description="Thử chuyển sang nhóm trạng thái khác để xem toàn bộ lịch sử đặt vé của tài khoản."
            actions={
              <Button type="button" variant="outline" onClick={() => changeCategory("all")}>
                Xem tất cả đơn ({totalAccountBookings})
              </Button>
            }
          />
        ) : (
          <StatePanel
            role="status"
            tone="neutral"
            icon={<Ticket size={28} aria-hidden="true" />}
            title="Bạn chưa có đơn đặt vé nào"
            description="Khám phá phim đang chiếu và chọn suất chiếu phù hợp để đặt vé đầu tiên của bạn."
            actions={
              <>
                <Button asChild>
                  <Link to="/showtimes">Xem lịch chiếu</Link>
                </Button>
                <Button asChild variant="outline">
                  <Link to="/movies">
                    <Film size={16} aria-hidden="true" /> Khám phá phim
                  </Link>
                </Button>
              </>
            }
          />
        )
      ) : (
        <>
          <div className="catalog-summary" aria-live="polite">
            <span>
              Hiển thị <strong>{bookings.length}</strong> / <strong>{pagination.total}</strong> đơn
              đặt vé
            </span>
            {bookingsQuery.isFetching && <span className="muted">Đang cập nhật…</span>}
          </div>

          {primaryBookings.length > 0 && (
            <div className="history-list">
              {primaryBookings.map((booking) =>
                renderBookingCard(booking, {
                  muted: resolveEffectiveStatus(booking, nowMs) === "expired",
                }),
              )}
            </div>
          )}

          {category === "all" && expiredBookingsInAll.length > 0 && (
            <section
              className="history-expired-section"
              aria-label="Đơn giữ ghế đã hết hạn"
            >
              {primaryBookings.length > 0 ? (
                <>
                  <div className="history-expired-banner">
                    <div>
                      <strong>
                        Phiên giữ ghế đã hết hạn ({expiredBookingsInAll.length})
                      </strong>
                      <p>
                        Các phiên giữ ghế chưa hoàn tất thanh toán được thu gọn để ưu tiên hiển thị
                        vé có giá trị sử dụng.
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      aria-expanded={showExpiredInAll}
                      onClick={() => setShowExpiredInAll((prev) => !prev)}
                    >
                      {showExpiredInAll ? (
                        <>
                          Ẩn đơn hết hạn <ChevronUp size={15} aria-hidden="true" />
                        </>
                      ) : (
                        <>
                          Hiện đơn hết hạn ({expiredBookingsInAll.length}){" "}
                          <ChevronDown size={15} aria-hidden="true" />
                        </>
                      )}
                    </Button>
                  </div>
                  {showExpiredInAll && (
                    <div className="history-list history-expired-list">
                      {expiredBookingsInAll.map((booking) =>
                        renderBookingCard(booking, { muted: true }),
                      )}
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div className="history-expired-banner">
                    <div>
                      <strong>Phiên giữ ghế đã hết hạn</strong>
                      <p>
                        Các đơn giữ ghế này đã hết thời gian chờ thanh toán và không còn hiệu lực
                        sử dụng.
                      </p>
                    </div>
                  </div>
                  <div className="history-list history-expired-list">
                    {expiredBookingsInAll.map((booking) =>
                      renderBookingCard(booking, { muted: true }),
                    )}
                  </div>
                </>
              )}
            </section>
          )}

          {totalPages > 1 && (
            <nav className="pagination-bar" aria-label="Phân trang lịch sử đặt vé">
              <Button
                type="button"
                variant="outline"
                disabled={page <= 1}
                onClick={() => changePage(page - 1)}
              >
                <ChevronLeft size={16} aria-hidden="true" /> Trang trước
              </Button>
              <span className="pagination-info" aria-current="page">
                Trang {page} / {totalPages}
              </span>
              <Button
                type="button"
                variant="outline"
                disabled={page >= totalPages}
                onClick={() => changePage(page + 1)}
              >
                Trang sau <ChevronRight size={16} aria-hidden="true" />
              </Button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}
