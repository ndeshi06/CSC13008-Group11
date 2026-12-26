import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useMutation } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Lock,
  Mail,
  Phone,
  User,
} from "lucide-react";
import { Button } from "../components/ui/button";
import {
  BookingStepHeader,
  HoldRecoveryPanel,
  MissingHoldPanel,
} from "../components/booking/booking-header";
import { useHoldCountdown } from "../lib/booking-hooks";
import { BookingSummarySidebar } from "../components/booking/booking-summary-sidebar";
import { updateBooking } from "../lib/api";
import {
  buildComboPatchItems,
  describeFlowApiError,
} from "../lib/booking-flow";
import { useHoldRecovery } from "../lib/use-hold-recovery";
import { isUuid, validateContactForm } from "../lib/validation";
import { useAuth } from "../state/auth-context";
import { BOOKING_ACTIONS, useBooking } from "../state/booking-store";

export function Component() {
  const { showtimeId = "" } = useParams();
  const navigate = useNavigate();
  const { accessToken, user } = useAuth();
  const { state, dispatch } = useBooking();

  const validShowtimeId = isUuid(showtimeId);
  const normalizedShowtimeId = validShowtimeId ? showtimeId.toLowerCase() : "";

  const activeHold =
    validShowtimeId &&
    state.activeHold?.booking?.showtimeId?.toLowerCase() === normalizedShowtimeId
      ? state.activeHold
      : null;

  const { isRecovering } = useHoldRecovery(normalizedShowtimeId);

  const showtimeMeta = activeHold?.showtimeMeta ?? state.showtimeMeta ?? null;

  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState(null);

  const fullNameRef = useRef(null);
  const emailRef = useRef(null);
  const phoneRef = useRef(null);
  const errorAlertRef = useRef(null);

  // Tự động điền sẵn họ tên & email khi khách hàng đã đăng nhập và biểu mẫu chưa có dữ liệu.
  useEffect(() => {
    if (!user) return;
    const prefill = {};
    if (!state.contactDraft.fullName && user.fullName) {
      prefill.fullName = user.fullName;
    }
    if (!state.contactDraft.email && user.email) {
      prefill.email = user.email;
    }
    if (Object.keys(prefill).length > 0) {
      dispatch({ type: BOOKING_ACTIONS.SET_CONTACT_DRAFT, contact: prefill });
    }
  }, [dispatch, state.contactDraft.email, state.contactDraft.fullName, user]);

  const handleHoldExpired = useCallback(() => {
    dispatch({ type: BOOKING_ACTIONS.EXPIRE_ACTIVE_HOLD });
  }, [dispatch]);

  const countdown = useHoldCountdown(
    activeHold?.booking?.status === "held" || activeHold?.booking?.status === "pending_payment"
      ? activeHold?.booking?.expiresAt
      : null,
    handleHoldExpired,
  );

  const comboPatchItems = buildComboPatchItems(state.selectedCombos);

  const patchMutation = useMutation({
    mutationFn: async ({ contact }) => {
      if (!activeHold?.booking?.id) {
        throw new Error("Thiếu thông tin phiên giữ ghế.");
      }
      const checkoutAuthOptions = activeHold.guestToken
        ? { authMode: "guest", guestToken: activeHold.guestToken }
        : { authMode: "account", accessToken: accessToken || undefined };
      return updateBooking(
        activeHold.booking.id,
        {
          combos: comboPatchItems,
          contact,
        },
        checkoutAuthOptions,
      );
    },
    onSuccess: (updatedBooking) => {
      setSubmitError(null);
      setFieldErrors({});
      dispatch({
        type: BOOKING_ACTIONS.SYNC_BOOKING,
        booking: updatedBooking,
        guestToken: activeHold?.guestToken ?? null,
      });
      navigate(`/booking/${encodeURIComponent(normalizedShowtimeId)}/payment`, {
        state: {
          booking: updatedBooking,
          guestToken: activeHold?.guestToken ?? null,
        },
      });
    },
    onError: (err) => {
      const described = describeFlowApiError(err, "booking");
      setSubmitError(described);
      if (described.fieldErrors && Object.keys(described.fieldErrors).length > 0) {
        setFieldErrors(described.fieldErrors);
      }
      if (err?.status === 409 && err?.code === "HOLD_EXPIRED") {
        dispatch({ type: BOOKING_ACTIONS.EXPIRE_ACTIVE_HOLD });
      }
      queueMicrotask(() => {
        errorAlertRef.current?.focus();
      });
    },
  });

  function updateField(field, value) {
    dispatch({
      type: BOOKING_ACTIONS.SET_CONTACT_DRAFT,
      contact: { [field]: value },
    });
    if (fieldErrors[field]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
    if (submitError) {
      setSubmitError(null);
    }
  }

  function handleSubmit(event) {
    event.preventDefault();
    if (!activeHold || patchMutation.isPending || countdown?.expired) return;

    const validation = validateContactForm(state.contactDraft);
    if (!validation.valid) {
      setFieldErrors(validation.errors);
      setSubmitError(null);
      if (validation.errors.fullName) fullNameRef.current?.focus();
      else if (validation.errors.email) emailRef.current?.focus();
      else if (validation.errors.phone) phoneRef.current?.focus();
      return;
    }

    setFieldErrors({});
    setSubmitError(null);
    patchMutation.mutate({ contact: validation.normalized });
  }

  const isBookingAlreadyPendingOrConfirmed =
    activeHold && activeHold.booking.status !== "held";

  return (
    <div className="container seat-booking-page">
      <BookingStepHeader
        showtimeId={normalizedShowtimeId || showtimeId}
        activeStep="checkout"
        title="Thông tin đặt vé"
        description="Bước 3 / 4 · Nhập thông tin nhận vé và kiểm tra tổng tiền."
        backTo={`/booking/${encodeURIComponent(normalizedShowtimeId || showtimeId)}/combos`}
        backLabel="Quay lại chọn bắp nước"
        booking={activeHold?.booking}
        countdown={countdown}
        showtimeMeta={showtimeMeta}
      />

      {validShowtimeId && isRecovering ? (
        <HoldRecoveryPanel />
      ) : !validShowtimeId || !activeHold ? (
        <MissingHoldPanel
          showtimeId={normalizedShowtimeId || showtimeId}
          validShowtimeId={validShowtimeId}
          expired={state.holdExpiredNotice}
        />
      ) : (
        <div className="seat-booking-layout">
          <section className="booking-flow-main" aria-label="Biểu mẫu thông tin liên hệ">
            {isBookingAlreadyPendingOrConfirmed ? (
              <div className="booking-card">
                <div className="seat-alert seat-alert-warning" role="status">
                  <Lock size={20} aria-hidden="true" className="seat-alert-icon" />
                  <div className="seat-alert-body">
                    <h2>Thông tin đơn đặt vé đã được chốt</h2>
                    <p>
                      Đơn đặt vé{" "}
                      {activeHold.booking.status === "confirmed" ? "đã được xác nhận" : "đang chờ thanh toán"}{" "}
                      nên không thể chỉnh sửa thêm. Hãy chuyển sang bước tiếp theo để theo dõi
                      thanh toán hoặc xem vé.
                    </p>
                  </div>
                </div>
                <div className="state-actions" style={{ justifyContent: "flex-start", marginTop: "16px" }}>
                  {activeHold.booking.status === "confirmed" ? (
                    <Button asChild>
                      <Link to={`/bookings/${encodeURIComponent(activeHold.booking.id)}/success`}>
                        Xem kết quả &amp; vé điện tử <ArrowRight size={16} aria-hidden="true" />
                      </Link>
                    </Button>
                  ) : (
                    <Button asChild>
                      <Link to={`/booking/${encodeURIComponent(normalizedShowtimeId)}/payment`}>
                        Tiếp tục bước thanh toán <ArrowRight size={16} aria-hidden="true" />
                      </Link>
                    </Button>
                  )}
                </div>
              </div>
            ) : (
              <form className="booking-card booking-form" onSubmit={handleSubmit} noValidate>
                <div className="booking-card-header">
                  <h2>Thông tin nhận vé</h2>
                  <p>
                    Mã đặt chỗ và vé điện tử sẽ được gửi tới email này. Bạn cũng cần email này
                    khi tra cứu hoặc hủy vé với tư cách khách vãng lai.
                  </p>
                </div>

                {submitError && (
                  <div
                    ref={errorAlertRef}
                    tabIndex={-1}
                    role="alert"
                    className={`seat-alert ${submitError.status === 409 ? "seat-alert-conflict" : "seat-alert-error"}`}
                  >
                    <AlertCircle size={20} aria-hidden="true" className="seat-alert-icon" />
                    <div className="seat-alert-body">
                      <h3>{submitError.title}</h3>
                      <p>{submitError.message}</p>
                      {submitError.detailsList?.length > 0 && (
                        <ul className="seat-alert-details">
                          {submitError.detailsList.map((detail, idx) => (
                            <li key={idx}>{detail}</li>
                          ))}
                        </ul>
                      )}
                      {submitError.requestId && (
                        <p className="seat-alert-meta">
                          Mã tra cứu lỗi: {submitError.requestId}
                        </p>
                      )}
                    </div>
                  </div>
                )}

                <div className="booking-form-fields">
                  <div className="filter-field">
                    <label htmlFor="checkout-full-name">
                      <User size={14} aria-hidden="true" className="inline-field-icon" /> Họ và tên{" "}
                      <span aria-hidden="true">*</span>
                    </label>
                    <input
                      ref={fullNameRef}
                      id="checkout-full-name"
                      name="fullName"
                      type="text"
                      autoComplete="name"
                      enterKeyHint="next"
                      required
                      maxLength={100}
                      placeholder="Ví dụ: Nguyễn Minh Anh"
                      value={state.contactDraft.fullName}
                      disabled={patchMutation.isPending}
                      aria-invalid={Boolean(fieldErrors.fullName)}
                      aria-describedby={
                        fieldErrors.fullName ? "checkout-full-name-error" : undefined
                      }
                      onChange={(e) => updateField("fullName", e.target.value)}
                    />
                    {fieldErrors.fullName && (
                      <p id="checkout-full-name-error" className="field-error" role="alert">
                        {fieldErrors.fullName}
                      </p>
                    )}
                  </div>

                  <div className="filter-field">
                    <label htmlFor="checkout-email">
                      <Mail size={14} aria-hidden="true" className="inline-field-icon" /> Email nhận vé{" "}
                      <span aria-hidden="true">*</span>
                    </label>
                    <input
                      ref={emailRef}
                      id="checkout-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      enterKeyHint="next"
                      required
                      maxLength={254}
                      placeholder="khachhang@example.com"
                      value={state.contactDraft.email}
                      disabled={patchMutation.isPending}
                      aria-invalid={Boolean(fieldErrors.email)}
                      aria-describedby={
                        fieldErrors.email ? "checkout-email-error" : "checkout-email-hint"
                      }
                      onChange={(e) => updateField("email", e.target.value)}
                    />
                    <p id="checkout-email-hint" className="field-hint">
                      Dùng để nhận vé QR và tra cứu đơn hàng tại mục Tra cứu vé.
                    </p>
                    {fieldErrors.email && (
                      <p id="checkout-email-error" className="field-error" role="alert">
                        {fieldErrors.email}
                      </p>
                    )}
                  </div>

                  <div className="filter-field">
                    <label htmlFor="checkout-phone">
                      <Phone size={14} aria-hidden="true" className="inline-field-icon" /> Số điện thoại{" "}
                      <span aria-hidden="true">*</span>
                    </label>
                    <input
                      ref={phoneRef}
                      id="checkout-phone"
                      name="phone"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      autoCorrect="off"
                      spellCheck={false}
                      enterKeyHint="done"
                      required
                      maxLength={16}
                      placeholder="0901234567 hoặc +84901234567"
                      value={state.contactDraft.phone}
                      disabled={patchMutation.isPending}
                      aria-invalid={Boolean(fieldErrors.phone)}
                      aria-describedby={
                        fieldErrors.phone ? "checkout-phone-error" : "checkout-phone-hint"
                      }
                      onChange={(e) => updateField("phone", e.target.value)}
                    />
                    <p id="checkout-phone-hint" className="field-hint">
                      Nhập 9–15 chữ số, có thể bắt đầu bằng dấu +.
                    </p>
                    {fieldErrors.phone && (
                      <p id="checkout-phone-error" className="field-error" role="alert">
                        {fieldErrors.phone}
                      </p>
                    )}
                  </div>
                </div>

                {fieldErrors.combos && (
                  <p className="field-error" role="alert">
                    Combo: {fieldErrors.combos}
                  </p>
                )}

                <div className="booking-form-actions">
                  <Button asChild variant="outline">
                    <Link to={`/booking/${encodeURIComponent(normalizedShowtimeId)}/combos`}>
                      <ArrowLeft size={16} aria-hidden="true" /> Quay lại chọn combo
                    </Link>
                  </Button>
                  <Button
                    type="submit"
                    disabled={patchMutation.isPending || countdown?.expired}
                  >
                    {patchMutation.isPending
                      ? "Đang xác nhận…"
                      : "Xác nhận thông tin & sang thanh toán"}
                    {!patchMutation.isPending && <ArrowRight size={16} aria-hidden="true" />}
                  </Button>
                </div>
              </form>
            )}
          </section>

          <BookingSummarySidebar
            booking={activeHold.booking}
            seatLabels={activeHold.seatLabels}
            selectedCombos={state.selectedCombos}
            comboCatalog={state.comboCatalog}
            showEstimatedComboDelta={!isBookingAlreadyPendingOrConfirmed}
            countdown={countdown}
            hasGuestToken={Boolean(activeHold.guestToken)}
          />
        </div>
      )}
    </div>
  );
}
