import { useMemo, useState } from "react";
import { Check, CheckCircle2, Copy, QrCode, Ticket } from "lucide-react";
import { StatusBadge } from "../ui/status-badge";
import { formatDateTimeHoChiMinh } from "../../lib/booking-flow";
import { ShowtimeSummary } from "./showtime-summary";
import { buildQrSvgModel } from "../../lib/qr-code";

function TicketQrGraphic({ payload, seatLabel }) {
  const qrModel = useMemo(() => {
    if (!payload) return null;
    try {
      return buildQrSvgModel(payload);
    } catch {
      return null;
    }
  }, [payload]);

  if (!qrModel) {
    return (
      <div
        className="ticket-qr-box"
        role="img"
        aria-label={`Không thể tạo mã QR cho ghế ${seatLabel}`}
      >
        <QrCode size={48} aria-hidden="true" />
      </div>
    );
  }

  return (
    <div
      className="ticket-qr-box"
      role="img"
      aria-label={`Mã QR vé điện tử cho ghế ${seatLabel}`}
      data-qr-version={qrModel.version}
      data-qr-modules={qrModel.moduleCount}
    >
      <svg
        viewBox={`0 0 ${qrModel.viewBoxSize} ${qrModel.viewBoxSize}`}
        width={132}
        height={132}
        className="ticket-qr-svg"
        shapeRendering="crispEdges"
        aria-hidden="true"
      >
        <rect
          width={qrModel.viewBoxSize}
          height={qrModel.viewBoxSize}
          fill="#ffffff"
        />
        <path d={qrModel.pathData} fill="#111816" />
      </svg>
    </div>
  );
}

export function TicketList({ tickets = [], seatLabelById = {}, bookingCode, showtime }) {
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
        <p>
          Hệ thống đang phát hành vé điện tử cho đơn đặt vé này. Vui lòng thử làm mới sau vài giây.
        </p>
      </div>
    );
  }

  return (
    <ul className="ticket-grid" aria-label="Danh sách vé điện tử">
      {tickets.map((ticket, index) => {
        const seatLabel =
          ticket.seat || seatLabelById[ticket.seatId] || `Ghế #${index + 1}`;
        const isCheckedIn = Boolean(ticket.checkedInAt);
        const isCopied = copiedTicketId === ticket.id;

        return (
          <li key={ticket.id} className="ticket-card">
            <div className="ticket-card-body">
              <div className="ticket-card-top">
                <span className="ticket-seat-badge">
                  <Ticket size={14} aria-hidden="true" /> Ghế {seatLabel}
                </span>
                <StatusBadge tone={isCheckedIn ? "muted" : "success"}>
                  {isCheckedIn ? (
                    <>
                      <CheckCircle2 size={13} aria-hidden="true" /> Đã soát vé
                    </>
                  ) : (
                    "Sẵn sàng check-in"
                  )}
                </StatusBadge>
              </div>

              <ShowtimeSummary showtime={showtime} />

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

              <details className="ticket-payload-row">
                <summary className="ticket-payload-label">Không quét được mã QR?</summary>
                <p className="ticket-meta-line">Đưa mã dạng chữ này cho nhân viên soát vé:</p>
                <code className="ticket-payload-code">{ticket.qrPayload}</code>
              </details>

              <button
                type="button"
                className={`ticket-copy-btn${isCopied ? " is-copied" : ""}`}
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
