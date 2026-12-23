import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  CreditCard,
  Loader2,
  RefreshCw,
  RotateCcw,
  XCircle,
} from "lucide-react";
import { Button } from "../components/ui/button";
import { StatusBadge } from "../components/ui/status-badge";
import {
  BookingStepHeader,
  MissingHoldPanel,
} from "../components/booking/booking-header";
import { BookingSummarySidebar } from "../components/booking/booking-summary-sidebar";
import {
  cancelBooking,
  cancelPaymentSession,
  createPaymentSession,
  fetchBooking,
  fetchPaymentSession,
  generateIdempotencyKey,
  getPaymentIdempotencyKey,
} from "../lib/api";
import {
  BOOKING_CONFIRM_POLL_INTERVAL_MS,
  BOOKING_CONFIRM_TIMEOUT_MS,
  PAYMENT_POLL_INTERVAL_MS,
  describeFlowApiError,
  getPaymentStatusMeta,
} from "../lib/booking-flow";
import { isUnrecoverableBookingAccessError } from "../lib/payment-flow";
import { useDocumentVisibility, useHoldCountdown } from "../lib/booking-hooks";
import { formatCurrencyVnd, formatTimeHoChiMinh } from "../lib/seat-booking";
import { isUuid } from "../lib/validation";
import { useAuth } from "../state/auth-context";
import { BOOKING_ACTIONS, useBooking } from "../state/booking-store";

function getSafeSePayCheckoutUrl(value) {
  if (typeof value !== "string") {
    return null;
  }

  try {
    const url = new URL(value);

    const allowedOrigins = [
      "https://pay-sandbox.sepay.vn",
      "https://pay.sepay.vn",
    ];

    if (
      url.protocol !== "https:" ||
      !allowedOrigins.includes(url.origin) ||
      url.pathname !== "/v1/checkout/init" ||
      url.username ||
      url.password
    ) {
      return null;
    }

    return url.toString();
  } catch {
    return null;
  }
}

export function Component() {
  const { showtimeId = "" } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { accessToken, user } = useAuth();
  const { state, dispatch } = useBooking();
  const isDocumentVisible = useDocumentVisibility();

  const validShowtimeId = isUuid(showtimeId);
  const normalizedShowtimeId = validShowtimeId ? showtimeId.toLowerCase() : "";

  const contextHold =
    validShowtimeId &&
    state.activeHold?.booking?.showtimeId?.toLowerCase() ===
      normalizedShowtimeId
      ? state.activeHold
      : null;

  const rawRouteBooking =
    validShowtimeId &&
    location.state?.booking?.showtimeId?.toLowerCase() === normalizedShowtimeId
      ? location.state.booking
      : null;

  const knownRouteBookingStatus = rawRouteBooking?.id
    ? state.bookingRecords[rawRouteBooking.id]?.booking?.status ??
      rawRouteBooking.status
    : null;

  const routeBooking =
    rawRouteBooking &&
    knownRouteBookingStatus !== "confirmed" &&
    knownRouteBookingStatus !== "cancelled" &&
    knownRouteBookingStatus !== "expired"
      ? rawRouteBooking
      : null;

  const activeHold =
    contextHold ??
    (routeBooking
      ? {
          booking: routeBooking,
          guestToken: location.state?.guestToken ?? null,
          showtimeMeta: location.state?.showtimeMeta ?? null,
        }
      : null);

  const booking = activeHold?.booking ?? null;
  const bookingId = booking?.id;
  const guestToken = activeHold?.guestToken ?? null;
  const showtimeMeta = activeHold?.showtimeMeta ?? state.showtimeMeta ?? null;

  const paymentSession = useMemo(() => {
    if (
      state.paymentSession?.id &&
      (state.paymentSession.bookingId === bookingId ||
        (contextHold?.booking?.id === bookingId &&
          !state.paymentSession.bookingId))
    ) {
      return { ...state.paymentSession, bookingId };
    }

    if (bookingId && location.state?.paymentSession?.bookingId === bookingId) {
      return location.state.paymentSession;
    }

    return null;
  }, [
    bookingId,
    contextHold?.booking?.id,
    location.state?.paymentSession,
    state.paymentSession,
  ]);

  const safeCheckoutUrl = getSafeSePayCheckoutUrl(paymentSession?.checkoutUrl);

  const [actionError, setActionError] = useState(null);
  const [timedOutSessionId, setTimedOutSessionId] = useState(null);
  const [accessLostSessionId, setAccessLostSessionId] = useState(null);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [cancelledHoldSummary, setCancelledHoldSummary] = useState(null);
  const [expiredAfterSuccessSummary, setExpiredAfterSuccessSummary] =
    useState(null);

  // Giữ Idempotency-Key ổn định giữa các lần retry mạng/5xx.
  const createSessionKeyRef = useRef({ bookingId: null, key: null });
  const rotateCreateSessionKeyRef = useRef(false);
  const rotatedForFailedSessionIdRef = useRef(null);
  const cancelKeyRef = useRef(null);
  const errorAlertRef = useRef(null);
  const expiryCheckSessionRef = useRef(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const activeBookingId = booking?.id ?? null;
  const paymentSessionId = paymentSession?.id ?? null;
  const paymentSessionStatus = paymentSession?.status ?? null;
  const isPaymentSucceeded = paymentSessionStatus === "succeeded";
  const isGuestPaymentFlow = Boolean(guestToken);

  const paymentAuthOptions = useMemo(
    () =>
      isGuestPaymentFlow
        ? { authMode: "guest", guestToken }
        : { authMode: "account", accessToken: accessToken || undefined },
    [accessToken, guestToken, isGuestPaymentFlow],
  );

  const handleHoldExpired = useCallback(() => {
    // Không xóa activeHold nếu cổng thanh toán đã ghi nhận succeeded.
    if (isPaymentSucceeded) {
      return;
    }

    // Nếu người dùng đang ở tab SePay khi countdown vừa hết, kiểm tra trạng thái
    // cuối từ Core API trước khi đánh dấu hết hạn để không bỏ sót đơn đã confirmed.
    if (activeBookingId && paymentSessionId && paymentSessionStatus === "pending") {
      if (expiryCheckSessionRef.current === paymentSessionId) {
        return;
      }
      expiryCheckSessionRef.current = paymentSessionId;

      void fetchBooking(activeBookingId, paymentAuthOptions)
        .then((latest) => {
          if (!isMountedRef.current) return;
          if (latest?.status === "confirmed") {
            dispatch({
              type: BOOKING_ACTIONS.SYNC_BOOKING,
              booking: latest,
              guestToken,
            });
            navigate(`/bookings/${encodeURIComponent(latest.id)}/success`, {
              replace: true,
            });
            return;
          }
          dispatch({ type: BOOKING_ACTIONS.EXPIRE_ACTIVE_HOLD });
        })
        .catch(() => {
          if (!isMountedRef.current) return;
          dispatch({ type: BOOKING_ACTIONS.EXPIRE_ACTIVE_HOLD });
        });
      return;
    }

    dispatch({ type: BOOKING_ACTIONS.EXPIRE_ACTIVE_HOLD });
  }, [
    activeBookingId,
    dispatch,
    guestToken,
    isPaymentSucceeded,
    navigate,
    paymentAuthOptions,
    paymentSessionId,
    paymentSessionStatus,
  ]);

  const isBookingActiveForHold =
    booking?.status === "held" || booking?.status === "pending_payment";

  const countdown = useHoldCountdown(
    isBookingActiveForHold ? booking?.expiresAt : null,
    isPaymentSucceeded ? undefined : handleHoldExpired,
  );

  const paymentPollEnabled = Boolean(
    booking?.id &&
      paymentSession?.id &&
      paymentSession.status === "pending" &&
      isBookingActiveForHold &&
      !countdown?.expired &&
      isDocumentVisible,
  );

  const paymentPollQuery = useQuery({
    queryKey: ["payment-session", booking?.id, paymentSession?.id],
    queryFn: ({ signal }) =>
      fetchPaymentSession(booking.id, paymentSession.id, {
        ...paymentAuthOptions,
        signal,
      }),
    enabled: paymentPollEnabled,
    staleTime: 0,
    refetchOnWindowFocus: false,
    refetchIntervalInBackground: false,
    refetchInterval: (query) => {
      if (!paymentPollEnabled) return false;

      const status = query.state.data?.status;
      if (status && status !== "pending") return false;

      const errStatus = query.state.error?.status;
      if (errStatus === 401 || errStatus === 403 || errStatus === 404) {
        return false;
      }

      return PAYMENT_POLL_INTERVAL_MS;
    },
  });

  useEffect(() => {
    const incoming = paymentPollQuery.data;

    if (!incoming || !paymentSession || incoming.id !== paymentSession.id) {
      return;
    }

    if (paymentSession.status === "pending" && incoming.status !== "pending") {
      dispatch({
        type: BOOKING_ACTIONS.SET_PAYMENT_SESSION,
        session: {
          ...incoming,
          bookingId: incoming.bookingId ?? booking.id,
        },
      });
    }
  }, [booking?.id, dispatch, paymentPollQuery.data, paymentSession]);

  const isAwaitingServerConfirm = Boolean(
    booking?.id &&
      paymentSession?.id &&
      paymentSession.status === "succeeded" &&
      booking.status !== "confirmed" &&
      booking.status !== "cancelled" &&
      booking.status !== "expired",
  );

  const confirmTimedOut = Boolean(
    paymentSession?.id && timedOutSessionId === paymentSession.id,
  );

  const manualConfirmAccessLost = Boolean(
    paymentSession?.id && accessLostSessionId === paymentSession.id,
  );

  useEffect(() => {
    if (
      !isAwaitingServerConfirm ||
      confirmTimedOut ||
      manualConfirmAccessLost
    ) {
      return undefined;
    }

    const targetSessionId = paymentSession.id;

    const timer = setTimeout(() => {
      setTimedOutSessionId(targetSessionId);
    }, BOOKING_CONFIRM_TIMEOUT_MS);

    return () => clearTimeout(timer);
  }, [
    confirmTimedOut,
    isAwaitingServerConfirm,
    manualConfirmAccessLost,
    paymentSession?.id,
  ]);

  const bookingConfirmPollEnabled = Boolean(
    isAwaitingServerConfirm &&
      !confirmTimedOut &&
      !manualConfirmAccessLost &&
      isDocumentVisible,
  );

  const bookingConfirmQuery = useQuery({
    queryKey: ["booking-confirm-status", booking?.id, paymentSession?.id],
    queryFn: async ({ signal }) => {
      try {
        const latest = await fetchBooking(booking.id, {
          ...paymentAuthOptions,
          signal,
        });

        if (
          latest.status === "expired" &&
          paymentSession?.status === "succeeded"
        ) {
          setExpiredAfterSuccessSummary({
            booking: latest,
            paymentSession,
            seatLabels: activeHold?.seatLabels ?? [],
            showtimeMeta,
          });
        }

        return latest;
      } catch (err) {
        if (isUnrecoverableBookingAccessError(err) && paymentSession?.id) {
          setAccessLostSessionId(paymentSession.id);
        }

        throw err;
      }
    },
    enabled: bookingConfirmPollEnabled,
    retry: (failureCount, err) =>
      !isUnrecoverableBookingAccessError(err) && failureCount < 1,
    staleTime: 0,
    refetchOnWindowFocus: false,
    refetchIntervalInBackground: false,
    refetchInterval: (query) => {
      if (!bookingConfirmPollEnabled) return false;

      const latestStatus = query.state.data?.status;

      if (
        latestStatus === "confirmed" ||
        latestStatus === "cancelled" ||
        latestStatus === "expired"
      ) {
        return false;
      }

      if (isUnrecoverableBookingAccessError(query.state.error)) {
        return false;
      }

      return BOOKING_CONFIRM_POLL_INTERVAL_MS;
    },
  });

  const confirmAccessLost = Boolean(
    manualConfirmAccessLost ||
      (isAwaitingServerConfirm &&
        isUnrecoverableBookingAccessError(bookingConfirmQuery.error)),
  );

  const isConfirmPollingActive = Boolean(
    bookingConfirmPollEnabled && !confirmAccessLost,
  );

  useEffect(() => {
    const confirmedBooking = bookingConfirmQuery.data;

    if (!confirmedBooking || !booking || confirmedBooking.id !== booking.id) {
      return;
    }

    if (
      confirmedBooking.status !== booking.status ||
      confirmedBooking.total !== booking.total
    ) {
      dispatch({
        type: BOOKING_ACTIONS.SYNC_BOOKING,
        booking: confirmedBooking,
        guestToken,
      });
    }

    if (confirmedBooking.status === "confirmed") {
      navigate(`/bookings/${encodeURIComponent(confirmedBooking.id)}/success`, {
        replace: true,
      });
    }
  }, [booking, bookingConfirmQuery.data, dispatch, guestToken, navigate]);

  const createSessionMutation = useMutation({
    mutationFn: async () => {
      if (!booking?.id) {
        throw new Error("Thiếu thông tin booking.");
      }

      if (
        createSessionKeyRef.current.bookingId !== booking.id ||
        !createSessionKeyRef.current.key
      ) {
        const nextKey = getPaymentIdempotencyKey(
          booking.id,
          user?.id ?? "guest",
          booking.expiresAt,
          {
            rotate: rotateCreateSessionKeyRef.current,
            fingerprint: `${booking.total ?? ""}:${booking.currency ?? "VND"}`,
          },
        );

        createSessionKeyRef.current = {
          bookingId: booking.id,
          key: nextKey,
        };

        rotateCreateSessionKeyRef.current = false;
      }

      return createPaymentSession(
        booking.id,
        {
          idempotencyKey: createSessionKeyRef.current.key,
          ...paymentAuthOptions,
        },
        { maxRetries: 0 },
      );
    },

    onSuccess: (session) => {
      const stableSession = {
        ...session,
        bookingId: session.bookingId ?? booking.id,
      };

      const nextBooking =
        booking.status === "held"
          ? { ...booking, status: "pending_payment" }
          : booking;

      createSessionKeyRef.current = { bookingId: null, key: null };
      rotatedForFailedSessionIdRef.current = null;

      setActionError(null);
      setTimedOutSessionId(null);
      setAccessLostSessionId(null);

      dispatch({
        type: BOOKING_ACTIONS.SET_PAYMENT_SESSION,
        session: stableSession,
      });

      if (booking && booking.status === "held") {
        dispatch({
          type: BOOKING_ACTIONS.SYNC_BOOKING,
          booking: nextBooking,
          guestToken,
        });
      }

      navigate(location.pathname, {
        replace: true,
        state: {
          ...location.state,
          booking: nextBooking,
          guestToken,
          paymentSession: stableSession,
        },
      });
    },

    onError: (err) => {
      if (err?.status >= 400 && err?.status < 500 && err?.status !== 429) {
        createSessionKeyRef.current = { bookingId: null, key: null };
        rotateCreateSessionKeyRef.current = true;
      }

      if (err?.status === 409 && err?.code === "HOLD_EXPIRED") {
        dispatch({ type: BOOKING_ACTIONS.EXPIRE_ACTIVE_HOLD });
      }

      setActionError(describeFlowApiError(err, "booking"));
      queueMicrotask(() => errorAlertRef.current?.focus());
    },
  });

  const cancelMutation = useMutation({
    mutationFn: async () => {
      if (!booking?.id) {
        throw new Error("Thiếu thông tin booking.");
      }

      if (!cancelKeyRef.current) {
        cancelKeyRef.current = generateIdempotencyKey();
      }

      return cancelBooking(booking.id, {
        idempotencyKey: cancelKeyRef.current,
        ...paymentAuthOptions,
      });
    },

    onSuccess: (cancelledBooking) => {
      cancelKeyRef.current = null;
      setShowCancelConfirm(false);
      setActionError(null);

      setCancelledHoldSummary({
        booking: cancelledBooking,
        seatLabels: activeHold?.seatLabels ?? [],
        showtimeMeta,
      });

      dispatch({
        type: BOOKING_ACTIONS.SYNC_BOOKING,
        booking: cancelledBooking,
        guestToken,
      });

      queryClient.invalidateQueries({ queryKey: ["seat-map"] });

      navigate(location.pathname, { replace: true, state: null });
    },

    onError: (err) => {
      if (err?.status >= 400 && err?.status < 500 && err?.status !== 429) {
        cancelKeyRef.current = null;
      }

      setActionError(describeFlowApiError(err, "booking"));
      queueMicrotask(() => errorAlertRef.current?.focus());
    },
  });

  const cancelCheckoutMutation = useMutation({
    mutationFn: () =>
      cancelPaymentSession(booking.id, paymentSession.id, paymentAuthOptions),
    onSuccess: () => {
      setActionError(null);
      paymentPollQuery.refetch();
    },
    onError: (err) => {
      setActionError(describeFlowApiError(err, "booking"));
      queueMicrotask(() => errorAlertRef.current?.focus());
    },
  });
  const cancelCheckout = cancelCheckoutMutation.mutate;

  useEffect(() => {
    if (
      !activeBookingId ||
      paymentSessionStatus !== "pending" ||
      typeof BroadcastChannel === "undefined"
    ) {
      return undefined;
    }

    const channel = new BroadcastChannel("sepay-checkout");
    channel.onmessage = ({ data }) => {
      if (
        data?.bookingId === activeBookingId &&
        data?.paymentSessionId === paymentSessionId
      ) {
        cancelCheckout();
      }
    };

    return () => channel.close();
  }, [activeBookingId, cancelCheckout, paymentSessionId, paymentSessionStatus]);

  async function handleManualBookingStatusCheck() {
    if (!booking?.id) return;

    setActionError(null);

    try {
      const latest = await fetchBooking(booking.id, {
        ...paymentAuthOptions,
      });

      if (latest.status === "expired" && isPaymentSucceeded) {
        setExpiredAfterSuccessSummary({
          booking: latest,
          paymentSession,
          seatLabels: activeHold?.seatLabels ?? [],
          showtimeMeta,
        });
      }

      dispatch({
        type: BOOKING_ACTIONS.SYNC_BOOKING,
        booking: latest,
        guestToken,
      });

      if (latest.status === "confirmed") {
        navigate(`/bookings/${encodeURIComponent(latest.id)}/success`, {
          replace: true,
        });
      }
    } catch (err) {
      if (isUnrecoverableBookingAccessError(err) && paymentSession?.id) {
        setAccessLostSessionId(paymentSession.id);
      }

      setActionError(describeFlowApiError(err, "booking"));
      queueMicrotask(() => errorAlertRef.current?.focus());
    }
  }

  const paymentStatusMeta = paymentSession
    ? getPaymentStatusMeta(paymentSession.status)
    : null;

  const canRetryNewSession =
    isBookingActiveForHold &&
    !countdown?.expired &&
    (!paymentSession || paymentSession.status === "failed");

  return (
    <div className="container seat-booking-page">
      <BookingStepHeader
        showtimeId={normalizedShowtimeId || showtimeId}
        activeStep="payment"
        title="Thanh toán"
        description="Bước 4 / 4 · Thanh toán qua SePay; trạng thái xác nhận và vé luôn lấy từ Core API."
        backTo={`/booking/${encodeURIComponent(normalizedShowtimeId || showtimeId)}/checkout`}
        backLabel="Quay lại thông tin đặt vé"
        booking={booking}
        countdown={countdown}
        showtimeMeta={showtimeMeta}
      />

      {!validShowtimeId ||
      (!booking && !cancelledHoldSummary && !expiredAfterSuccessSummary) ? (
        <MissingHoldPanel
          showtimeId={normalizedShowtimeId || showtimeId}
          validShowtimeId={validShowtimeId}
          expired={state.holdExpiredNotice}
        />
      ) : !booking && expiredAfterSuccessSummary ? (
        <div className="seat-booking-layout">
          <section className="booking-flow-main" aria-label="Xử lý thanh toán">
            <div className="booking-card" role="alert">
              <div className="payment-state-banner is-warning">
                <Clock size={24} aria-hidden="true" />
                <div>
                  <h2>
                    Thanh toán đã ghi nhận · Cần đối soát trạng thái đặt vé
                  </h2>
                  <p>
                    Cổng thanh toán đã ghi nhận giao dịch nhưng đơn đặt chỗ{" "}
                    <strong>
                      {expiredAfterSuccessSummary.booking.bookingCode}
                    </strong>{" "}
                    đang ở trạng thái hết thời gian giữ ghế trên máy chủ. Hệ
                    thống chưa xác nhận vé thành công — vui lòng kiểm tra lại
                    tại mục Tra cứu vé.
                  </p>
                </div>
              </div>

              <div
                className="state-actions"
                style={{ justifyContent: "flex-start" }}
              >
                <Button asChild>
                  <Link to="/booking-lookup">Đi tới Tra cứu vé</Link>
                </Button>

                {accessToken && (
                  <Button asChild variant="outline">
                    <Link to="/account/bookings">Lịch sử đặt vé</Link>
                  </Button>
                )}
              </div>
            </div>
          </section>

          <BookingSummarySidebar
            booking={expiredAfterSuccessSummary.booking}
            seatLabels={expiredAfterSuccessSummary.seatLabels}
            selectedCombos={{}}
            comboCatalog={state.comboCatalog}
            showEstimatedComboDelta={false}
            countdown={null}
            hasGuestToken={false}
          />
        </div>
      ) : !booking && cancelledHoldSummary ? (
        <div className="seat-booking-layout">
          <section className="booking-flow-main" aria-label="Xử lý thanh toán">
            <div className="booking-card" role="status">
              <div className="payment-state-banner is-muted">
                <XCircle size={24} aria-hidden="true" />
                <div>
                  <h2>Đơn đặt vé đã được hủy</h2>
                  <p>
                    Ghế giữ tạm cho mã đặt chỗ{" "}
                    <strong>{cancelledHoldSummary.booking.bookingCode}</strong>{" "}
                    đã được giải phóng. Bạn có thể chọn lại ghế hoặc suất chiếu
                    khác bất cứ lúc nào.
                  </p>
                </div>
              </div>

              <div
                className="state-actions"
                style={{ justifyContent: "flex-start" }}
              >
                <Button asChild>
                  <Link
                    to={`/booking/${encodeURIComponent(normalizedShowtimeId)}/seats`}
                    onClick={() =>
                      dispatch({
                        type: BOOKING_ACTIONS.RESET_HOLD_FOR_RESELECTION,
                      })
                    }
                  >
                    Chọn lại ghế
                  </Link>
                </Button>

                <Button asChild variant="outline">
                  <Link to="/showtimes">Về lịch chiếu</Link>
                </Button>
              </div>
            </div>
          </section>

          <BookingSummarySidebar
            booking={cancelledHoldSummary.booking}
            seatLabels={cancelledHoldSummary.seatLabels}
            selectedCombos={{}}
            comboCatalog={state.comboCatalog}
            showEstimatedComboDelta={false}
            countdown={null}
            hasGuestToken={false}
          />
        </div>
      ) : (
        <div className="seat-booking-layout">
          <section className="booking-flow-main" aria-label="Xử lý thanh toán">
            {actionError && (
              <div
                ref={errorAlertRef}
                tabIndex={-1}
                role="alert"
                className={`seat-alert ${
                  actionError.status === 409
                    ? "seat-alert-conflict"
                    : "seat-alert-error"
                }`}
              >
                <AlertCircle
                  size={20}
                  aria-hidden="true"
                  className="seat-alert-icon"
                />

                <div className="seat-alert-body">
                  <h2>{actionError.title}</h2>
                  <p>{actionError.message}</p>

                  {actionError.requestId && (
                    <p className="seat-alert-meta">
                      Mã tra cứu lỗi: {actionError.requestId}
                    </p>
                  )}

                  {actionError.code === "CONTACT_REQUIRED" && (
                    <div
                      className="state-actions"
                      style={{
                        justifyContent: "flex-start",
                        marginTop: "10px",
                      }}
                    >
                      <Button asChild variant="outline">
                        <Link
                          to={`/booking/${encodeURIComponent(normalizedShowtimeId)}/checkout`}
                        >
                          Quay lại nhập thông tin liên hệ
                        </Link>
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {booking.status === "confirmed" ? (
              <div className="booking-card" role="status">
                <div className="payment-state-banner is-success">
                  <CheckCircle2 size={24} aria-hidden="true" />
                  <div>
                    <h2>Đặt vé đã được máy chủ xác nhận</h2>
                    <p>
                      Thanh toán đã hoàn tất và vé điện tử đã sẵn sàng cho mã
                      đặt chỗ <strong>{booking.bookingCode}</strong>.
                    </p>
                  </div>
                </div>

                <div
                  className="state-actions"
                  style={{ justifyContent: "flex-start" }}
                >
                  <Button asChild>
                    <Link
                      to={`/bookings/${encodeURIComponent(booking.id)}/success`}
                    >
                      Xem vé điện tử{" "}
                      <ArrowRight size={16} aria-hidden="true" />
                    </Link>
                  </Button>
                </div>
              </div>
            ) : booking.status === "cancelled" ? (
              <div className="booking-card" role="status">
                <div className="payment-state-banner is-muted">
                  <XCircle size={24} aria-hidden="true" />
                  <div>
                    <h2>Đơn đặt vé đã được hủy</h2>
                    <p>
                      Ghế giữ tạm cho mã đặt chỗ{" "}
                      <strong>{booking.bookingCode}</strong> đã được giải
                      phóng. Bạn có thể chọn lại suất chiếu khác bất cứ lúc
                      nào.
                    </p>
                  </div>
                </div>

                <div
                  className="state-actions"
                  style={{ justifyContent: "flex-start" }}
                >
                  <Button asChild>
                    <Link
                      to={`/booking/${encodeURIComponent(normalizedShowtimeId)}/seats`}
                    >
                      Chọn lại ghế
                    </Link>
                  </Button>

                  <Button asChild variant="outline">
                    <Link to="/showtimes">Về lịch chiếu</Link>
                  </Button>
                </div>
              </div>
            ) : (booking.status === "expired" || countdown?.expired) &&
              !isPaymentSucceeded ? (
              <div className="booking-card" role="alert">
                <div className="payment-state-banner is-danger">
                  <Clock size={24} aria-hidden="true" />
                  <div>
                    <h2>Phiên giữ ghế đã hết hạn</h2>
                    <p>
                      Đơn đặt vé đã quá thời gian giữ ghế nên không thể tiếp
                      tục thanh toán. Vui lòng quay lại sơ đồ ghế để chọn lại.
                    </p>
                  </div>
                </div>

                <div
                  className="state-actions"
                  style={{ justifyContent: "flex-start" }}
                >
                  <Button asChild>
                    <Link
                      to={`/booking/${encodeURIComponent(normalizedShowtimeId)}/seats`}
                    >
                      Chọn lại ghế
                    </Link>
                  </Button>
                </div>
              </div>
            ) : !paymentSession ? (
              <div className="booking-card">
                <div className="booking-card-header">
                  <h2>Khởi tạo phiên thanh toán</h2>
                  <p>
                    Core API sẽ tạo phiên thanh toán với tổng tiền đã được máy
                    chủ chốt là{" "}
                    <strong>{formatCurrencyVnd(booking.total)}</strong>. Thời
                    hạn phiên không vượt quá thời gian giữ ghế hiện tại.
                  </p>
                </div>

                <div className="payment-notice-box">
                  <CreditCard size={18} aria-hidden="true" />
                  <p>
                    Hệ thống hỗ trợ thanh toán qua SePay Sandbox. Giao dịch chỉ
                    được tính là thành công khi Core API xác nhận trạng thái
                    đặt vé <code>confirmed</code>.
                  </p>
                </div>

                <div className="booking-form-actions">
                  <Button asChild variant="outline">
                    <Link
                      to={`/booking/${encodeURIComponent(normalizedShowtimeId)}/checkout`}
                    >
                      <ArrowLeft size={16} aria-hidden="true" /> Quay lại bước
                      thông tin
                    </Link>
                  </Button>

                  <Button
                    type="button"
                    disabled={
                      createSessionMutation.isPending || countdown?.expired
                    }
                    onClick={() => createSessionMutation.mutate()}
                  >
                    {createSessionMutation.isPending ? (
                      <>
                        <Loader2
                          size={16}
                          className="seat-spin"
                          aria-hidden="true"
                        />{" "}
                        Đang tạo phiên thanh toán…
                      </>
                    ) : (
                      <>
                        <CreditCard size={16} aria-hidden="true" /> Tạo phiên
                        thanh toán
                      </>
                    )}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="booking-card">
                <div className="payment-session-header">
                  <div>
                    <p className="eyebrow">PHIÊN THANH TOÁN</p>
                    <h2>Theo dõi &amp; xác nhận thanh toán</h2>
                  </div>

                  {paymentStatusMeta && (
                    <StatusBadge tone={paymentStatusMeta.tone}>
                      {paymentStatusMeta.label}
                    </StatusBadge>
                  )}
                </div>

                <dl className="payment-facts-grid">
                  <div>
                    <dt>Mã phiên thanh toán</dt>
                    <dd>
                      <code className="payment-id-code">
                        {paymentSession.id}
                      </code>
                    </dd>
                  </div>

                  <div>
                    <dt>Số tiền (Core API)</dt>
                    <dd className="seat-total-price">
                      {formatCurrencyVnd(paymentSession.amount)}
                    </dd>
                  </div>

                  <div>
                    <dt>Hết hạn lúc</dt>
                    <dd>
                      {formatTimeHoChiMinh(paymentSession.expiresAt) || "—"}
                    </dd>
                  </div>

                  <div>
                    <dt>Trạng thái đồng bộ</dt>
                    <dd className="payment-sync-cell">
                      {paymentPollEnabled ? (
                        <>
                          <RefreshCw
                            size={13}
                            className={
                              paymentPollQuery.isFetching ? "seat-spin" : ""
                            }
                            aria-hidden="true"
                          />
                          Đang kiểm tra mỗi 2 giây
                        </>
                      ) : isConfirmPollingActive ? (
                        <>
                          <Loader2
                            size={13}
                            className="seat-spin"
                            aria-hidden="true"
                          />
                          Đang chờ Core API xác nhận vé
                        </>
                      ) : (
                        "Đã dừng đồng bộ tự động"
                      )}
                    </dd>
                  </div>
                </dl>

                {paymentSession.status === "pending" && (
                  <>
                    {safeCheckoutUrl &&
                    Array.isArray(paymentSession.checkoutFields) &&
                    paymentSession.checkoutFields.length > 0 ? (
                      <div className="payment-sim-panel">
                        <h3>Thanh toán qua SePay Sandbox</h3>
                        <p>
                          Số tiền thanh toán được lấy từ Core API. Cổng SePay
                          Sandbox sẽ mở ở tab mới — hãy giữ nguyên tab này và
                          quay lại sau khi hoàn tất để tự động nhận hoá đơn và
                          vé điện tử.
                        </p>

                        <form
                          action={safeCheckoutUrl}
                          method="POST"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="payment-sim-actions"
                        >
                          {paymentSession.checkoutFields.map(
                            ({ name, value }) => (
                              <input
                                key={name}
                                type="hidden"
                                name={name}
                                value={value}
                              />
                            ),
                          )}

                          <Button type="submit" disabled={countdown?.expired}>
                            <CreditCard size={16} aria-hidden="true" />
                            Thanh toán qua SePay Sandbox
                          </Button>
                        </form>

                        <Button
                          type="button"
                          variant="outline"
                          disabled={cancelCheckoutMutation.isPending}
                          onClick={() => cancelCheckout()}
                        >
                          <XCircle size={16} aria-hidden="true" />
                          Hủy phiên thanh toán này
                        </Button>
                      </div>
                    ) : (
                      <div className="payment-state-banner is-warning">
                        <AlertCircle size={22} aria-hidden="true" />
                        <div>
                          <h3>Cổng thanh toán chưa được cấu hình đầy đủ</h3>
                          <p>
                            Phiên thanh toán đã được tạo nhưng dịch vụ thanh
                            toán chưa trả về thông tin biểu mẫu SePay. Hãy kiểm
                            tra cấu hình <code>SEPAY_MERCHANT_ID</code> và{" "}
                            <code>SEPAY_SECRET_KEY</code> trong môi trường chạy
                            Payment Service.
                          </p>
                        </div>
                      </div>
                    )}
                  </>
                )}

                {paymentSession.status === "succeeded" &&
                  !confirmTimedOut &&
                  !confirmAccessLost && (
                    <div
                      className="payment-state-banner is-warning"
                      role="status"
                      aria-live="polite"
                    >
                      <Loader2
                        size={22}
                        className="seat-spin"
                        aria-hidden="true"
                      />
                      <div>
                        <h3>
                          Thanh toán đã ghi nhận · Đang chờ máy chủ xác nhận
                          đặt vé
                        </h3>
                        <p>
                          Hệ thống đang kiểm tra trạng thái đơn đặt chỗ{" "}
                          <strong>{booking.bookingCode}</strong> với Core API
                          (tối đa 30 giây). Vé điện tử sẽ chỉ hiển thị khi máy
                          chủ chuyển trạng thái sang{" "}
                          <strong>Đã xác nhận</strong>.
                        </p>
                      </div>
                    </div>
                  )}

                {paymentSession.status === "succeeded" && confirmAccessLost && (
                  <div className="payment-state-banner is-warning" role="alert">
                    <Clock size={22} aria-hidden="true" />
                    <div>
                      <h3>Không thể tự động kiểm tra trạng thái xác nhận</h3>
                      <p>
                        Cổng thanh toán đã ghi nhận giao dịch cho mã đặt chỗ{" "}
                        <strong>{booking.bookingCode}</strong>, nhưng phiên truy
                        cập hiện tại đã hết hiệu lực nên không thể tiếp tục
                        kiểm tra tự động. Hệ thống chưa xác nhận vé thành công
                        — vui lòng dùng mục Tra cứu vé để kiểm tra kết quả cuối
                        cùng.
                      </p>

                      <div
                        className="state-actions"
                        style={{
                          justifyContent: "flex-start",
                          marginTop: "12px",
                        }}
                      >
                        <Button asChild>
                          <Link to="/booking-lookup">
                            Đi tới Tra cứu vé
                          </Link>
                        </Button>

                        {!isGuestPaymentFlow && (
                          <Button asChild variant="outline">
                            <Link to="/account/bookings">
                              Lịch sử đặt vé
                            </Link>
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {paymentSession.status === "succeeded" &&
                  confirmTimedOut &&
                  !confirmAccessLost && (
                    <div
                      className="payment-state-banner is-warning"
                      role="alert"
                    >
                      <Clock size={22} aria-hidden="true" />
                      <div>
                        <h3>Đang chờ hệ thống hoàn tất xác nhận</h3>
                        <p>
                          Cổng thanh toán đã báo hoàn tất nhưng máy chủ vẫn
                          đang xử lý xác nhận cho mã đặt chỗ{" "}
                          <strong>{booking.bookingCode}</strong>. Hệ thống chưa
                          xác nhận vé thành công — bạn hãy kiểm tra lại trạng
                          thái hoặc dùng mục Tra cứu vé.
                        </p>

                        <div
                          className="state-actions"
                          style={{
                            justifyContent: "flex-start",
                            marginTop: "12px",
                          }}
                        >
                          {!(isGuestPaymentFlow && countdown?.expired) && (
                            <Button
                              type="button"
                              onClick={handleManualBookingStatusCheck}
                            >
                              <RotateCcw size={15} aria-hidden="true" /> Kiểm
                              tra lại trạng thái
                            </Button>
                          )}

                          <Button
                            asChild
                            variant={
                              isGuestPaymentFlow && countdown?.expired
                                ? "default"
                                : "outline"
                            }
                          >
                            <Link to="/booking-lookup">
                              Đi tới Tra cứu vé
                            </Link>
                          </Button>

                          {!(isGuestPaymentFlow && countdown?.expired) && (
                            <Button asChild variant="outline">
                              <Link
                                to={`/bookings/${encodeURIComponent(booking.id)}/success`}
                              >
                                Xem trang kết quả
                              </Link>
                            </Button>
                          )}

                          {!isGuestPaymentFlow && (
                            <Button asChild variant="outline">
                              <Link to="/account/bookings">
                                Lịch sử đặt vé
                              </Link>
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                {paymentSession.status === "failed" && (
                  <div className="payment-state-banner is-danger" role="alert">
                    <XCircle size={22} aria-hidden="true" />
                    <div>
                      <h3>Thanh toán không thành công</h3>
                      <p>
                        Phiên thanh toán vừa rồi đã thất bại nên đặt vé chưa
                        được xác nhận.
                        {canRetryNewSession
                          ? " Thời gian giữ ghế vẫn còn hiệu lực — bạn có thể tạo phiên thanh toán mới để thử lại."
                          : " Phiên giữ ghế đã hết hạn, vui lòng chọn lại ghế."}
                      </p>

                      {canRetryNewSession && (
                        <div
                          className="state-actions"
                          style={{
                            justifyContent: "flex-start",
                            marginTop: "12px",
                          }}
                        >
                          <Button
                            type="button"
                            disabled={createSessionMutation.isPending}
                            onClick={() => {
                              // Chỉ xoay Idempotency-Key một lần cho mỗi phiên thất bại.
                              if (
                                paymentSession?.status === "failed" &&
                                rotatedForFailedSessionIdRef.current !==
                                  paymentSession.id
                              ) {
                                createSessionKeyRef.current = {
                                  bookingId: null,
                                  key: null,
                                };

                                rotateCreateSessionKeyRef.current = true;
                                rotatedForFailedSessionIdRef.current =
                                  paymentSession.id;
                              }

                              createSessionMutation.mutate();
                            }}
                          >
                            {createSessionMutation.isPending ? (
                              <>
                                <Loader2
                                  size={15}
                                  className="seat-spin"
                                  aria-hidden="true"
                                />{" "}
                                Đang tạo phiên mới…
                              </>
                            ) : (
                              <>
                                <RotateCcw size={15} aria-hidden="true" /> Tạo
                                phiên thanh toán mới
                              </>
                            )}
                          </Button>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {paymentSession.status === "expired" && (
                  <div className="payment-state-banner is-danger" role="alert">
                    <Clock size={22} aria-hidden="true" />
                    <div>
                      <h3>Phiên thanh toán đã hết hạn</h3>
                      <p>
                        Phiên thanh toán đã hết hiệu lực. Hãy quay lại sơ đồ
                        ghế để chọn lại suất chiếu và ghế.
                      </p>

                      <div
                        className="state-actions"
                        style={{
                          justifyContent: "flex-start",
                          marginTop: "12px",
                        }}
                      >
                        <Button asChild>
                          <Link
                            to={`/booking/${encodeURIComponent(normalizedShowtimeId)}/seats`}
                          >
                            Chọn lại ghế
                          </Link>
                        </Button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {booking.canCancel &&
              isBookingActiveForHold &&
              paymentSession?.status !== "succeeded" && (
                <div className="booking-cancel-strip">
                  {!showCancelConfirm ? (
                    <button
                      type="button"
                      className="cancel-trigger-link"
                      onClick={() => setShowCancelConfirm(true)}
                    >
                      Hủy phiên giữ chỗ này
                    </button>
                  ) : (
                    <div
                      className="cancel-confirm-box"
                      role="alertdialog"
                      aria-label="Xác nhận hủy giữ ghế"
                    >
                      <p>
                        Bạn có chắc muốn hủy giữ ghế cho mã đặt chỗ{" "}
                        <strong>{booking.bookingCode}</strong>? Ghế sẽ được
                        giải phóng ngay.
                      </p>

                      <div className="cancel-confirm-actions">
                        <Button
                          type="button"
                          variant="outline"
                          disabled={cancelMutation.isPending}
                          onClick={() => setShowCancelConfirm(false)}
                        >
                          Giữ lại
                        </Button>

                        <Button
                          type="button"
                          variant="danger"
                          disabled={cancelMutation.isPending}
                          onClick={() => cancelMutation.mutate()}
                        >
                          {cancelMutation.isPending
                            ? "Đang hủy…"
                            : "Xác nhận hủy giữ chỗ"}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}
          </section>

          <BookingSummarySidebar
            booking={booking}
            seatLabels={activeHold.seatLabels}
            selectedCombos={state.selectedCombos}
            comboCatalog={state.comboCatalog}
            showEstimatedComboDelta={false}
            countdown={countdown}
            hasGuestToken={Boolean(guestToken)}
          />
        </div>
      )}
    </div>
  );
}
