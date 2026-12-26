import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Armchair,
  ArrowRight,
  CheckCircle2,
  Clock,
  Info,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  X,
} from "lucide-react";
import { Button } from "../components/ui/button";
import { BookingStepHeader } from "../components/booking/booking-header";
import { SeatMap } from "../components/booking/seat-map";
import {
  cancelBooking,
  createSeatHold,
  fetchBooking,
  fetchSeatMap,
  generateIdempotencyKey,
} from "../lib/api";
import {
  MAX_SELECTED_SEATS,
  SEAT_POLL_INTERVAL_MS,
  applyHeldSeatsToSeatMap,
  buildHoldIntentSignature,
  compareSeats,
  describeBookingApiError,
  findSingleSeatGapViolations,
  formatCurrencyVnd,
  formatRemainingCountdown,
  formatSeatCode,
  formatTimeHoChiMinh,
  getSeatTypeLabel,
  shouldAcceptIncomingSeatMap,
} from "../lib/seat-booking";
import { useDocumentVisibility } from "../lib/booking-hooks";
import { describeFlowApiError } from "../lib/booking-flow";
import { useHoldRecovery } from "../lib/use-hold-recovery";
import { isUuid } from "../lib/validation";
import { useAuth } from "../state/auth-context";
import { BOOKING_ACTIONS, useBooking } from "../state/booking-store";

function SeatPageHeader({ showtimeId, backTo, showtimeMeta }) {
  return (
    <BookingStepHeader
      showtimeId={showtimeId}
      activeStep="seats"
      title="Chọn ghế"
      description="Bước 1 / 4 · Chọn vị trí ngồi yêu thích và giữ ghế tạm thời trên hệ thống."
      backTo={backTo}
      showtimeMeta={showtimeMeta}
    />
  );
}

export function Component() {
  const { showtimeId = "" } = useParams();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { accessToken, user } = useAuth();
  const { state, dispatch } = useBooking();
  const isDocumentVisible = useDocumentVisibility();

  const backTo =
    typeof location.state?.fromShowtimes === "string" &&
    location.state.fromShowtimes.startsWith("/showtimes")
      ? location.state.fromShowtimes
      : "/showtimes";

  const validShowtimeId = isUuid(showtimeId);
  const normalizedShowtimeId = validShowtimeId ? showtimeId.toLowerCase() : "";
  const seatMapQueryKey = useMemo(
    () => ["seat-map", normalizedShowtimeId],
    [normalizedShowtimeId],
  );

  // Epoch tăng mỗi khi bắt đầu hoặc kết thúc request giữ ghế để chặn response polling cũ ghi đè.
  const holdEpochRef = useRef(0);
  const holdAbortRef = useRef(null);
  const conflictAlertRef = useRef(null);
  const prevVisibleRef = useRef(isDocumentVisible);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [cooldownUntilMs, setCooldownUntilMs] = useState(0);
  const [isReleasing, setIsReleasing] = useState(false);
  const [confirmReleaseId, setConfirmReleaseId] = useState(null);
  const [releaseError, setReleaseError] = useState(null);
  const releaseKeyRef = useRef(null);
  const releaseTriggerRef = useRef(null);

  useEffect(() => {
    if (!validShowtimeId) return;
    dispatch({
      type: BOOKING_ACTIONS.SET_SHOWTIME,
      showtimeId: normalizedShowtimeId,
    });
    if (location.state?.showtimeMeta) {
      dispatch({
        type: BOOKING_ACTIONS.SET_SHOWTIME_META,
        meta: {
          ...location.state.showtimeMeta,
          id: normalizedShowtimeId,
        },
      });
    }
  }, [dispatch, location.state?.showtimeMeta, normalizedShowtimeId, validShowtimeId]);

  const { isRecovering } = useHoldRecovery(normalizedShowtimeId);

  const showtimeMeta =
    state.showtimeMeta?.id?.toLowerCase() === normalizedShowtimeId ? state.showtimeMeta : null;

  const activeHoldForShowtime =
    state.activeHold?.booking?.showtimeId?.toLowerCase() === normalizedShowtimeId &&
    (state.activeHold?.booking?.status === "held" ||
      state.activeHold?.booking?.status === "pending_payment")
      ? state.activeHold
      : null;

  const confirmRelease = Boolean(
    confirmReleaseId && confirmReleaseId === activeHoldForShowtime?.booking?.id,
  );
  const visibleReleaseError =
    releaseError?.showtimeId === normalizedShowtimeId ? releaseError : null;

  function closeReleaseConfirm() {
    setConfirmReleaseId(null);
    releaseTriggerRef.current?.focus();
  }

  const {
    data: seatMap,
    isPending,
    isError,
    error,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: seatMapQueryKey,
    queryFn: async ({ signal }) => {
      const requestEpoch = holdEpochRef.current;
      const incoming = await fetchSeatMap(normalizedShowtimeId, { signal });
      const cached = queryClient.getQueryData(seatMapQueryKey);

      // Nếu trong lúc poll có tương tác giữ ghế mới hoàn tất, không cho bản chụp cũ ghi đè cache mới.
      if (cached && requestEpoch !== holdEpochRef.current) {
        return cached;
      }
      if (cached && !shouldAcceptIncomingSeatMap(cached, incoming)) {
        return cached;
      }
      return incoming;
    },
    enabled: validShowtimeId,
    staleTime: 1_000,
    gcTime: 60_000,
    refetchOnWindowFocus: false,
    refetchIntervalInBackground: false,
    refetchInterval: (query) => {
      if (!validShowtimeId || !isDocumentVisible || state.isSubmittingHold) {
        return false;
      }
      const errStatus = query.state.error?.status;
      if (errStatus === 400 || errStatus === 404 || errStatus === 501) {
        return false;
      }
      return SEAT_POLL_INTERVAL_MS;
    },
  });

  // Dừng request polling đang bay khi ẩn tab hoặc rời khỏi route.
  useEffect(() => {
    if (!validShowtimeId) return undefined;
    if (!isDocumentVisible && seatMap) {
      queryClient.cancelQueries({ queryKey: seatMapQueryKey });
    }
    return undefined;
  }, [isDocumentVisible, queryClient, seatMap, seatMapQueryKey, validShowtimeId]);

  useEffect(() => {
    return () => {
      holdAbortRef.current?.abort();
    };
  }, []);

  // Khi người dùng mở lại tab sau khi ẩn, đồng bộ lại ngay một lần.
  useEffect(() => {
    const wasVisible = prevVisibleRef.current;
    prevVisibleRef.current = isDocumentVisible;
    if (
      !wasVisible &&
      isDocumentVisible &&
      validShowtimeId &&
      seatMap &&
      !state.isSubmittingHold
    ) {
      refetch();
    }
  }, [isDocumentVisible, refetch, seatMap, state.isSubmittingHold, validShowtimeId]);

  // Đối chiếu ghế đang chọn với dữ liệu mới từ polling: giữ nguyên lựa chọn còn trống, chỉ loại bỏ ghế vừa mất.
  useEffect(() => {
    if (!seatMap?.seats || state.isSubmittingHold) return;
    if (seatMap.cinemaId) {
      dispatch({
        type: BOOKING_ACTIONS.SET_SHOWTIME_META,
        meta: {
          id: normalizedShowtimeId,
          cinemaId: seatMap.cinemaId,
          ...(seatMap.showtime ?? {}),
        },
      });
    }
    dispatch({
      type: BOOKING_ACTIONS.SYNC_SEAT_MAP,
      seats: seatMap.seats,
    });
  }, [dispatch, normalizedShowtimeId, seatMap, state.isSubmittingHold]);

  // Đồng hồ đếm ngược thời gian giữ ghế và thời gian chờ rate-limit (429).
  const hasHoldExpiry = Boolean(activeHoldForShowtime?.booking?.expiresAt);
  const hasCooldown = cooldownUntilMs > nowMs;

  useEffect(() => {
    if (!hasHoldExpiry && !hasCooldown) return undefined;
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1_000);
    return () => clearInterval(timer);
  }, [hasCooldown, hasHoldExpiry]);

  const holdCountdown = activeHoldForShowtime?.booking?.expiresAt
    ? formatRemainingCountdown(activeHoldForShowtime.booking.expiresAt, nowMs)
    : null;

  useEffect(() => {
    if (!activeHoldForShowtime || !holdCountdown?.expired) return;
    dispatch({ type: BOOKING_ACTIONS.EXPIRE_ACTIVE_HOLD });
    refetch();
  }, [activeHoldForShowtime, dispatch, holdCountdown?.expired, refetch]);

  const seats = useMemo(() => seatMap?.seats ?? [], [seatMap]);
  const seatById = useMemo(() => new Map(seats.map((seat) => [seat.id, seat])), [seats]);

  const selectedSeats = useMemo(() => {
    return state.selectedSeatIds
      .map((id) => seatById.get(id))
      .filter(Boolean)
      .sort(compareSeats);
  }, [seatById, state.selectedSeatIds]);

  const estimatedTotal = useMemo(
    () => selectedSeats.reduce((sum, seat) => sum + (seat.price || 0), 0),
    [selectedSeats],
  );

  const isolatedSeats = useMemo(
    () => findSingleSeatGapViolations(seats, state.selectedSeatIds),
    [seats, state.selectedSeatIds],
  );

  const heldByMeSeatIds = useMemo(
    () => activeHoldForShowtime?.booking?.seatIds ?? [],
    [activeHoldForShowtime],
  );

  const availabilityStats = useMemo(() => {
    const heldByMeSet = new Set(heldByMeSeatIds);
    let availableCount = 0;
    for (const seat of seats) {
      if (seat.status === "available" && !heldByMeSet.has(seat.id)) {
        availableCount += 1;
      }
    }
    return {
      total: seats.length,
      available: availableCount,
    };
  }, [heldByMeSeatIds, seats]);

  const heldSeatLabels = useMemo(() => {
    if (!activeHoldForShowtime) return [];
    const mapped = (activeHoldForShowtime.booking?.seatIds ?? [])
      .map((id) => seatById.get(id))
      .filter(Boolean)
      .sort(compareSeats)
      .map(formatSeatCode);
    return mapped.length > 0 ? mapped : activeHoldForShowtime.seatLabels;
  }, [activeHoldForShowtime, seatById]);

  const cooldownSeconds = Math.max(0, Math.ceil((cooldownUntilMs - nowMs) / 1000));

  // Trả ghế trên server trước khi cho chọn lại; nếu không, ghế cũ vẫn bị khóa tới khi hết giờ.
  async function handleReleaseHold() {
    if (!activeHoldForShowtime || isReleasing) return;
    const { booking, guestToken } = activeHoldForShowtime;
    const authOptions = guestToken
      ? { authMode: "guest", guestToken }
      : { authMode: "account", accessToken: accessToken || undefined };
    // Khóa chống gửi trùng gắn với từng đơn, không dùng lại cho đơn giữ ghế sau.
    if (releaseKeyRef.current?.bookingId !== booking.id) {
      releaseKeyRef.current = { bookingId: booking.id, key: generateIdempotencyKey() };
    }
    setIsReleasing(true);
    setReleaseError(null);
    try {
      await cancelBooking(booking.id, {
        ...authOptions,
        idempotencyKey: releaseKeyRef.current.key,
        onlyHold: true,
      });
      releaseKeyRef.current = null;
      setConfirmReleaseId(null);
      holdEpochRef.current += 1;
      dispatch({ type: BOOKING_ACTIONS.RESET_HOLD_FOR_RESELECTION });
      refetch();
    } catch (err) {
      let confirmedBookingId = null;
      if (err?.status >= 400 && err?.status < 500 && err?.status !== 429) {
        releaseKeyRef.current = null;
        // Đơn có thể vừa hết hạn hoặc vừa thanh toán xong: lấy lại trạng thái thật.
        const latest = await fetchBooking(booking.id, authOptions).catch(() => null);
        if (latest) {
          if (latest.status === "confirmed") confirmedBookingId = latest.id;
          dispatch({ type: BOOKING_ACTIONS.SYNC_BOOKING, booking: latest, guestToken });
        }
        refetch();
      }
      setReleaseError({
        ...describeFlowApiError(err, "booking"),
        showtimeId: normalizedShowtimeId,
        confirmedBookingId,
      });
    } finally {
      setIsReleasing(false);
    }
  }

  async function handleHoldSubmit() {
    if (
      !validShowtimeId ||
      selectedSeats.length === 0 ||
      selectedSeats.length > MAX_SELECTED_SEATS ||
      isolatedSeats.length > 0 ||
      isRecovering ||
      state.isSubmittingHold ||
      cooldownSeconds > 0
    ) {
      return;
    }

    const seatIdsToHold = selectedSeats.map((seat) => seat.id);
    const seatLabelsSnapshot = selectedSeats.map(formatSeatCode);
    const signature = buildHoldIntentSignature(normalizedShowtimeId, seatIdsToHold);
    const idempotencyKey =
      state.pendingIntent?.signature === signature
        ? state.pendingIntent.idempotencyKey
        : generateIdempotencyKey();

    holdEpochRef.current += 1;
    await queryClient.cancelQueries({ queryKey: seatMapQueryKey });

    holdAbortRef.current?.abort();
    const controller = new AbortController();
    holdAbortRef.current = controller;

    dispatch({
      type: BOOKING_ACTIONS.HOLD_STARTED,
      signature,
      idempotencyKey,
    });

    try {
      const result = await createSeatHold(
        {
          showtimeId: normalizedShowtimeId,
          seatIds: seatIdsToHold,
          idempotencyKey,
          accessToken: accessToken || undefined,
        },
        { signal: controller.signal },
      );

      holdEpochRef.current += 1;
      const confirmedSeatIds = result?.booking?.seatIds ?? seatIdsToHold;
      queryClient.setQueryData(seatMapQueryKey, (prev) =>
        applyHeldSeatsToSeatMap(prev, confirmedSeatIds),
      );

      setNowMs(Date.now());
      dispatch({
        type: BOOKING_ACTIONS.HOLD_SUCCEEDED,
        booking: result.booking,
        guestToken: result.guestToken ?? null,
        seatLabels: seatLabelsSnapshot,
      });

      // Đồng bộ lại version mới nhất từ server ở nền.
      refetch();
    } catch (err) {
      if (err?.name === "AbortError") return;
      holdEpochRef.current += 1;

      const described = describeBookingApiError(err);

      if (err?.status === 409) {
        // Khi 409 Conflict: tải lại ngay sơ đồ ghế mới nhất và cập nhật lại lựa chọn.
        let latestSeats;
        try {
          const refreshed = await fetchSeatMap(normalizedShowtimeId, {
            signal: controller.signal,
          });
          holdEpochRef.current += 1;
          queryClient.setQueryData(seatMapQueryKey, refreshed);
          latestSeats = refreshed?.seats;
        } catch {
          latestSeats = queryClient.getQueryData(seatMapQueryKey)?.seats;
        }

        dispatch({
          type: BOOKING_ACTIONS.HOLD_FAILED,
          clearIntent: true,
          seats: latestSeats,
          errorInfo: {
            ...described,
            status: err.status,
            code: err.code,
            isConflict: true,
          },
        });

        queueMicrotask(() => {
          conflictAlertRef.current?.focus();
        });
        return;
      }

      if (err?.status === 429 && Number.isFinite(err.retryAfterSeconds) && err.retryAfterSeconds > 0) {
        const currentMs = Date.now();
        setNowMs(currentMs);
        setCooldownUntilMs(currentMs + err.retryAfterSeconds * 1000);
      }

      const isTerminalClientError =
        err?.status >= 400 && err?.status < 500 && err?.status !== 429;

      dispatch({
        type: BOOKING_ACTIONS.HOLD_FAILED,
        clearIntent: isTerminalClientError,
        errorInfo: {
          ...described,
          status: err?.status ?? 0,
          code: err?.code ?? "REQUEST_FAILED",
          isConflict: false,
        },
      });
    }
  }

  if (!validShowtimeId) {
    return (
      <div className="container seat-booking-page">
        <SeatPageHeader showtimeId={showtimeId} backTo={backTo} />
        <section className="state-panel" role="alert">
          <span className="empty-icon">
            <AlertCircle size={28} aria-hidden="true" />
          </span>
          <h2>Mã suất chiếu không hợp lệ</h2>
          <p>
            Định dạng mã suất chiếu trên đường dẫn không hợp lệ. Vui lòng chọn lại suất
            chiếu từ lịch chiếu hoặc danh sách phim.
          </p>
          <div className="state-actions">
            <Button asChild>
              <Link to="/showtimes">Xem lịch chiếu</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/movies">Khám phá phim</Link>
            </Button>
          </div>
        </section>
      </div>
    );
  }

  if (isPending) {
    return (
      <div
        className="container seat-booking-page"
        role="status"
        aria-label="Đang tải sơ đồ ghế"
      >
        <SeatPageHeader showtimeId={normalizedShowtimeId} backTo={backTo} showtimeMeta={showtimeMeta} />
        <div className="seat-booking-layout" aria-hidden="true">
          <div className="seat-map-card seat-map-skeleton">
            <div className="skeleton-line short seat-skeleton-screen" />
            <div className="seat-skeleton-grid">
              {Array.from({ length: 4 }).map((_, rowIdx) => (
                <div key={rowIdx} className="seat-skeleton-row">
                  {Array.from({ length: 8 }).map((__, colIdx) => (
                    <span key={colIdx} className="seat-skeleton-cell" />
                  ))}
                </div>
              ))}
            </div>
          </div>
          <div className="seat-summary-card">
            <div className="skeleton-line short" />
            <div className="skeleton-line title" />
            <div className="skeleton-line" />
            <div className="skeleton-line" />
          </div>
        </div>
        <p className="sr-only">Đang tải sơ đồ ghế phòng chiếu...</p>
      </div>
    );
  }

  if (isError && !seatMap) {
    const described = describeBookingApiError(error);
    const canRetry = error?.status !== 404 && error?.status !== 400;

    return (
      <div className="container seat-booking-page">
        <SeatPageHeader showtimeId={normalizedShowtimeId} backTo={backTo} showtimeMeta={showtimeMeta} />
        <section className="state-panel" role="alert">
          <span className="empty-icon">
            <AlertCircle size={28} aria-hidden="true" />
          </span>
          <h2>{error?.status === 404 ? "Không tìm thấy suất chiếu" : "Không thể tải sơ đồ ghế"}</h2>
          <p>{described.message}</p>
          {described.requestId && (
            <p className="muted">Mã tra cứu lỗi: {described.requestId}</p>
          )}
          <div className="state-actions">
            {canRetry && (
              <Button type="button" onClick={() => refetch()}>
                <RotateCcw size={16} aria-hidden="true" /> Thử lại
              </Button>
            )}
            <Button asChild variant={canRetry ? "outline" : "default"}>
              <Link to="/showtimes">Về lịch chiếu</Link>
            </Button>
          </div>
        </section>
      </div>
    );
  }

  if (seats.length === 0) {
    return (
      <div className="container seat-booking-page">
        <SeatPageHeader showtimeId={normalizedShowtimeId} backTo={backTo} showtimeMeta={showtimeMeta} />
        <section className="state-panel" role="status">
          <span className="empty-icon">
            <Armchair size={28} aria-hidden="true" />
          </span>
          <h2>Chưa có sơ đồ ghế cho suất chiếu này</h2>
          <p>
            Phòng chiếu hiện chưa có dữ liệu ghế mở bán. Vui lòng thử tải lại hoặc chọn
            một suất chiếu khác.
          </p>
          <div className="state-actions">
            <Button type="button" variant="outline" onClick={() => refetch()}>
              <RotateCcw size={16} aria-hidden="true" /> Tải lại sơ đồ
            </Button>
            <Button asChild>
              <Link to="/showtimes">Chọn suất chiếu khác</Link>
            </Button>
          </div>
        </section>
      </div>
    );
  }

  const updatedTimeText = formatTimeHoChiMinh(seatMap?.updatedAt);
  const allSeatsUnavailable =
    availabilityStats.available === 0 && !activeHoldForShowtime;

  return (
    <div className="container seat-booking-page">
      <SeatPageHeader showtimeId={normalizedShowtimeId} backTo={backTo} showtimeMeta={showtimeMeta} />

      <div className="seat-toolbar" aria-live="polite">
        <div className="seat-toolbar-stats">
          <span className="seat-availability-pill">
            Còn trống <strong>{availabilityStats.available}</strong> /{" "}
            <strong>{availabilityStats.total}</strong> ghế
          </span>
          {updatedTimeText && (
            <span className="seat-sync-time">Cập nhật lúc {updatedTimeText}</span>
          )}
        </div>

        <div className="seat-sync-status">
          {isError ? (
            <span className="seat-sync-pill is-warning">
              Gián đoạn đồng bộ nền ·{" "}
              <button
                type="button"
                className="seat-inline-retry"
                onClick={() => refetch()}
              >
                Thử lại
              </button>
            </span>
          ) : !isDocumentVisible ? (
            <span className="seat-sync-pill is-paused">Tạm dừng đồng bộ (tab ẩn)</span>
          ) : (
            <span className="seat-sync-pill">
              <RefreshCw
                size={13}
                className={isFetching ? "seat-spin" : ""}
                aria-hidden="true"
              />
              {isFetching ? "Đang đồng bộ…" : "Tự động đồng bộ mỗi 5 giây"}
            </span>
          )}
        </div>
      </div>

      {state.holdError && (
        <div
          ref={conflictAlertRef}
          tabIndex={-1}
          role="alert"
          className={`seat-alert ${state.holdError.isConflict ? "seat-alert-conflict" : "seat-alert-error"}`}
        >
          <AlertCircle size={20} aria-hidden="true" className="seat-alert-icon" />
          <div className="seat-alert-body">
            <h2>{state.holdError.title}</h2>
            <p>{state.holdError.message}</p>
            {state.holdError.removedSeatCodes?.length > 0 && (
              <p className="seat-alert-meta">
                Ghế không còn trống đã được gỡ khỏi lựa chọn:{" "}
                <strong>{state.holdError.removedSeatCodes.join(", ")}</strong>.
              </p>
            )}
            {state.holdError.detailsList?.length > 0 && (
              <ul className="seat-alert-details">
                {state.holdError.detailsList.map((detail, idx) => (
                  <li key={idx}>{detail}</li>
                ))}
              </ul>
            )}
            {state.holdError.requestId && (
              <p className="seat-alert-meta">
                Mã tra cứu lỗi: {state.holdError.requestId}
              </p>
            )}
          </div>
        </div>
      )}

      {visibleReleaseError && (
        <div role="alert" className="seat-alert seat-alert-error">
          <AlertCircle size={20} aria-hidden="true" className="seat-alert-icon" />
          <div className="seat-alert-body">
            <h2>
              {visibleReleaseError.confirmedBookingId
                ? "Đơn đã được thanh toán"
                : activeHoldForShowtime
                  ? "Chưa trả được ghế"
                  : "Đơn giữ ghế đã thay đổi"}
            </h2>
            <p>{visibleReleaseError.message}</p>
            {visibleReleaseError.confirmedBookingId && (
              <p>
                <Link
                  to={`/bookings/${encodeURIComponent(visibleReleaseError.confirmedBookingId)}/success`}
                  className="seat-inline-link"
                >
                  Xem vé của bạn
                </Link>
              </p>
            )}
          </div>
          <button
            type="button"
            className="seat-alert-close"
            aria-label="Đóng thông báo trả ghế"
            onClick={() => setReleaseError(null)}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      {state.holdExpiredNotice && (
        <div role="alert" className="seat-alert seat-alert-warning">
          <Clock size={20} aria-hidden="true" className="seat-alert-icon" />
          <div className="seat-alert-body">
            <h2>Thời gian giữ ghế đã hết hạn</h2>
            <p>
              Phiên giữ ghế tạm thời của bạn đã kết thúc và sơ đồ ghế vừa được cập nhật
              lại. Vui lòng chọn lại ghế để tiếp tục đặt vé.
            </p>
          </div>
          <button
            type="button"
            className="seat-alert-close"
            aria-label="Đóng thông báo hết hạn"
            onClick={() => dispatch({ type: BOOKING_ACTIONS.DISMISS_NOTICE })}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      {state.selectionNotice && (
        <div role="status" className="seat-alert seat-alert-warning">
          <Info size={18} aria-hidden="true" className="seat-alert-icon" />
          <div className="seat-alert-body">
            <p>{state.selectionNotice.text}</p>
          </div>
          <button
            type="button"
            className="seat-alert-close"
            aria-label="Đóng thông báo"
            onClick={() => dispatch({ type: BOOKING_ACTIONS.DISMISS_NOTICE })}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      {allSeatsUnavailable && (
        <div role="status" className="seat-alert seat-alert-neutral">
          <Armchair size={19} aria-hidden="true" className="seat-alert-icon" />
          <div className="seat-alert-body">
            <h2>Suất chiếu hiện đã hết ghế trống</h2>
            <p>
              Tất cả ghế đang được giữ hoặc đã đặt. Trang vẫn tự động cập nhật nếu có
              ghế giữ tạm hết hạn, hoặc bạn có thể{" "}
              <Link to="/showtimes" className="seat-inline-link">
                chọn suất chiếu khác
              </Link>
              .
            </p>
          </div>
        </div>
      )}

      <div className="seat-booking-layout">
        <div className="seat-booking-main">
          <SeatMap
            seats={seats}
            selectedSeatIds={state.selectedSeatIds}
            heldByMeSeatIds={heldByMeSeatIds}
            interactionLocked={
              isRecovering || state.isSubmittingHold || Boolean(activeHoldForShowtime)
            }
            onToggleSeat={(seatId) =>
              dispatch({
                type: BOOKING_ACTIONS.TOGGLE_SEAT,
                seats,
                seatId,
              })
            }
          />
        </div>

        <aside className="seat-booking-sidebar" aria-label="Tóm tắt lựa chọn và giữ ghế">
          {activeHoldForShowtime ? (
            <section
              className="seat-summary-card seat-hold-confirmed"
              role="status"
              aria-live="polite"
            >
              <div className="seat-hold-badge-row">
                <span className="seat-hold-success-pill">
                  <CheckCircle2 size={15} aria-hidden="true" /> Đã giữ chỗ tạm thời
                </span>
                {holdCountdown && !holdCountdown.expired && (
                  <span
                    className={`seat-countdown-pill${holdCountdown.remainingSeconds <= 60 ? " is-urgent" : ""}`}
                    aria-label={`Thời gian giữ ghế còn lại ${holdCountdown.formatted}`}
                  >
                    <Clock size={14} aria-hidden="true" />
                    {holdCountdown.formatted}
                  </span>
                )}
              </div>

              <h2>Giữ ghế thành công</h2>
              <p className="seat-summary-note">
                Ghế được giữ riêng cho bạn đến khi hết giờ bên dưới.
              </p>

              <dl className="seat-hold-facts">
                <div>
                  <dt>Mã đặt chỗ</dt>
                  <dd className="seat-booking-code">
                    {activeHoldForShowtime.booking.bookingCode}
                  </dd>
                </div>
                <div>
                  <dt>Ghế đang giữ ({heldSeatLabels.length})</dt>
                  <dd>{heldSeatLabels.join(", ") || "Đã ghi nhận"}</dd>
                </div>
                <div>
                  <dt>Tổng tiền ghế</dt>
                  <dd className="seat-total-price">
                    {formatCurrencyVnd(activeHoldForShowtime.booking.total)}
                  </dd>
                </div>
                {activeHoldForShowtime.booking.expiresAt && holdCountdown && (
                  <div>
                    <dt>Thời gian giữ còn lại</dt>
                    <dd>
                      <strong>{holdCountdown.formatted}</strong>{" "}
                      <span className="seat-expires-clock">
                        (đến {formatTimeHoChiMinh(activeHoldForShowtime.booking.expiresAt)})
                      </span>
                    </dd>
                  </div>
                )}
              </dl>

              {user ? (
                <p className="seat-security-note">
                  <ShieldCheck size={15} aria-hidden="true" />
                  Đang đặt vé với tài khoản <strong>{user.fullName}</strong>; đơn sẽ được lưu vào Lịch sử đặt vé.
                </p>
              ) : (
                activeHoldForShowtime.guestToken && (
                  <p className="seat-security-note">
                    <ShieldCheck size={15} aria-hidden="true" />
                    Vui lòng không tải lại trang: ghế đang giữ sẽ không khôi phục được khi bạn chưa đăng nhập.
                  </p>
                )
              )}

              <div className="seat-summary-actions">
                <Button asChild className="w-full">
                  <Link to={`/booking/${encodeURIComponent(normalizedShowtimeId)}/combos`}>
                    Tiếp tục chọn bắp nước <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                </Button>
                <Button
                  ref={releaseTriggerRef}
                  type="button"
                  variant="outline"
                  className="w-full"
                  disabled={isReleasing}
                  onClick={() => {
                    if (activeHoldForShowtime.booking.status === "pending_payment") {
                      setConfirmReleaseId(activeHoldForShowtime.booking.id);
                    } else {
                      handleReleaseHold();
                    }
                  }}
                >
                  {isReleasing ? "Đang trả ghế…" : "Chọn lại ghế khác"}
                </Button>
                {confirmRelease && (
                  <div
                    className="cancel-confirm-box"
                    role="alertdialog"
                    aria-label="Xác nhận trả ghế"
                    aria-describedby="release-confirm-text"
                    onKeyDown={(event) => {
                      if (event.key === "Escape" && !isReleasing) closeReleaseConfirm();
                    }}
                  >
                    <p id="release-confirm-text">
                      Đơn này đang chờ thanh toán. Nếu bạn đã trả tiền, hãy chờ xác nhận và đừng
                      trả ghế.
                    </p>
                    <div className="cancel-confirm-actions">
                      <Button
                        autoFocus
                        type="button"
                        variant="outline"
                        disabled={isReleasing}
                        onClick={closeReleaseConfirm}
                      >
                        Giữ lại ghế
                      </Button>
                      <Button
                        type="button"
                        variant="danger"
                        disabled={isReleasing}
                        onClick={handleReleaseHold}
                      >
                        Tôi chưa trả tiền, trả ghế
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </section>
          ) : (
            <section className="seat-summary-card">
              <div className="seat-summary-header">
                <h2>Ghế đang chọn</h2>
                <span className="seat-count-badge">
                  {selectedSeats.length} / {MAX_SELECTED_SEATS} ghế
                </span>
              </div>

              {selectedSeats.length === 0 ? (
                <p className="seat-empty-selection">
                  Chưa có ghế nào được chọn. Hãy chọn từ 1 đến {MAX_SELECTED_SEATS} ghế còn
                  trống trên sơ đồ để tiếp tục.
                </p>
              ) : (
                <ul className="selected-seat-list" aria-label="Danh sách ghế đang chọn">
                  {selectedSeats.map((seat) => {
                    const code = formatSeatCode(seat);
                    return (
                      <li key={seat.id} className="selected-seat-item">
                        <div className="selected-seat-info">
                          <strong>{code}</strong>
                          <span>{getSeatTypeLabel(seat.type)}</span>
                        </div>
                        <div className="selected-seat-price-wrap">
                          <span>{formatCurrencyVnd(seat.price)}</span>
                          <button
                            type="button"
                            className="selected-seat-remove"
                            aria-label={`Bỏ chọn ghế ${code}`}
                            disabled={state.isSubmittingHold}
                            onClick={() =>
                              dispatch({
                                type: BOOKING_ACTIONS.TOGGLE_SEAT,
                                seats,
                                seatId: seat.id,
                              })
                            }
                          >
                            <X size={14} aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

              {isolatedSeats.length > 0 && (
                <div className="seat-gap-hint" id="seat-gap-hint" role="status">
                  <Info size={15} aria-hidden="true" />
                  <span>
                    Lựa chọn này để trống 1 ghế lẻ (
                    <strong>{isolatedSeats.map(formatSeatCode).join(", ")}</strong>) nên chưa
                    giữ được. Hãy chọn thêm ghế đó hoặc đổi sang ghế khác.
                  </span>
                </div>
              )}

              <div className="seat-summary-total">
                <div>
                  <span>Tạm tính</span>
                  <strong>{formatCurrencyVnd(estimatedTotal)}</strong>
                </div>
                <p>Giá cuối cùng được chốt khi bạn giữ ghế.</p>
              </div>

              <div className="seat-summary-actions">
                <Button
                  type="button"
                  className="w-full"
                  disabled={
                    selectedSeats.length === 0 ||
                    isolatedSeats.length > 0 ||
                    state.isSubmittingHold ||
                    cooldownSeconds > 0
                  }
                  aria-describedby={isolatedSeats.length > 0 ? "seat-gap-hint" : undefined}
                  onClick={handleHoldSubmit}
                >
                  {state.isSubmittingHold
                    ? "Đang giữ ghế…"
                    : cooldownSeconds > 0
                      ? `Chờ ${cooldownSeconds}s để thử lại`
                      : `Giữ ghế (${selectedSeats.length})`}
                </Button>

                {selectedSeats.length > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full"
                    disabled={state.isSubmittingHold}
                    onClick={() => dispatch({ type: BOOKING_ACTIONS.CLEAR_SELECTION })}
                  >
                    Bỏ chọn tất cả
                  </Button>
                )}
              </div>
            </section>
          )}
        </aside>
      </div>

      {(activeHoldForShowtime || selectedSeats.length > 0) && (
        <div className="seat-mobile-bar" role="region" aria-label="Thao tác nhanh với ghế">
          <div className="seat-mobile-bar-info">
            <strong>
              {activeHoldForShowtime
                ? heldSeatLabels.join(", ") || "Đã giữ ghế"
                : selectedSeats.map(formatSeatCode).join(", ")}
            </strong>
            <span>
              {activeHoldForShowtime
                ? `${formatCurrencyVnd(activeHoldForShowtime.booking.total)}${holdCountdown ? ` · còn ${holdCountdown.formatted}` : ""}`
                : isolatedSeats.length > 0
                  ? `Đang để lẻ ghế ${isolatedSeats.map(formatSeatCode).join(", ")}`
                  : formatCurrencyVnd(estimatedTotal)}
            </span>
          </div>
          {isReleasing ? (
            <Button type="button" disabled>
              Đang trả ghế…
            </Button>
          ) : activeHoldForShowtime ? (
            <Button asChild>
              <Link to={`/booking/${encodeURIComponent(normalizedShowtimeId)}/combos`}>
                Tiếp tục
              </Link>
            </Button>
          ) : (
            <Button
              type="button"
              disabled={
                isolatedSeats.length > 0 || state.isSubmittingHold || cooldownSeconds > 0
              }
              onClick={handleHoldSubmit}
            >
              {state.isSubmittingHold ? "Đang giữ…" : "Giữ ghế"}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
