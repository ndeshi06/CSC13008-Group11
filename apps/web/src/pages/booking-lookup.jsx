import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  KeyRound,
  LayoutDashboard,
  Mail,
  RotateCcw,
  Search,
  ShieldCheck,
  Ticket,
  UserRound,
  XCircle,
} from "lucide-react";
import { Button } from "../components/ui/button";
import { StatePanel } from "../components/ui/state-panel";
import { StatusBadge } from "../components/ui/status-badge";
import { ShowtimeSummary } from "../components/booking/showtime-summary";
import { TicketList } from "../components/booking/ticket-list";
import {
  cancelBooking,
  fetchBooking,
  fetchBookingTickets,
  generateIdempotencyKey,
  lookupBooking,
} from "../lib/api";
import {
  describeFlowApiError,
  formatDateTimeHoChiMinh,
  getBookingStatusMeta,
  maskEmailForDisplay,
} from "../lib/booking-flow";
import { formatCurrencyVnd } from "../lib/seat-booking";
import { validateBookingLookupForm } from "../lib/validation";
import { useAuth } from "../state/auth-context";
import { BOOKING_ACTIONS, useBooking } from "../state/booking-store";

const operationalDestinations = {
  admin: { to: "/admin/bookings", label: "Mở Quản lý đặt chỗ (Admin)" },
  manager: { to: "/manager/bookings", label: "Mở Quản lý đặt chỗ (Quản lý rạp)" },
  staff: { to: "/staff", label: "Mở Không gian soát vé" },
};

export function Component() {
  const { user, status: authStatus } = useAuth();

  if (authStatus === "checking") {
    return (
      <div className="container seat-booking-page">
        <div className="page-heading seat-page-heading">
          <p className="eyebrow">CINEMA / TRA CỨU VÉ</p>
          <h1>Tra cứu vé</h1>
          <p>Đang kiểm tra trạng thái phiên đăng nhập…</p>
        </div>
        <section className="booking-card" role="status" aria-label="Đang kiểm tra quyền truy cập">
          <div className="skeleton-line short" aria-hidden="true" />
          <div className="skeleton-line title" aria-hidden="true" />
          <div className="skeleton-line" aria-hidden="true" />
        </section>
      </div>
    );
  }

  if (user?.role === "customer") {
    return (
      <div className="container seat-booking-page">
        <div className="page-heading seat-page-heading">
          <p className="eyebrow">CINEMA / TÀI KHOẢN KHÁCH HÀNG</p>
          <h1>Tra cứu vé</h1>
          <p>
            Chức năng tra cứu bằng mã đặt chỗ và email chỉ dành cho khách đặt vé vãng lai chưa đăng
            nhập.
          </p>
        </div>

        <StatePanel
          role="status"
          tone="neutral"
          icon={<Ticket size={28} aria-hidden="true" />}
          title="Xem vé của bạn trong Lịch sử đặt vé"
          description={`Bạn đang đăng nhập bằng tài khoản ${user.fullName} (${user.email}). Toàn bộ đơn đặt vé, trạng thái thanh toán và mã QR vé điện tử thuộc tài khoản được quản lý trực tiếp trong Lịch sử đặt vé.`}
          actions={
            <>
              <Button asChild>
                <Link to="/account/bookings">
                  <Ticket size={16} aria-hidden="true" /> Đi tới Lịch sử đặt vé
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link to="/account/profile">
                  <UserRound size={16} aria-hidden="true" /> Hồ sơ cá nhân
                </Link>
              </Button>
            </>
          }
        />
      </div>
    );
  }

  if (user && operationalDestinations[user.role]) {
    const destination = operationalDestinations[user.role];
    return (
      <div className="container seat-booking-page">
        <div className="page-heading seat-page-heading">
          <p className="eyebrow">CINEMA / PHÂN QUYỀN VẬN HÀNH</p>
          <h1>Tra cứu vé</h1>
          <p>
            Biểu mẫu tra cứu công khai chỉ phục vụ khách vãng lai (Guest). Tài khoản vận hành sử
            dụng không gian làm việc theo quyền được cấp.
          </p>
        </div>

        <StatePanel
          role="status"
          tone="neutral"
          icon={<LayoutDashboard size={28} aria-hidden="true" />}
          title="Sử dụng không gian nghiệp vụ được phân quyền"
          description={`Tài khoản ${user.fullName} (${user.role}) được cấp công cụ nghiệp vụ riêng để kiểm tra vé hoặc quản lý đặt chỗ trong phạm vi phân công.`}
          actions={
            <>
              <Button asChild>
                <Link to={destination.to}>
                  <LayoutDashboard size={16} aria-hidden="true" /> {destination.label}
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link to="/account/bookings">Lịch sử đặt vé cá nhân</Link>
              </Button>
            </>
          }
        />
      </div>
    );
  }

  return <GuestBookingLookup />;
}

function GuestBookingLookup() {
  const queryClient = useQueryClient();
  const { state, dispatch } = useBooking();
  const lookupSession = state.lookupSession;

  const [bookingCode, setBookingCode] = useState("");
  const [email, setEmail] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [lookupError, setLookupError] = useState(null);
  const [cancelError, setCancelError] = useState(null);
  const [cancelSuccess, setCancelSuccess] = useState(false);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [cooldownUntilMs, setCooldownUntilMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const codeRef = useRef(null);
  const emailRef = useRef(null);
  const errorAlertRef = useRef(null);
  const cancelKeyRef = useRef(null);

  const hasCooldown = cooldownUntilMs > nowMs;
  useEffect(() => {
    if (!hasCooldown) return undefined;
    const timer = setInterval(() => setNowMs(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [hasCooldown]);

  const cooldownSeconds = Math.max(0, Math.ceil((cooldownUntilMs - nowMs) / 1_000));

  const booking = lookupSession?.booking ?? null;
  const lookupToken = lookupSession?.lookupToken ?? null;
  const isConfirmed = booking?.status === "confirmed";

  const ticketsQuery = useQuery({
    queryKey: ["lookup-tickets", booking?.id],
    queryFn: ({ signal }) =>
      fetchBookingTickets(booking.id, {
        page: 1,
        pageSize: 50,
        lookupToken,
        authMode: "lookup",
        signal,
      }),
    enabled: Boolean(booking?.id && lookupToken && isConfirmed),
    staleTime: 15_000,
    gcTime: 60_000,
  });

  const lookupMutation = useMutation({
    mutationFn: (payload) => lookupBooking(payload),
    onSuccess: (result) => {
      setLookupError(null);
      setFieldErrors({});
      setCancelError(null);
      setCancelSuccess(false);
      setShowCancelConfirm(false);
      cancelKeyRef.current = null;
      // Xóa email thô khỏi form sau khi tra cứu thành công để chỉ hiển thị email đã che (maskedEmail).
      setEmail("");
      dispatch({
        type: BOOKING_ACTIONS.SET_LOOKUP_RESULT,
        booking: result.booking,
        maskedEmail: result.maskedEmail || maskEmailForDisplay(email),
        lookupToken: result.lookupToken,
      });
    },
    onError: (err) => {
      const described = describeFlowApiError(err, "lookup");
      setLookupError(described);
      if (described.fieldErrors && Object.keys(described.fieldErrors).length > 0) {
        setFieldErrors(described.fieldErrors);
      }
      if (
        err?.status === 429 &&
        Number.isFinite(err.retryAfterSeconds) &&
        err.retryAfterSeconds > 0
      ) {
        const current = Date.now();
        setNowMs(current);
        setCooldownUntilMs(current + err.retryAfterSeconds * 1_000);
      }
      queueMicrotask(() => errorAlertRef.current?.focus());
    },
  });

  const refreshBookingMutation = useMutation({
    mutationFn: async () => {
      if (!booking?.id || !lookupToken) {
        throw new Error("Thiếu phiên tra cứu.");
      }
      return fetchBooking(booking.id, { lookupToken, authMode: "lookup" });
    },
    onSuccess: (latest) => {
      dispatch({
        type: BOOKING_ACTIONS.UPDATE_LOOKUP_BOOKING,
        booking: latest,
      });
    },
  });

  const cancelMutation = useMutation({
    mutationFn: async () => {
      if (!booking?.id || !lookupToken) {
        throw new Error("Thiếu phiên tra cứu.");
      }
      if (!cancelKeyRef.current) {
        cancelKeyRef.current = generateIdempotencyKey();
      }
      return cancelBooking(booking.id, {
        idempotencyKey: cancelKeyRef.current,
        lookupToken,
        authMode: "lookup",
      });
    },
    onSuccess: (cancelledBooking) => {
      cancelKeyRef.current = null;
      setShowCancelConfirm(false);
      setCancelError(null);
      setCancelSuccess(true);
      queryClient.removeQueries({ queryKey: ["lookup-tickets", cancelledBooking.id] });
      queryClient.invalidateQueries({ queryKey: ["seat-map"] });
      dispatch({
        type: BOOKING_ACTIONS.UPDATE_LOOKUP_BOOKING,
        booking: cancelledBooking,
      });
    },
    onError: (err) => {
      if (err?.status >= 400 && err?.status < 500 && err?.status !== 429) {
        cancelKeyRef.current = null;
      }
      setCancelError(describeFlowApiError(err, "booking"));
      if (err?.status === 409 && booking?.id && lookupToken) {
        refreshBookingMutation.mutate();
      }
    },
  });

  function handleSubmit(event) {
    event.preventDefault();
    if (lookupMutation.isPending || cooldownSeconds > 0) return;

    const validation = validateBookingLookupForm({ bookingCode, email });
    if (!validation.valid) {
      setFieldErrors(validation.errors);
      setLookupError(null);
      if (validation.errors.bookingCode) codeRef.current?.focus();
      else if (validation.errors.email) emailRef.current?.focus();
      return;
    }

    setFieldErrors({});
    setLookupError(null);
    lookupMutation.mutate(validation.normalized);
  }

  function handleResetLookup() {
    queryClient.removeQueries({ queryKey: ["lookup-tickets"] });
    dispatch({ type: BOOKING_ACTIONS.CLEAR_LOOKUP_RESULT });
    setBookingCode("");
    setEmail("");
    setFieldErrors({});
    setLookupError(null);
    setCancelError(null);
    setCancelSuccess(false);
    setShowCancelConfirm(false);
    cancelKeyRef.current = null;
  }

  const statusMeta = booking ? getBookingStatusMeta(booking.status) : null;

  return (
    <div className="container seat-booking-page">
      <div className="page-heading seat-page-heading">
        <p className="eyebrow">CINEMA / KHÁCH VÃNG LAI</p>
        <h1>Tra cứu vé</h1>
        <p>
          Nhập mã đặt chỗ và email đã dùng khi đặt vé để xem trạng thái, vé điện tử hoặc hủy vé
          theo chính sách của hệ thống.
        </p>
      </div>

      <div className="lookup-layout">
        <section className="booking-card" aria-label="Biểu mẫu tra cứu đặt vé">
          <div className="booking-card-header">
            <h2>Thông tin tra cứu</h2>
            <p>
              Chỉ cần đúng mã đặt chỗ và email nhận vé. Hệ thống sẽ che thông tin cá nhân khi hiển
              thị kết quả.
            </p>
          </div>

          {lookupError && (
            <div
              ref={errorAlertRef}
              tabIndex={-1}
              role="alert"
              className="seat-alert seat-alert-error"
            >
              <AlertCircle size={20} aria-hidden="true" className="seat-alert-icon" />
              <div className="seat-alert-body">
                <h3>{lookupError.title}</h3>
                <p>{lookupError.message}</p>
                {lookupError.requestId && (
                  <p className="seat-alert-meta">Mã tra cứu lỗi: {lookupError.requestId}</p>
                )}
              </div>
            </div>
          )}

          <form className="lookup-form" onSubmit={handleSubmit} noValidate>
            <div className="lookup-form-grid">
              <div className="filter-field">
                <label htmlFor="lookup-booking-code">
                  <KeyRound size={14} aria-hidden="true" className="inline-field-icon" /> Mã đặt
                  chỗ <span aria-hidden="true">*</span>
                </label>
                <input
                  ref={codeRef}
                  id="lookup-booking-code"
                  name="bookingCode"
                  type="text"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  enterKeyHint="next"
                  required
                  maxLength={32}
                  placeholder="Ví dụ: CNM8A24B"
                  value={bookingCode}
                  disabled={lookupMutation.isPending}
                  aria-invalid={Boolean(fieldErrors.bookingCode)}
                  aria-describedby={
                    fieldErrors.bookingCode
                      ? "lookup-booking-code-error"
                      : "lookup-booking-code-hint"
                  }
                  onChange={(e) => {
                    setBookingCode(e.target.value);
                    if (fieldErrors.bookingCode) {
                      setFieldErrors((prev) => ({ ...prev, bookingCode: undefined }));
                    }
                  }}
                />
                <p id="lookup-booking-code-hint" className="field-hint">
                  Mã gồm 8–32 ký tự được cấp sau khi giữ ghế/đặt vé.
                </p>
                {fieldErrors.bookingCode && (
                  <p id="lookup-booking-code-error" className="field-error" role="alert">
                    {fieldErrors.bookingCode}
                  </p>
                )}
              </div>

              <div className="filter-field">
                <label htmlFor="lookup-email">
                  <Mail size={14} aria-hidden="true" className="inline-field-icon" /> Email đặt vé{" "}
                  <span aria-hidden="true">*</span>
                </label>
                <input
                  ref={emailRef}
                  id="lookup-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  enterKeyHint="search"
                  required
                  maxLength={254}
                  placeholder="khachhang@example.com"
                  value={email}
                  disabled={lookupMutation.isPending}
                  aria-invalid={Boolean(fieldErrors.email)}
                  aria-describedby={fieldErrors.email ? "lookup-email-error" : undefined}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (fieldErrors.email) {
                      setFieldErrors((prev) => ({ ...prev, email: undefined }));
                    }
                  }}
                />
                {fieldErrors.email && (
                  <p id="lookup-email-error" className="field-error" role="alert">
                    {fieldErrors.email}
                  </p>
                )}
              </div>
            </div>

            <div className="lookup-form-footer">
              <p className="seat-security-note">
                <ShieldCheck size={15} aria-hidden="true" />
                Kết quả tra cứu sẽ tự xóa khi bạn tải lại hoặc đóng trang.
              </p>

              <div className="filter-submit-group">
                {booking && (
                  <Button type="button" variant="outline" onClick={handleResetLookup}>
                    Tra cứu đơn khác
                  </Button>
                )}
                <Button
                  type="submit"
                  disabled={lookupMutation.isPending || cooldownSeconds > 0}
                >
                  <Search size={16} aria-hidden="true" />
                  {lookupMutation.isPending
                    ? "Đang tra cứu…"
                    : cooldownSeconds > 0
                      ? `Chờ ${cooldownSeconds}s`
                      : "Tra cứu đặt vé"}
                </Button>
              </div>
            </div>
          </form>
        </section>

        {booking && (
          <section className="booking-card" aria-label="Kết quả tra cứu đặt vé">
            <div className="payment-session-header">
              <div>
                <p className="eyebrow">THÔNG TIN ĐƠN ĐẶT VÉ</p>
                <h2>
                  Mã đặt chỗ <span className="seat-booking-code">{booking.bookingCode}</span>
                </h2>
              </div>
              {statusMeta && (
                <StatusBadge tone={statusMeta.tone}>{statusMeta.label}</StatusBadge>
              )}
            </div>

            {cancelSuccess && booking.status === "cancelled" && (
              <div className="payment-state-banner is-success" role="status">
                <CheckCircle2 size={22} aria-hidden="true" />
                <div>
                  <h3>Đã hủy đặt vé thành công</h3>
                  <p>
                    Đơn đặt chỗ <strong>{booking.bookingCode}</strong> đã chuyển sang trạng thái{" "}
                    <strong>Đã hủy</strong> và ghế đã được giải phóng.
                  </p>
                </div>
              </div>
            )}

            {booking.status === "pending_payment" && (
              <div className="payment-state-banner is-warning" role="status">
                <Clock size={22} aria-hidden="true" />
                <div>
                  <h3>Đang chờ xác nhận thanh toán</h3>
                  <p>
                    Đơn này chưa được xác nhận thanh toán. Hãy làm mới sau vài giây.
                  </p>
                </div>
              </div>
            )}

            {booking.status === "cancelled" && !cancelSuccess && (
              <div className="payment-state-banner is-muted" role="status">
                <XCircle size={22} aria-hidden="true" />
                <div>
                  <h3>Đơn đặt vé đã được hủy</h3>
                  <p>Đơn đặt chỗ này không còn hiệu lực sử dụng.</p>
                </div>
              </div>
            )}

            <ShowtimeSummary showtime={booking.showtime} />

            <dl className="payment-facts-grid">
              <div>
                <dt>Email liên hệ (đã che)</dt>
                <dd>{lookupSession.maskedEmail || "Đã ẩn vì bảo mật"}</dd>
              </div>
              <div>
                <dt>Trạng thái</dt>
                <dd>{statusMeta?.label}</dd>
              </div>
              <div>
                <dt>Số ghế</dt>
                <dd>{booking.seatIds.length} ghế</dd>
              </div>
              <div>
                <dt>Tổng thanh toán</dt>
                <dd className="seat-total-price">{formatCurrencyVnd(booking.total)}</dd>
              </div>
              <div>
                <dt>Ngày tạo đơn</dt>
                <dd>{formatDateTimeHoChiMinh(booking.createdAt) || "—"}</dd>
              </div>
              {booking.combos?.length > 0 && (
                <div>
                  <dt>Combo bắp nước</dt>
                  <dd>
                    {booking.combos
                      .map((item) => `${item.name || `Combo #${item.comboId.slice(-6)}`} × ${item.quantity}`)
                      .join(", ")}
                  </dd>
                </div>
              )}
            </dl>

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
              <Button
                type="button"
                variant="outline"
                disabled={refreshBookingMutation.isPending}
                onClick={() => refreshBookingMutation.mutate()}
              >
                <RotateCcw size={15} aria-hidden="true" />{" "}
                {refreshBookingMutation.isPending ? "Đang cập nhật…" : "Làm mới trạng thái"}
              </Button>

              {booking.status === "confirmed" && (
                <Button asChild>
                  <Link
                    to={`/bookings/${encodeURIComponent(booking.id)}/success`}
                    state={{ fromLookup: true }}
                  >
                    Mở trang vé đầy đủ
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

              {!booking.canCancel && booking.status === "confirmed" && (
                <span className="muted-sm">
                  Đơn này không còn đủ điều kiện hủy theo chính sách của rạp.
                </span>
              )}
            </div>

            {showCancelConfirm && booking.canCancel && (
              <div
                className="cancel-confirm-box"
                role="alertdialog"
                aria-label="Xác nhận hủy đặt vé"
              >
                <p>
                  Bạn có chắc muốn hủy đặt vé <strong>{booking.bookingCode}</strong>? Ghế sẽ được
                  giải phóng ngay và không thể hoàn tác.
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

            {booking.status === "confirmed" && (
              <div className="lookup-tickets-section">
                <h3>
                  <Ticket size={17} aria-hidden="true" className="inline-field-icon" /> Vé điện tử
                </h3>
                {ticketsQuery.isPending ? (
                  <p className="muted-sm" role="status">
                    Đang tải vé điện tử…
                  </p>
                ) : ticketsQuery.isError ? (
                  <div className="seat-alert seat-alert-error" role="alert">
                    <AlertCircle size={18} aria-hidden="true" className="seat-alert-icon" />
                    <div className="seat-alert-body">
                      <p>{describeFlowApiError(ticketsQuery.error, "booking").message}</p>
                    </div>
                  </div>
                ) : (
                  <TicketList
                    tickets={ticketsQuery.data?.data ?? []}
                    bookingCode={booking.bookingCode}
                    showtime={booking.showtime}
                  />
                )}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
