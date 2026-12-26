import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CupSoda,
  Minus,
  Plus,
  RotateCcw,
} from "lucide-react";
import { Button } from "../components/ui/button";
import {
  BookingStepHeader,
  HoldRecoveryPanel,
  MissingHoldPanel,
} from "../components/booking/booking-header";
import { useHoldCountdown } from "../lib/booking-hooks";
import { BookingSummarySidebar } from "../components/booking/booking-summary-sidebar";
import { fetchCombos, fetchSeatMap } from "../lib/api";
import {
  MAX_COMBO_ITEMS,
  MAX_COMBO_QUANTITY,
  countSelectedComboUnits,
  describeFlowApiError,
} from "../lib/booking-flow";
import { formatCurrencyVnd } from "../lib/seat-booking";
import { useHoldRecovery } from "../lib/use-hold-recovery";
import { isUuid } from "../lib/validation";
import { BOOKING_ACTIONS, useBooking } from "../state/booking-store";

function ComboImage({ src, name }) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div className="combo-img-fallback" role="img" aria-label={`Ảnh minh họa ${name}`}>
        <CupSoda size={28} aria-hidden="true" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={`Combo ${name}`}
      width={160}
      height={160}
      className="combo-card-img"
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}

export function Component() {
  const { showtimeId = "" } = useParams();
  const navigate = useNavigate();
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

  const handleHoldExpired = useCallback(() => {
    dispatch({ type: BOOKING_ACTIONS.EXPIRE_ACTIVE_HOLD });
  }, [dispatch]);

  const countdown = useHoldCountdown(
    activeHold?.booking?.status === "held" || activeHold?.booking?.status === "pending_payment"
      ? activeHold?.booking?.expiresAt
      : null,
    handleHoldExpired,
  );

  // Nếu chưa có cinemaId trong metadata (vào thẳng link chọn ghế), đọc từ seat-map (API v0.2 trả cinemaId).
  const seatMapQuery = useQuery({
    queryKey: ["seat-map", normalizedShowtimeId],
    queryFn: ({ signal }) => fetchSeatMap(normalizedShowtimeId, { signal }),
    enabled: Boolean(activeHold && !showtimeMeta?.cinemaId),
    staleTime: 60_000,
  });

  const resolvedCinemaId =
    showtimeMeta?.cinemaId || seatMapQuery.data?.cinemaId || undefined;

  useEffect(() => {
    if (seatMapQuery.data?.cinemaId && !showtimeMeta?.cinemaId) {
      dispatch({
        type: BOOKING_ACTIONS.SET_SHOWTIME_META,
        meta: {
          id: normalizedShowtimeId,
          cinemaId: seatMapQuery.data.cinemaId,
        },
      });
    }
  }, [dispatch, normalizedShowtimeId, seatMapQuery.data?.cinemaId, showtimeMeta?.cinemaId]);

  const readyToLoadCombos =
    Boolean(activeHold && resolvedCinemaId);

  const combosQuery = useQuery({
    queryKey: ["combos", resolvedCinemaId],
    // Keep the public cinema catalog request shared through React StrictMode's development remount.
    queryFn: () => fetchCombos({ cinemaId: resolvedCinemaId, page: 1, pageSize: 50 }),
    enabled: readyToLoadCombos,
    staleTime: 2 * 60_000,
  });

  const combos = useMemo(() => combosQuery.data?.data ?? [], [combosQuery.data]);

  useEffect(() => {
    if (combos.length > 0) {
      dispatch({ type: BOOKING_ACTIONS.CACHE_COMBO_CATALOG, combos });
    }
  }, [combos, dispatch]);

  const isBookingLocked =
    activeHold &&
    activeHold.booking.status !== "held";

  const selectedUnitsCount = countSelectedComboUnits(state.selectedCombos);
  const distinctSelectedCount = Object.keys(state.selectedCombos).length;

  function handleStepCombo(comboId, delta) {
    const current = state.selectedCombos[comboId] ?? 0;
    const next = Math.max(0, Math.min(MAX_COMBO_QUANTITY, current + delta));
    dispatch({
      type: BOOKING_ACTIONS.SET_COMBO_QUANTITY,
      comboId,
      quantity: next,
      maxItems: MAX_COMBO_ITEMS,
      maxQuantity: MAX_COMBO_QUANTITY,
    });
  }

  return (
    <div className="container seat-booking-page">
      <BookingStepHeader
        showtimeId={normalizedShowtimeId || showtimeId}
        activeStep="combos"
        title="Chọn bắp nước"
        description="Bước 2 / 4 · Thêm combo bắp nước cho buổi chiếu của bạn (không bắt buộc)."
        backTo={`/booking/${encodeURIComponent(normalizedShowtimeId || showtimeId)}/seats`}
        backLabel="Quay lại chọn ghế"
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
        <>
          {isBookingLocked && (
            <div className="seat-alert seat-alert-warning" role="status">
              <AlertCircle size={20} aria-hidden="true" className="seat-alert-icon" />
              <div className="seat-alert-body">
                <h2>Đơn đặt vé đã chuyển sang bước thanh toán</h2>
                <p>
                  Danh sách combo không thể chỉnh sửa sau khi đã tạo phiên thanh toán hoặc xác
                  nhận. Bạn có thể chuyển thẳng sang bước thanh toán để theo dõi trạng thái.
                </p>
              </div>
            </div>
          )}

          <div className="seat-booking-layout">
            <section className="booking-flow-main" aria-label="Danh sách combo bắp nước">
              {!resolvedCinemaId && seatMapQuery.isPending ? (
                <div className="combo-grid" role="status" aria-label="Đang xác định cụm rạp">
                  <p className="sr-only">Đang xác định cụm rạp…</p>
                </div>
              ) : !resolvedCinemaId ? (
                <section className="state-panel" role="alert">
                  <span className="empty-icon">
                    <AlertCircle size={28} aria-hidden="true" />
                  </span>
                  <h2>Không xác định được cụm rạp</h2>
                  <p>Chưa biết suất chiếu này thuộc rạp nào nên chưa hiện được bắp nước. Vui lòng thử lại.</p>
                  <Button type="button" onClick={() => seatMapQuery.refetch()}>
                    <RotateCcw size={16} aria-hidden="true" /> Thử lại
                  </Button>
                </section>
              ) : combosQuery.isPending ? (
                <div
                  className="combo-grid"
                  role="status"
                  aria-label="Đang tải danh sách combo bắp nước"
                >
                  <p className="sr-only">Đang tải danh sách combo...</p>
                  {Array.from({ length: 4 }).map((_, idx) => (
                    <div key={idx} className="combo-card combo-card-skeleton" aria-hidden="true">
                      <div className="combo-skeleton-thumb" />
                      <div className="combo-skeleton-copy">
                        <div className="skeleton-line short" />
                        <div className="skeleton-line title" />
                        <div className="skeleton-line" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : combosQuery.isError ? (
                <section className="state-panel" role="alert">
                  <span className="empty-icon">
                    <AlertCircle size={28} aria-hidden="true" />
                  </span>
                  <h2>Không thể tải danh sách combo</h2>
                  <p>{describeFlowApiError(combosQuery.error).message}</p>
                  {combosQuery.error?.requestId && (
                    <p className="muted">Mã tra cứu lỗi: {combosQuery.error.requestId}</p>
                  )}
                  <div className="state-actions">
                    <Button type="button" onClick={() => combosQuery.refetch()}>
                      <RotateCcw size={16} aria-hidden="true" /> Thử lại
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() =>
                        navigate(`/booking/${encodeURIComponent(normalizedShowtimeId)}/checkout`)
                      }
                    >
                      Bỏ qua combo và tiếp tục
                    </Button>
                  </div>
                </section>
              ) : combos.length === 0 ? (
                <section className="state-panel" role="status">
                  <span className="empty-icon">
                    <CupSoda size={28} aria-hidden="true" />
                  </span>
                  <h2>Chưa có combo bắp nước cho rạp này</h2>
                  <p>
                    Bạn có thể tiếp tục sang bước nhập thông tin đặt vé ngay mà không cần chọn
                    combo.
                  </p>
                  <div className="state-actions">
                    <Button
                      type="button"
                      onClick={() =>
                        navigate(`/booking/${encodeURIComponent(normalizedShowtimeId)}/checkout`)
                      }
                    >
                      Tiếp tục nhập thông tin <ArrowRight size={16} aria-hidden="true" />
                    </Button>
                  </div>
                </section>
              ) : (
                <>
                  <div className="booking-section-toolbar">
                    <span>
                      Có <strong>{combos.length}</strong> combo khả dụng · Đã chọn{" "}
                      <strong>{selectedUnitsCount}</strong> phần
                    </span>
                    {selectedUnitsCount > 0 && !isBookingLocked && (
                      <button
                        type="button"
                        className="seat-inline-retry"
                        onClick={() => dispatch({ type: BOOKING_ACTIONS.CLEAR_COMBOS })}
                      >
                        Xóa combo đã chọn
                      </button>
                    )}
                  </div>

                  <div className="combo-grid">
                    {combos.map((combo) => {
                      const quantity = state.selectedCombos[combo.id] ?? 0;
                      const reachedMaxItems =
                        quantity === 0 && distinctSelectedCount >= MAX_COMBO_ITEMS;

                      return (
                        <article
                          key={combo.id}
                          className={`combo-card${quantity > 0 ? " is-selected" : ""}`}
                        >
                          <div className="combo-thumb">
                            <ComboImage src={combo.imageUrl} name={combo.name} />
                          </div>

                          <div className="combo-body">
                            <h2>{combo.name}</h2>
                            <p className="combo-desc">
                              {combo.description || "Combo bắp nước phục vụ tại quầy rạp."}
                            </p>

                            <div className="combo-footer">
                              <strong className="combo-price">
                                {formatCurrencyVnd(combo.price)}
                              </strong>

                              <div
                                className="combo-stepper"
                                role="group"
                                aria-label={`Số lượng ${combo.name}`}
                              >
                                <button
                                  type="button"
                                  className="combo-step-btn"
                                  aria-label={`Giảm số lượng ${combo.name}`}
                                  disabled={isBookingLocked || quantity <= 0}
                                  onClick={() => handleStepCombo(combo.id, -1)}
                                >
                                  <Minus size={14} aria-hidden="true" />
                                </button>
                                <output
                                  className="combo-qty-value"
                                  aria-live="polite"
                                  aria-label={`Đang chọn ${quantity} ${combo.name}`}
                                >
                                  {quantity}
                                </output>
                                <button
                                  type="button"
                                  className="combo-step-btn"
                                  aria-label={`Tăng số lượng ${combo.name}`}
                                  disabled={
                                    isBookingLocked ||
                                    quantity >= MAX_COMBO_QUANTITY ||
                                    reachedMaxItems
                                  }
                                  onClick={() => handleStepCombo(combo.id, 1)}
                                >
                                  <Plus size={14} aria-hidden="true" />
                                </button>
                              </div>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </>
              )}
            </section>

            <BookingSummarySidebar
              booking={activeHold.booking}
              seatLabels={activeHold.seatLabels}
              selectedCombos={state.selectedCombos}
              comboCatalog={state.comboCatalog}
              showEstimatedComboDelta={!isBookingLocked}
              countdown={countdown}
              hasGuestToken={Boolean(activeHold.guestToken)}
            >
              {isBookingLocked ? (
                <Button asChild className="w-full">
                  <Link to={`/booking/${encodeURIComponent(normalizedShowtimeId)}/payment`}>
                    Đến bước thanh toán <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                </Button>
              ) : (
                <Button
                  type="button"
                  className="w-full"
                  disabled={countdown?.expired}
                  onClick={() =>
                    navigate(`/booking/${encodeURIComponent(normalizedShowtimeId)}/checkout`)
                  }
                >
                  {selectedUnitsCount > 0
                    ? `Tiếp tục (${selectedUnitsCount} combo)`
                    : "Bỏ qua & nhập thông tin"}{" "}
                  <ArrowRight size={16} aria-hidden="true" />
                </Button>
              )}

              <Button asChild variant="outline" className="w-full">
                <Link to={`/booking/${encodeURIComponent(normalizedShowtimeId)}/seats`}>
                  <ArrowLeft size={16} aria-hidden="true" /> Quay lại chọn ghế
                </Link>
              </Button>
            </BookingSummarySidebar>
          </div>
        </>
      )}
    </div>
  );
}
