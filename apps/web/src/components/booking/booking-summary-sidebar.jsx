import { Clock } from "lucide-react";
import { StatusBadge } from "../ui/status-badge";
import { formatCurrencyVnd, formatTimeHoChiMinh } from "../../lib/seat-booking";
import {
  buildComboPatchItems,
  estimateCombosTotal,
  getBookingStatusMeta,
} from "../../lib/booking-flow";
import { GuestTokenMemoryNote } from "./booking-header";

export function BookingSummarySidebar({
  booking,
  seatLabels = [],
  selectedCombos = {},
  comboCatalog = {},
  showEstimatedComboDelta = false,
  countdown = null,
  hasGuestToken = false,
  children,
}) {
  const statusMeta = getBookingStatusMeta(booking?.status);
  const catalogList = Object.values(comboCatalog);

  const serverCombos = Array.isArray(booking?.combos) ? booking.combos : [];
  const draftComboItems = buildComboPatchItems(selectedCombos);

  const displayCombos = showEstimatedComboDelta
    ? draftComboItems.map((item) => {
        const meta = comboCatalog[item.comboId];
        return {
          comboId: item.comboId,
          name: meta?.name ?? `Combo #${item.comboId.slice(-6)}`,
          quantity: item.quantity,
          unitPrice: meta?.price ?? null,
        };
      })
    : serverCombos.map((item) => {
        const meta = comboCatalog[item.comboId];
        return {
          comboId: item.comboId,
          name: item.name ?? meta?.name ?? `Combo #${item.comboId.slice(-6)}`,
          quantity: item.quantity,
          unitPrice: item.unitPrice ?? meta?.price ?? null,
        };
      });

  // Nếu bước combo/checkout có thay đổi chưa PATCH lên server, tách rõ phần tạm tính so với tổng server đã xác nhận.
  const serverConfirmedTotal = Number.isFinite(booking?.total) ? booking.total : 0;
  const serverComboSubtotal = serverCombos.reduce((sum, item) => {
    const unit = item.unitPrice ?? comboCatalog[item.comboId]?.price ?? 0;
    return sum + unit * item.quantity;
  }, 0);
  const baseSeatTotal = Math.max(0, serverConfirmedTotal - serverComboSubtotal);
  const estimatedComboSubtotal = showEstimatedComboDelta
    ? estimateCombosTotal(catalogList, selectedCombos)
    : serverComboSubtotal;
  const estimatedGrandTotal = showEstimatedComboDelta
    ? baseSeatTotal + estimatedComboSubtotal
    : serverConfirmedTotal;

  return (
    <aside className="seat-booking-sidebar" aria-label="Tóm tắt đơn đặt vé">
      <section className="seat-summary-card">
        <div className="seat-summary-header">
          <h2>Tóm tắt đơn hàng</h2>
          <StatusBadge tone={statusMeta.tone}>{statusMeta.label}</StatusBadge>
        </div>

        <dl className="seat-hold-facts">
          <div>
            <dt>Mã đặt chỗ</dt>
            <dd className="seat-booking-code">{booking?.bookingCode || "—"}</dd>
          </div>

          <div>
            <dt>Ghế ({booking?.seatIds?.length ?? seatLabels.length})</dt>
            <dd>
              {seatLabels.length > 0
                ? seatLabels.join(", ")
                : `${booking?.seatIds?.length ?? 0} ghế đã giữ`}
            </dd>
          </div>

          {booking?.expiresAt &&
            countdown &&
            !countdown.expired &&
            booking.status !== "confirmed" &&
            booking.status !== "cancelled" && (
              <div>
                <dt>Giữ ghế còn lại</dt>
                <dd className="booking-inline-countdown">
                  <Clock size={14} aria-hidden="true" />
                  <strong>{countdown.formatted}</strong>
                  <span className="seat-expires-clock">
                    (đến {formatTimeHoChiMinh(booking.expiresAt)})
                  </span>
                </dd>
              </div>
            )}
        </dl>

        <div className="booking-summary-combos">
          <h3>Bắp nước &amp; Combo</h3>
          {displayCombos.length === 0 ? (
            <p className="muted-sm">Chưa chọn combo nào.</p>
          ) : (
            <ul className="booking-combo-summary-list">
              {displayCombos.map((item) => (
                <li key={item.comboId}>
                  <span>
                    {item.name} × {item.quantity}
                  </span>
                  <strong>
                    {Number.isFinite(item.unitPrice)
                      ? formatCurrencyVnd(item.unitPrice * item.quantity)
                      : "Theo giá rạp"}
                  </strong>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="seat-summary-total">
          <div>
            <span>
              {showEstimatedComboDelta ? "Tổng tạm tính" : "Tổng thanh toán (máy chủ)"}
            </span>
            <strong>{formatCurrencyVnd(estimatedGrandTotal)}</strong>
          </div>
          <p>
            {showEstimatedComboDelta
              ? "Tổng tiền chính thức sẽ do máy chủ tính lại và xác nhận khi bạn lưu thông tin đặt vé."
              : "Tổng tiền đã được Core API tính toán và xác nhận."}
          </p>
        </div>

        <GuestTokenMemoryNote visible={hasGuestToken} />

        {children && <div className="seat-summary-actions">{children}</div>}
      </section>
    </aside>
  );
}
