import { useState } from "react";
import { Check, CheckCircle2, Copy, QrCode, Ticket } from "lucide-react";
import { formatDateTimeHoChiMinh } from "../../lib/booking-flow";

/**
 * Tạo ma trận 11x11 mang tính nhận diện trực quan từ chuỗi qrPayload (opaque, không chứa PII).
 * Dùng cho trình bày vé điện tử trong demo cùng chuỗi mã ký đầy đủ.
 */
function buildVisualQrCells(payload) {
  const size = 11;
  const text = String(payload || "CINEMA-TICKET");
  let seed = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    seed ^= text.charCodeAt(i);
    seed = Math.imul(seed, 16777619);
  }

  const cells = [];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const inTopLeft = x < 3 && y < 3;
      const inTopRight = x >= size - 3 && y < 3;
      const inBottomLeft = x < 3 && y >= size - 3;

      let filled = false;
      if (inTopLeft || inTopRight || inBottomLeft) {
        const lx = inTopRight ? x - (size - 3) : x;
        const ly = inBottomLeft ? y - (size - 3) : y;
        filled = lx === 0 || lx === 2 || ly === 0 || ly === 2 || (lx === 1 && ly === 1);
      } else {
        seed = Math.imul(seed ^ (x * 31 + y * 17 + 7), 1664525) + 1013904223;
        filled = ((seed >>> 28) & 1) === 1;
      }

      if (filled) {
        cells.push({ x, y });
      }
    }
  }
  return { size, cells };
}

function TicketQrGraphic({ payload, seatLabel }) {
  const { size, cells } = buildVisualQrCells(payload);
  return (
    <div
      className="ticket-qr-box"
      role="img"
      aria-label={`Mã QR vé điện tử cho ghế ${seatLabel}`}
    >
      <svg
        viewBox={`0 0 ${size} ${size}`}
        width={96}
        height={96}
        className="ticket-qr-svg"
        aria-hidden="true"
      >
        <rect width={size} height={size} fill="#ffffff" />
        {cells.map((cell) => (
          <rect
            key={`${cell.x}-${cell.y}`}
            x={cell.x}
            y={cell.y}
            width={1}
            height={1}
            fill="#183e39"
          />
        ))}
      </svg>
    </div>
  );
}

export function TicketList({ tickets = [], seatLabelById = {}, bookingCode }) {
  const [copiedTicketId, setCopiedTicketId] = useState(null);

  async function handleCopyQr(ticket) {
    if (!ticket?.qrPayload || typeof navigator === "undefined" || !navigator.clipboard) {
      return;
    }
    try {
      await navigator.clipboard.writeText(ticket.qrPayload);
      setCopiedTicketId(ticket.id);
      setTimeout(() => {
        setCopiedTicketId((current) => (current === ticket.id ? null : current));
      }, 2_000);
    } catch {
      // Không chặn UI nếu trình duyệt từ chối quyền clipboard.
    }
  }

  if (!Array.isArray(tickets) || tickets.length === 0) {
    return (
      <div className="empty-inline-box" role="status">
        <Ticket size={20} aria-hidden="true" />
        <p>Hệ thống đang phát hành vé điện tử cho đơn đặt vé này. Vui lòng thử làm mới sau vài giây.</p>
      </div>
    );
  }

  return (
    <ul className="ticket-grid" aria-label="Danh sách vé điện tử">
      {tickets.map((ticket, index) => {
        const seatLabel =
          ticket.seat ||
          seatLabelById[ticket.seatId] ||
          `Ghế #${index + 1}`;
        const isCheckedIn = Boolean(ticket.checkedInAt);
        const isCopied = copiedTicketId === ticket.id;

        return (
          <li key={ticket.id} className="ticket-card">
            <div className="ticket-card-body">
              <div className="ticket-card-top">
                <span className="ticket-seat-badge">
                  <Ticket size={14} aria-hidden="true" /> Ghế {seatLabel}
                </span>
                <span
                  className={`booking-status-pill ${isCheckedIn ? "tone-muted" : "tone-success"}`}
                >
                  {isCheckedIn ? (
                    <>
                      <CheckCircle2 size={13} aria-hidden="true" /> Đã soát vé
                    </>
                  ) : (
                    "Sẵn sàng check-in"
                  )}
                </span>
              </div>

              {bookingCode && (
                <p className="ticket-meta-line">
                  Mã đặt chỗ: <strong>{bookingCode}</strong>
                </p>
              )}

              {isCheckedIn && (
                <p className="ticket-meta-line">
                  Thời điểm check-in: {formatDateTimeHoChiMinh(ticket.checkedInAt)}
                </p>
              )}

              <div className="ticket-payload-row">
                <span className="ticket-payload-label">
                  <QrCode size={13} aria-hidden="true" /> Mã QR ký số:
                </span>
                <code className="ticket-payload-code">{ticket.qrPayload}</code>
              </div>

              <button
                type="button"
                className="ticket-copy-btn"
                onClick={() => handleCopyQr(ticket)}
                aria-label={`Sao chép mã QR vé ghế ${seatLabel}`}
              >
                {isCopied ? (
                  <>
                    <Check size={13} aria-hidden="true" /> Đã sao chép
                  </>
                ) : (
                  <>
                    <Copy size={13} aria-hidden="true" /> Sao chép mã QR
                  </>
                )}
              </button>
            </div>

            <TicketQrGraphic payload={ticket.qrPayload} seatLabel={seatLabel} />
          </li>
        );
      })}
    </ul>
  );
}
