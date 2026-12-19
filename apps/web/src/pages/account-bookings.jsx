import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Film,
  LogIn,
  RotateCcw,
  Search,
  Ticket,
} from "lucide-react";
import { Button } from "../components/ui/button";
import { StatePanel } from "../components/ui/state-panel";
import { StatusBadge } from "../components/ui/status-badge";
import { TicketList } from "../components/booking/ticket-list";
import {
  cancelBooking,
  fetchBookingTickets,
  fetchMyBookings,
  generateIdempotencyKey,
} from "../lib/api";
import {
  describeFlowApiError,
  formatDateTimeHoChiMinh,
  getBookingStatusMeta,
} from "../lib/booking-flow";
import { formatCurrencyVnd } from "../lib/seat-booking";
import { parsePositivePage } from "../lib/validation";
import { useAuth } from "../state/auth-context";
import { BOOKING_ACTIONS, useBooking } from "../state/booking-store";

const PAGE_SIZE = 10;

function BookingHistoryTicketsDrawer({ bookingId, bookingCode, accessToken }) {
  const ticketsQuery = useQuery({
    queryKey: ["account-booking-tickets", bookingId],
    queryFn: ({ signal }) =>
      fetchBookingTickets(bookingId, {
        page: 1,
        pageSize: 50,
        accessToken: accessToken || undefined,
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
  const { accessToken, user, status: authStatus } = useAuth();
  const { dispatch } = useBooking();
  const [searchParams, setSearchParams] = useSearchParams();
  const page = parsePositivePage(searchParams.get("page") ?? "1");

  const [expandedBookingId, setExpandedBookingId] = useState(null);
  const [confirmCancelId, setConfirmCancelId] = useState(null);
  const [cancelErrorById, setCancelErrorById] = useState({});
  const cancelKeysRef = useRef(new Map());

  const isAuthenticated = Boolean(accessToken);
  const queryKey = ["my-bookings", user?.id ?? "me", page, PAGE_SIZE];

  const bookingsQuery = useQuery({
    queryKey,
    queryFn: ({ signal }) =>
      fetchMyBookings(
        { page, pageSize: PAGE_SIZE, accessToken: accessToken || undefined },
        { signal },
      ),
    enabled: isAuthenticated,
    staleTime: 15_000,
  });

  const cancelMutation = useMutation({
    mutationFn: async (bookingId) => {
      if (!cancelKeysRef.current.has(bookingId)) {
        cancelKeysRef.current.set(bookingId, generateIdempotencyKey());
      }
      return cancelBooking(bookingId, {
        idempotencyKey: cancelKeysRef.current.get(bookingId),
        accessToken: accessToken || undefined,
      });
    },
    onSuccess: (updatedBooking, bookingId) => {
      cancelKeysRef.current.delete(bookingId);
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
            item.id === updatedBooking.id ? updatedBooking : item,
          ),
        };
      });
    },
    onError: (err, bookingId) => {
      if (err?.status >= 400 && err?.status < 500 && err?.status !== 429) {
        cancelKeysRef.current.delete(bookingId);
      }
      setCancelErrorById((prev) => ({
        ...prev,
        [bookingId]: describeFlowApiError(err, "booking"),
      }));
      if (err?.status === 409) {
        bookingsQuery.refetch();
      }
    },
  });

  const bookings = bookingsQuery.data?.data ?? [];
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

  function changePage(nextPage) {
    const next = new URLSearchParams(searchParams);
    if (nextPage <= 1) next.delete("page");
    else next.set("page", String(nextPage));
    setSearchParams(next);
  }

  const isAuthChecking = authStatus === "checking";
  const isAuthRequired =
    (!isAuthChecking && !isAuthenticated) ||
    (bookingsQuery.isError &&
      (bookingsQuery.error?.status === 401 || bookingsQuery.error?.status === 403));

  return (
    <div className="container seat-booking-page">
      <div className="page-heading seat-page-heading">
        <p className="eyebrow">CINEMA / TÀI KHOẢN</p>
        <h1>Lịch sử đặt vé</h1>
        <p>Theo dõi các đơn đặt vé, trạng thái thanh toán và chi tiết vé điện tử của bạn.</p>
      </div>

      {user && (
        <div className="account-identity-bar" role="status">
          <span>
            Đang đăng nhập với tài khoản <strong>{user.fullName}</strong> ({user.email})
          </span>
        </div>
      )}

      {isAuthChecking || (isAuthenticated && (bookingsQuery.isPending || isOutOfRangePage)) ? (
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
      ) : isAuthRequired ? (
        <section className="state-panel" role="alert">
          <span className="empty-icon">
            <LogIn size={28} aria-hidden="true" />
          </span>
          <h2>Đăng nhập để xem lịch sử đặt vé</h2>
          <p>
            Trang này hiển thị các đơn đặt vé gắn với tài khoản khách hàng. Nếu bạn đặt vé với tư
            cách khách vãng lai, hãy sử dụng mục Tra cứu vé bằng mã đặt chỗ và email.
          </p>
          <div className="state-actions">
            <Button asChild>
              <Link to="/auth/login">
                <LogIn size={16} aria-hidden="true" /> Đăng nhập
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/booking-lookup">
                <Search size={16} aria-hidden="true" /> Tra cứu vé khách vãng lai
              </Link>
            </Button>
          </div>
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
              <Link to="/booking-lookup">Tra cứu bằng mã đặt chỗ</Link>
            </Button>
          </div>
        </section>
      ) : bookings.length === 0 ? (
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
      ) : (
        <>
          <div className="catalog-summary" aria-live="polite">
            <span>
              Hiển thị <strong>{bookings.length}</strong> / <strong>{pagination.total}</strong> đơn
              đặt vé
            </span>
            {bookingsQuery.isFetching && <span className="muted">Đang cập nhật…</span>}
          </div>

          <div className="history-list">
            {bookings.map((booking) => {
              const statusMeta = getBookingStatusMeta(booking.status);
              const isExpanded = expandedBookingId === booking.id;
              const isConfirmingCancel = confirmCancelId === booking.id;
              const cancelErr = cancelErrorById[booking.id];

              return (
                <article key={booking.id} className="booking-card history-card">
                  <div className="history-card-top">
                    <div className="history-card-title">
                      <span className="seat-booking-code">{booking.bookingCode}</span>
                      <StatusBadge tone={statusMeta.tone}>
                        {statusMeta.label}
                      </StatusBadge>
                    </div>
                    <strong className="seat-total-price">
                      {formatCurrencyVnd(booking.total)}
                    </strong>
                  </div>

                  <div className="history-card-meta">
                    <span>{booking.seatIds.length} ghế</span>
                    <span>Tạo lúc {formatDateTimeHoChiMinh(booking.createdAt) || "—"}</span>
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
                    {booking.status === "confirmed" && (
                      <>
                        <Button
                          type="button"
                          variant="outline"
                          aria-expanded={isExpanded}
                          onClick={() =>
                            setExpandedBookingId(isExpanded ? null : booking.id)
                          }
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

                    {booking.canCancel && !isConfirmingCancel && (
                      <Button
                        type="button"
                        variant="danger-outline"
                        onClick={() => setConfirmCancelId(booking.id)}
                      >
                        Hủy đặt vé
                      </Button>
                    )}
                  </div>

                  {isConfirmingCancel && booking.canCancel && (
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

                  {isExpanded && booking.status === "confirmed" && (
                    <BookingHistoryTicketsDrawer
                      bookingId={booking.id}
                      bookingCode={booking.bookingCode}
                      accessToken={accessToken}
                    />
                  )}
                </article>
              );
            })}
          </div>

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
    </div>
  );
}
