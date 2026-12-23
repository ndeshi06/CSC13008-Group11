import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Loader2,
  Mail,
  RotateCcw,
  Search,
  ShieldAlert,
  Ticket,
  XCircle,
} from "lucide-react";
import { Button } from "../components/ui/button";
import { StatePanel } from "../components/ui/state-panel";
import { StatusBadge } from "../components/ui/status-badge";
import { TicketList } from "../components/booking/ticket-list";
import {
  cancelBooking,
  fetchBooking,
  fetchBookingTickets,
  generateIdempotencyKey,
  reconcileCancelledPaymentReturn,
} from "../lib/api";
import {
  BOOKING_CONFIRM_POLL_INTERVAL_MS,
  BOOKING_CONFIRM_TIMEOUT_MS,
  describeFlowApiError,
  formatDateTimeHoChiMinh,
  getBookingStatusMeta,
} from "../lib/booking-flow";
import { useDocumentVisibility } from "../lib/booking-hooks";
import { isUnrecoverableBookingAccessError } from "../lib/payment-flow";
import { formatCurrencyVnd } from "../lib/seat-booking";
import { isUuid } from "../lib/validation";
import { useAuth } from "../state/auth-context";
import { BOOKING_ACTIONS, useBooking } from "../state/booking-store";

export function Component() {
  const { bookingId = "" } = useParams();
  const { search } = useLocation();
  const { user } = useAuth();
  const recoveryDestination = user
    ? { to: "/account/bookings", label: "Đi tới Lịch sử đặt vé" }
    : { to: "/booking-lookup", label: "Đi tới Tra cứu vé" };
  const searchParams = new URLSearchParams(search);
  const checkout = searchParams.get("checkout");
  const paymentSessionId = searchParams.get("paymentSessionId");
  const paymentReturnExpiresAt = searchParams.get("paymentReturnExpiresAt");
  const paymentReturnSignature = searchParams.get("paymentReturnSignature");
  const returnReconcileRef = useRef(null);

  useEffect(() => {
    if (checkout !== "cancelled") {
      return;
    }

    if (typeof BroadcastChannel !== "undefined") {
      const channel = new BroadcastChannel("sepay-checkout");
      channel.postMessage({
        bookingId: bookingId.toLowerCase(),
        paymentSessionId,
      });
      channel.close();
    }

    if (
      !paymentSessionId ||
      !paymentReturnExpiresAt ||
      !paymentReturnSignature
    ) {
      return;
    }

    const returnKey = `${bookingId}:${paymentSessionId}:${paymentReturnSignature}`;
    if (returnReconcileRef.current === returnKey) return;
    returnReconcileRef.current = returnKey;

    void reconcileCancelledPaymentReturn(bookingId, paymentSessionId, {
      expiresAt: paymentReturnExpiresAt,
      signature: paymentReturnSignature,
    }).catch(() => {
      // Keep the return page usable if Core API is temporarily unavailable.
    });
  }, [
    bookingId,
    checkout,
    paymentReturnExpiresAt,
    paymentReturnSignature,
    paymentSessionId,
  ]);

  const checkoutTitle = {
    success: "Đã hoàn tất bước thanh toán",
    cancelled: "Bạn đã rời cổng thanh toán",
    error: "Cổng thanh toán báo lỗi",
  }[checkout];

  if (checkoutTitle) {
    return (
      <div className="container seat-booking-page">
        <div className="booking-card" role="status">
          <h1>{checkoutTitle}</h1>
          <p>
            Bạn có thể đóng tab này và quay lại tab đặt vé để xem trạng thái
            mới nhất.
          </p>
          <Button asChild variant="outline">
            <Link to={recoveryDestination.to}>{recoveryDestination.label}</Link>
          </Button>
        </div>
      </div>
    );
  }

  return <BookingResult />;
}

function BookingResult() {
  const { bookingId = "" } = useParams();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { accessToken, user, status: authStatus } = useAuth();
  const { state, dispatch } = useBooking();
  const recoveryLink = user
    ? { to: "/account/bookings", label: "Về Lịch sử đặt vé", moreLabel: "Xem lịch sử đặt vé" }
    : { to: "/booking-lookup", label: "Tra cứu vé", moreLabel: "Tra cứu vé khác" };

  const validBookingId = isUuid(bookingId);
  const normalizedBookingId = validBookingId ? bookingId.toLowerCase() : "";

  // Lấy token từ bộ nhớ (Context) nếu có: guestToken hoặc lookupToken — tuyệt đối không đọc từ URL/localStorage.
  const storedRecord = validBookingId
    ? state.bookingRecords[normalizedBookingId] ?? state.bookingRecords[bookingId] ?? null
    : null;
  const matchingActiveHold =
    validBookingId && state.activeHold?.booking?.id?.toLowerCase() === normalizedBookingId
      ? state.activeHold
      : null;
  const matchingLookup =
    validBookingId && state.lookupSession?.booking?.id?.toLowerCase() === normalizedBookingId
      ? state.lookupSession
      : null;

  const guestToken =
    storedRecord?.guestToken ?? matchingActiveHold?.guestToken ?? null;
  const lookupToken =
    storedRecord?.lookupToken ?? matchingLookup?.lookupToken ?? null;
  const fromAccount = Boolean(location.state?.fromAccount);
  const fromLookup = Boolean(location.state?.fromLookup);

  // Chọn đúng một cơ chế xác thực theo nguồn truy cập/booking đang xem; không gửi lẫn hoặc tự fallback sang token khác.
  const authMode = fromAccount
    ? "account"
    : fromLookup || Boolean(lookupToken)
      ? "lookup"
      : guestToken
        ? "guest"
        : accessToken
          ? "account"
          : null;

  const authRequestOptions =
    authMode === "account"
      ? { authMode: "account", accessToken: accessToken || undefined }
      : authMode === "lookup"
        ? { authMode: "lookup", lookupToken }
        : authMode === "guest"
          ? { authMode: "guest", guestToken }
          : {};

  const isCheckingAuth =
    authMode !== "lookup" &&
    authMode !== "guest" &&
    !guestToken &&
    !lookupToken &&
    authStatus === "checking";
  const canFetchWithCredentials = Boolean(
    authMode === "account"
      ? accessToken || fromAccount
      : authMode === "lookup"
        ? lookupToken
        : authMode === "guest"
          ? guestToken
          : false,
  );

  const isDocumentVisible = useDocumentVisibility();
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [cancelError, setCancelError] = useState(null);
  const [timedOutBookingId, setTimedOutBookingId] = useState(null);
  const [pendingPollCycle, setPendingPollCycle] = useState(0);
  const cancelKeyRef = useRef(null);

  const pendingPollTimedOut = Boolean(
    normalizedBookingId && timedOutBookingId === normalizedBookingId,
  );
  const bookingQueryKey = ["booking-result", normalizedBookingId, authMode ?? "none"];

  const bookingQuery = useQuery({
    queryKey: bookingQueryKey,
    queryFn: ({ signal }) =>
      fetchBooking(normalizedBookingId, {
        ...authRequestOptions,
        signal,
      }),
    enabled: validBookingId && canFetchWithCredentials,
    staleTime: 5_000,
    refetchIntervalInBackground: false,
    refetchInterval: (query) => {
      if (!isDocumentVisible || pendingPollTimedOut) return false;
      if (query.state.data?.status !== "pending_payment") return false;
      if (isUnrecoverableBookingAccessError(query.state.error)) return false;
      return BOOKING_CONFIRM_POLL_INTERVAL_MS;
    },
  });

  const booking = bookingQuery.data ?? null;
  const isConfirmed = booking?.status === "confirmed";
  const isPendingPayment = booking?.status === "pending_payment";
  const isPendingPollingActive = Boolean(
    isPendingPayment && canFetchWithCredentials && isDocumentVisible && !pendingPollTimedOut,
  );

  useEffect(() => {
    if (!isPendingPollingActive || !normalizedBookingId) {
      return undefined;
    }

    const timer = setTimeout(() => {
      setTimedOutBookingId(normalizedBookingId);
    }, BOOKING_CONFIRM_TIMEOUT_MS);

    return () => clearTimeout(timer);
  }, [isPendingPollingActive, normalizedBookingId, pendingPollCycle]);

  const ticketsQuery = useQuery({
    queryKey: ["booking-tickets", normalizedBookingId, authMode ?? "none"],
    queryFn: ({ signal }) =>
      fetchBookingTickets(normalizedBookingId, {
        page: 1,
        pageSize: 50,
        ...authRequestOptions,
        signal,
      }),
    enabled: Boolean(validBookingId && canFetchWithCredentials && isConfirmed),
    staleTime: 15_000,
  });

  const cancelMutation = useMutation({
    mutationFn: async () => {
      if (!cancelKeyRef.current) {
        cancelKeyRef.current = generateIdempotencyKey();
      }
      return cancelBooking(normalizedBookingId, {
        idempotencyKey: cancelKeyRef.current,
        ...authRequestOptions,
      });
    },
    onSuccess: (updatedBooking) => {
      cancelKeyRef.current = null;
      setShowCancelConfirm(false);
      setCancelError(null);
      queryClient.setQueryData(bookingQueryKey, updatedBooking);
      queryClient.removeQueries({ queryKey: ["booking-tickets", normalizedBookingId] });
      queryClient.invalidateQueries({ queryKey: ["seat-map"] });
      dispatch({
        type: BOOKING_ACTIONS.SYNC_BOOKING,
        booking: updatedBooking,
      });
    },
    onError: (err) => {
      if (err?.status >= 400 && err?.status < 500 && err?.status !== 429) {
        cancelKeyRef.current = null;
      }
      setCancelError(describeFlowApiError(err, "booking"));
      if (err?.status === 409) {
        bookingQuery.refetch();
      }
    },
  });

  const seatLabels = storedRecord?.seatLabels ?? matchingActiveHold?.seatLabels ?? [];
  const seatLabelById = {};
  if (booking?.seatIds && seatLabels.length === booking.seatIds.length) {
    booking.seatIds.forEach((seatId, idx) => {
      seatLabelById[seatId] = seatLabels[idx];
    });
  }

  const statusMeta = booking ? getBookingStatusMeta(booking.status) : null;

  return (
    <div className="container seat-booking-page">
      <Link
        className="back-link"
        to={fromAccount ? "/account/bookings" : fromLookup ? "/booking-lookup" : "/showtimes"}
      >
        <ArrowLeft size={16} aria-hidden="true" />{" "}
        {fromAccount
          ? "Quay lại lịch sử đặt vé"
          : fromLookup
            ? "Quay lại tra cứu vé"
            : "Quay lại lịch chiếu"}
      </Link>

      <div className="page-heading seat-page-heading">
        <p className="eyebrow">CINEMA / ĐẶT VÉ</p>
        <h1>Kết quả đặt vé</h1>
        <p>Trạng thái đơn đặt vé và vé điện tử được xác nhận trực tiếp từ Core API.</p>
      </div>

      {!validBookingId ? (
        <StatePanel
          role="alert"
          tone="danger"
          icon={<AlertCircle size={28} aria-hidden="true" />}
          title="Mã đơn đặt vé không hợp lệ"
          description="Đường dẫn không chứa mã đơn đặt vé hợp lệ. Hãy dùng mục Tra cứu vé bằng mã đặt chỗ và email để xem lại vé của bạn."
          actions={
            <>
              <Button asChild>
                <Link to={recoveryLink.to}>
                  {user ? (
                    <Ticket size={16} aria-hidden="true" />
                  ) : (
                    <Search size={16} aria-hidden="true" />
                  )}{" "}
                  {recoveryLink.label}
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link to="/movies">Khám phá phim</Link>
              </Button>
            </>
          }
        />
      ) : isCheckingAuth || (canFetchWithCredentials && bookingQuery.isPending) ? (
        <section className="booking-card" role="status" aria-label="Đang tải kết quả đặt vé">
          <p className="sr-only">Đang tải trạng thái đơn đặt vé từ máy chủ...</p>
          <div className="skeleton-line short" aria-hidden="true" />
          <div className="skeleton-line title" aria-hidden="true" />
          <div className="skeleton-line" aria-hidden="true" />
          <div className="skeleton-line" aria-hidden="true" />
        </section>
      ) : !canFetchWithCredentials ? (
        <StatePanel
          role="status"
          tone="neutral"
          icon={<ShieldAlert size={28} aria-hidden="true" />}
          title="Cần xác minh để xem chi tiết đơn đặt vé"
          description="Vì lý do bảo mật, mã truy cập khách (guest token) chỉ được lưu trong bộ nhớ phiên trình duyệt và không lưu trên đường dẫn hay bộ nhớ trình duyệt lâu dài. Hãy tra cứu lại bằng mã đặt chỗ và email hoặc đăng nhập để xem lịch sử đặt vé."
          actions={
            <>
              <Button asChild>
                <Link to="/booking-lookup">
                  <Search size={16} aria-hidden="true" /> Tra cứu vé bằng mã &amp; email
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link to="/account/bookings">Lịch sử đặt vé tài khoản</Link>
              </Button>
            </>
          }
        />
      ) : bookingQuery.isError || !booking ? (
        <StatePanel
          role="alert"
          tone="danger"
          icon={<AlertCircle size={28} aria-hidden="true" />}
          title={describeFlowApiError(bookingQuery.error, "booking").title}
          description={describeFlowApiError(bookingQuery.error, "booking").message}
          requestId={bookingQuery.error?.requestId}
          actions={
            <>
              <Button type="button" onClick={() => bookingQuery.refetch()}>
                <RotateCcw size={16} aria-hidden="true" /> Thử lại
              </Button>
              <Button asChild variant="outline">
                <Link to={recoveryLink.to}>{recoveryLink.label}</Link>
              </Button>
            </>
          }
        />
      ) : (
        <div className="result-layout">
          <section className="booking-card">
            {booking.status === "confirmed" && (
              <div className="payment-state-banner is-success" role="status">
                <CheckCircle2 size={26} aria-hidden="true" />
                <div>
                  <h2>Đặt vé thành công</h2>
                  <p>
                    Máy chủ đã xác nhận thanh toán cho mã đặt chỗ{" "}
                    <strong className="seat-booking-code">{booking.bookingCode}</strong>.
                  </p>
                </div>
              </div>
            )}

            {booking.status === "pending_payment" && (
              <div className="payment-state-banner is-warning" role="status" aria-live="polite">
                {isPendingPollingActive ? (
                  <Loader2 size={26} className="seat-spin" aria-hidden="true" />
                ) : (
                  <Clock size={26} aria-hidden="true" />
                )}
                <div>
                  <h2>Đang chờ xác nhận thanh toán</h2>
                  <p>
                    {pendingPollTimedOut ? (
                      <>
                        Hệ thống vẫn chưa nhận được xác nhận thanh toán cho mã đặt chỗ{" "}
                        <strong>{booking.bookingCode}</strong> sau 30 giây. Hãy nhấn{" "}
                        <strong>Làm mới trạng thái</strong> để kiểm tra lại.
                      </>
                    ) : (
                      <>
                        Đơn đặt chỗ <strong>{booking.bookingCode}</strong> hiện đang chờ máy chủ
                        xác nhận thanh toán (tự động kiểm tra mỗi 2 giây). Hoá đơn và vé điện tử
                        sẽ tự động hiển thị khi trạng thái chuyển sang{" "}
                        <strong>Đã xác nhận</strong>.
                      </>
                    )}
                  </p>
                </div>
              </div>
            )}

            {booking.status === "held" && (
              <div className="payment-state-banner is-info" role="status">
                <Clock size={26} aria-hidden="true" />
                <div>
                  <h2>Đơn đặt chỗ đang giữ ghế tạm thời</h2>
                  <p>
                    Mã đặt chỗ <strong>{booking.bookingCode}</strong> chưa hoàn tất thanh toán. Hãy
                    tiếp tục bước thanh toán trước khi hết thời gian giữ ghế.
                  </p>
                </div>
              </div>
            )}

            {booking.status === "cancelled" && (
              <div className="payment-state-banner is-muted" role="status">
                <XCircle size={26} aria-hidden="true" />
                <div>
                  <h2>Đơn đặt vé đã bị hủy</h2>
                  <p>
                    Đơn đặt chỗ <strong>{booking.bookingCode}</strong> đã được hủy và ghế đã được
                    trả về trạng thái mở bán.
                  </p>
                </div>
              </div>
            )}

            {booking.status === "expired" && (
              <div className="payment-state-banner is-danger" role="alert">
                <XCircle size={26} aria-hidden="true" />
                <div>
                  <h2>Đơn đặt chỗ đã hết hạn</h2>
                  <p>
                    Phiên giữ ghế cho mã đặt chỗ <strong>{booking.bookingCode}</strong> đã hết hiệu
                    lực.
                  </p>
                </div>
              </div>
            )}

            <dl className="payment-facts-grid">
              <div>
                <dt>Mã đặt chỗ</dt>
                <dd>
                  <span className="seat-booking-code">{booking.bookingCode}</span>
                </dd>
              </div>
              <div>
                <dt>Trạng thái (Core API)</dt>
                <dd>
                  <StatusBadge tone={statusMeta.tone}>{statusMeta.label}</StatusBadge>
                </dd>
              </div>
              <div>
                <dt>Số ghế</dt>
                <dd>
                  {seatLabels.length > 0
                    ? `${seatLabels.join(", ")} (${booking.seatIds.length} ghế)`
                    : `${booking.seatIds.length} ghế`}
                </dd>
              </div>
              <div>
                <dt>Tổng thanh toán</dt>
                <dd className="seat-total-price">{formatCurrencyVnd(booking.total)}</dd>
              </div>
              <div>
                <dt>Thời gian tạo đơn</dt>
                <dd>{formatDateTimeHoChiMinh(booking.createdAt) || "—"}</dd>
              </div>
              {booking.combos?.length > 0 && (
                <div>
                  <dt>Combo bắp nước</dt>
                  <dd>
                    {booking.combos
                      .map((item) => {
                        const name =
                          item.name ||
                          state.comboCatalog[item.comboId]?.name ||
                          `Combo #${item.comboId.slice(-6)}`;
                        return `${name} × ${item.quantity}`;
                      })
                      .join(", ")}
                  </dd>
                </div>
              )}
            </dl>

            {booking.status === "confirmed" && (
              <p className="result-email-note">
                <Mail size={15} aria-hidden="true" />
                Email xác nhận kèm vé điện tử đã được xếp lịch gửi tới địa chỉ email đăng ký trên
                đơn hàng (nếu chưa thấy email, bạn vẫn có thể xuất trình mã QR bên dưới tại quầy).
              </p>
            )}

            {cancelError && (
              <div className="seat-alert seat-alert-error" role="alert">
                <AlertCircle size={18} aria-hidden="true" className="seat-alert-icon" />
                <div className="seat-alert-body">
                  <h3>{cancelError.title}</h3>
                  <p>{cancelError.message}</p>
                  {cancelError.requestId && (
                    <p className="seat-alert-meta">Mã tra cứu lỗi: {cancelError.requestId}</p>
                  )}
                </div>
              </div>
            )}

            <div className="result-actions-bar">
              {booking.status === "pending_payment" && (
                <Button
                  type="button"
                  onClick={() => {
                    setTimedOutBookingId(null);
                    setPendingPollCycle((n) => n + 1);
                    bookingQuery.refetch();
                  }}
                >
                  <RotateCcw size={15} aria-hidden="true" /> Làm mới trạng thái
                </Button>
              )}

              {booking.status === "held" && (
                <Button asChild>
                  <Link to={`/booking/${encodeURIComponent(booking.showtimeId)}/payment`}>
                    Tiếp tục thanh toán
                  </Link>
                </Button>
              )}

              {booking.canCancel && !showCancelConfirm && (
                <Button
                  type="button"
                  variant="danger-outline"
                  onClick={() => {
                    setCancelError(null);
                    setShowCancelConfirm(true);
                  }}
                >
                  Hủy đặt vé
                </Button>
              )}

              <Button asChild variant="outline">
                <Link to={recoveryLink.to}>{recoveryLink.moreLabel}</Link>
              </Button>
              <Button asChild variant="outline">
                <Link to="/movies">Xem phim khác</Link>
              </Button>
            </div>

            {showCancelConfirm && booking.canCancel && (
              <div
                className="cancel-confirm-box"
                role="alertdialog"
                aria-label="Xác nhận hủy đặt vé"
              >
                <p>
                  Bạn có chắc muốn hủy đơn đặt vé <strong>{booking.bookingCode}</strong>? Thao tác
                  này sẽ giải phóng ghế và không thể hoàn tác.
                </p>
                <div className="cancel-confirm-actions">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={cancelMutation.isPending}
                    onClick={() => setShowCancelConfirm(false)}
                  >
                    Giữ lại vé
                  </Button>
                  <Button
                    type="button"
                    variant="danger"
                    disabled={cancelMutation.isPending}
                    onClick={() => cancelMutation.mutate()}
                  >
                    {cancelMutation.isPending ? "Đang hủy vé…" : "Xác nhận hủy vé"}
                  </Button>
                </div>
              </div>
            )}
          </section>

          {booking.status === "confirmed" && (
            <section className="booking-card" aria-label="Vé điện tử">
              <div className="booking-card-header">
                <h2>
                  <Ticket size={19} aria-hidden="true" className="inline-field-icon" /> Vé điện tử
                </h2>
                <p>Xuất trình mã QR bên dưới cho nhân viên soát vé khi vào phòng chiếu.</p>
              </div>

              {ticketsQuery.isPending ? (
                <div role="status" aria-label="Đang tải danh sách vé điện tử">
                  <p className="sr-only">Đang tải vé điện tử...</p>
                  <div className="skeleton-line title" aria-hidden="true" />
                  <div className="skeleton-line" aria-hidden="true" />
                </div>
              ) : ticketsQuery.isError ? (
                <div className="seat-alert seat-alert-error" role="alert">
                  <AlertCircle size={18} aria-hidden="true" className="seat-alert-icon" />
                  <div className="seat-alert-body">
                    <h3>Không thể tải danh sách vé</h3>
                    <p>{describeFlowApiError(ticketsQuery.error, "booking").message}</p>
                    <div style={{ marginTop: "10px" }}>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => ticketsQuery.refetch()}
                      >
                        <RotateCcw size={15} aria-hidden="true" /> Thử tải lại vé
                      </Button>
                    </div>
                  </div>
                </div>
              ) : (
                <TicketList
                  tickets={ticketsQuery.data?.data ?? []}
                  seatLabelById={seatLabelById}
                  bookingCode={booking.bookingCode}
                />
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
