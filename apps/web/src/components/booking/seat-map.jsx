import { useEffect, useMemo, useRef, useState } from "react";
import { MoveHorizontal } from "lucide-react";
import {
  formatCurrencyVnd,
  formatSeatCode,
  getSeatStatusLabel,
  getSeatTypeLabel,
  getSeatTypeSummary,
  groupSeatsByRow,
} from "../../lib/seat-booking.js";

function formatTypePriceRange({ type, minPrice, maxPrice }) {
  const suffix = type === "couple" ? "/ghế" : "";
  if (minPrice === maxPrice) {
    return `${formatCurrencyVnd(minPrice)}${suffix}`;
  }
  return `${formatCurrencyVnd(minPrice)} – ${formatCurrencyVnd(maxPrice)}${suffix}`;
}

export function SeatMap({
  seats = [],
  selectedSeatIds = [],
  heldByMeSeatIds = [],
  interactionLocked = false,
  onToggleSeat,
}) {
  const buttonRefs = useRef(new Map());
  const viewportRef = useRef(null);
  const [overflows, setOverflows] = useState(false);

  // Trên điện thoại sơ đồ rộng hơn màn hình: canh vào giữa và báo khách có thể vuốt.
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || typeof ResizeObserver === "undefined") return undefined;
    let centered = false;
    const observer = new ResizeObserver(() => {
      const extra = viewport.scrollWidth - viewport.clientWidth;
      setOverflows(extra > 4);
      if (extra > 4 && !centered) {
        centered = true;
        viewport.scrollLeft = extra / 2;
      }
    });
    observer.observe(viewport);
    // Đổi sang phòng rộng hơn chỉ làm nội dung bên trong đổi cỡ.
    if (viewport.firstElementChild) observer.observe(viewport.firstElementChild);
    return () => observer.disconnect();
  }, []);

  const rows = useMemo(() => groupSeatsByRow(seats), [seats]);
  const typeSummary = useMemo(() => getSeatTypeSummary(seats), [seats]);
  const selectedSet = useMemo(() => new Set(selectedSeatIds), [selectedSeatIds]);
  const heldByMeSet = useMemo(() => new Set(heldByMeSeatIds), [heldByMeSeatIds]);

  const pairLookup = useMemo(() => {
    const map = new Map();
    for (const seat of seats) {
      if (!seat?.pairId) continue;
      if (!map.has(seat.pairId)) map.set(seat.pairId, []);
      map.get(seat.pairId).push(seat);
    }
    return map;
  }, [seats]);

  function isSeatSelectable(seat) {
    if (!seat || interactionLocked || seat.status !== "available") return false;
    if (!seat.pairId) return true;
    const pairSeats = pairLookup.get(seat.pairId) ?? [seat];
    return pairSeats.every((item) => item.status === "available");
  }

  function focusSeatById(seatId) {
    const node = buttonRefs.current.get(seatId);
    if (node && typeof node.focus === "function") {
      node.focus();
    }
  }

  function findHorizontalTarget(rowSeats, startIndex, step) {
    for (let idx = startIndex + step; idx >= 0 && idx < rowSeats.length; idx += step) {
      if (isSeatSelectable(rowSeats[idx])) {
        return rowSeats[idx];
      }
    }
    return null;
  }

  function findEdgeTarget(rowSeats, fromEnd = false) {
    const indices = fromEnd
      ? Array.from({ length: rowSeats.length }, (_, i) => rowSeats.length - 1 - i)
      : Array.from({ length: rowSeats.length }, (_, i) => i);
    for (const idx of indices) {
      if (isSeatSelectable(rowSeats[idx])) {
        return rowSeats[idx];
      }
    }
    return null;
  }

  function findVerticalTarget(startRowIndex, seatNumber, step) {
    for (
      let rIdx = startRowIndex + step;
      rIdx >= 0 && rIdx < rows.length;
      rIdx += step
    ) {
      const candidates = rows[rIdx].seats.filter(isSeatSelectable);
      if (candidates.length === 0) continue;
      let best = candidates[0];
      let bestDiff = Math.abs(best.number - seatNumber);
      for (let i = 1; i < candidates.length; i += 1) {
        const diff = Math.abs(candidates[i].number - seatNumber);
        if (diff < bestDiff) {
          best = candidates[i];
          bestDiff = diff;
        }
      }
      return best;
    }
    return null;
  }

  function handleSeatKeyDown(event, rowIndex, seatIndex, seat) {
    const rowSeats = rows[rowIndex]?.seats ?? [];
    let target = null;

    switch (event.key) {
      case "ArrowRight":
        target = findHorizontalTarget(rowSeats, seatIndex, 1);
        break;
      case "ArrowLeft":
        target = findHorizontalTarget(rowSeats, seatIndex, -1);
        break;
      case "ArrowDown":
        target = findVerticalTarget(rowIndex, seat.number, 1);
        break;
      case "ArrowUp":
        target = findVerticalTarget(rowIndex, seat.number, -1);
        break;
      case "Home":
        target = findEdgeTarget(rowSeats, false);
        break;
      case "End":
        target = findEdgeTarget(rowSeats, true);
        break;
      default:
        return;
    }

    if (target) {
      event.preventDefault();
      focusSeatById(target.id);
    }
  }

  function buildSeatAriaLabel(seat, isSelected, isHeldByMe, selectable) {
    const code = formatSeatCode(seat);
    const pairSeats = seat.pairId ? (pairLookup.get(seat.pairId) ?? []) : [];
    const partnerCodes = pairSeats
      .filter((item) => item.id !== seat.id)
      .map(formatSeatCode);
    const pairNote =
      partnerCodes.length > 0 ? ` (ghế đôi cùng ${partnerCodes.join(", ")})` : "";

    let stateText = getSeatStatusLabel(seat.status);
    if (isHeldByMe) {
      stateText = "Bạn đang giữ";
    } else if (isSelected) {
      stateText = "Đang chọn";
    } else if (seat.status === "available" && !selectable && !interactionLocked) {
      stateText = "Cặp ghế đôi không khả dụng";
    }

    return `Ghế ${code}${pairNote}, ${getSeatTypeLabel(seat.type)}, ${formatCurrencyVnd(seat.price)}, ${stateText}`;
  }

  return (
    <div className="seat-map-card">
      <div className="seat-screen-header">
        <div className="seat-screen-arc" aria-hidden="true" />
        <p className="seat-screen-title">MÀN HÌNH CHIẾU</p>
        <p className="seat-screen-subtitle">Hướng nhìn từ khán phòng lên màn hình</p>
      </div>

      <div className="seat-legend" aria-label="Chú thích sơ đồ ghế">
        <div className="seat-legend-group">
          <span className="seat-legend-item">
            <span className="seat-swatch swatch-available" aria-hidden="true" />
            Còn trống
          </span>
          <span className="seat-legend-item">
            <span className="seat-swatch swatch-selected" aria-hidden="true" />
            Đang chọn
          </span>
          {heldByMeSet.size > 0 && (
            <span className="seat-legend-item">
              <span className="seat-swatch swatch-held-by-me" aria-hidden="true" />
              Bạn đang giữ
            </span>
          )}
          <span className="seat-legend-item">
            <span className="seat-swatch swatch-held" aria-hidden="true" />
            Đang được giữ
          </span>
          <span className="seat-legend-item">
            <span className="seat-swatch swatch-booked" aria-hidden="true" />
            Đã đặt
          </span>
          <span className="seat-legend-item">
            <span className="seat-swatch swatch-unavailable" aria-hidden="true" />
            Không khả dụng
          </span>
        </div>

        {typeSummary.length > 0 && (
          <div className="seat-legend-group seat-legend-types">
            {typeSummary.map((item) => (
              <span key={item.type} className="seat-type-chip" data-type={item.type}>
                <span
                  className={`seat-type-indicator indicator-${item.type}`}
                  aria-hidden="true"
                />
                <span>{item.label}</span>
                <strong>{formatTypePriceRange(item)}</strong>
              </span>
            ))}
          </div>
        )}
      </div>

      {overflows && (
        <p className="seat-swipe-hint">
          <MoveHorizontal size={15} aria-hidden="true" /> Vuốt ngang để xem hết các ghế
        </p>
      )}

      <div
        ref={viewportRef}
        className={`seat-map-viewport${overflows ? " is-scrollable" : ""}`}
        role="region"
        aria-label="Sơ đồ ghế phòng chiếu"
        tabIndex={overflows ? 0 : undefined}
      >
        <div className="seat-map-rows">
          {rows.map(({ row, items }, rowIndex) => (
            <div key={row} className="seat-row">
              <span className="seat-row-badge" aria-hidden="true">
                {row}
              </span>
              <div
                className="seat-row-track"
                role="group"
                aria-label={`Hàng ghế ${row}`}
              >
                {items.map(({ seat, aisleBefore, pairPosition }, seatIndex) => {
                  const code = formatSeatCode(seat);
                  const isHeldByMe = heldByMeSet.has(seat.id);
                  const isSelected = !isHeldByMe && selectedSet.has(seat.id);
                  const selectable = isSeatSelectable(seat);
                  const visualStatus = isHeldByMe
                    ? "held-by-me"
                    : isSelected
                      ? "selected"
                      : seat.status === "available" && !selectable && !interactionLocked
                        ? "unavailable"
                        : seat.status;

                  return (
                    <span
                      key={seat.id}
                      className={`seat-cell-wrap${aisleBefore ? " has-aisle-before" : ""}`}
                      data-pair-position={pairPosition}
                    >
                      <button
                        ref={(node) => {
                          if (node) {
                            buttonRefs.current.set(seat.id, node);
                          } else {
                            buttonRefs.current.delete(seat.id);
                          }
                        }}
                        type="button"
                        className={`seat-btn seat-type-${seat.type} seat-state-${visualStatus}`}
                        data-seat-id={seat.id}
                        data-seat-code={code}
                        data-seat-type={seat.type}
                        data-seat-status={visualStatus}
                        data-pair-position={pairPosition}
                        disabled={!selectable}
                        aria-pressed={selectable ? isSelected : undefined}
                        aria-label={buildSeatAriaLabel(
                          seat,
                          isSelected,
                          isHeldByMe,
                          selectable,
                        )}
                        onClick={() => {
                          if (selectable && onToggleSeat) {
                            onToggleSeat(seat.id);
                          }
                        }}
                        onKeyDown={(e) => handleSeatKeyDown(e, rowIndex, seatIndex, seat)}
                      >
                        <span className="seat-btn-code">{code}</span>
                      </button>
                    </span>
                  );
                })}
              </div>
              <span className="seat-row-badge seat-row-badge-end" aria-hidden="true">
                {row}
              </span>
            </div>
          ))}
        </div>
      </div>

      <p className="seat-keyboard-hint">
        Mẹo bàn phím: dùng <kbd>Tab</kbd> hoặc các phím mũi tên để di chuyển giữa các ghế
        còn trống, nhấn <kbd>Enter</kbd> hoặc <kbd>Space</kbd> để chọn và bỏ chọn.
      </p>
    </div>
  );
}
