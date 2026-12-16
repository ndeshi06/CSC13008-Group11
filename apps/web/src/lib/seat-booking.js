export const MAX_SELECTED_SEATS = 8;
export const SEAT_POLL_INTERVAL_MS = 5_000;

export const SEAT_TYPE_ORDER = ["standard", "vip", "couple"];

export const SEAT_TYPE_LABELS = {
  standard: "Ghế thường",
  vip: "Ghế VIP",
  couple: "Ghế đôi",
};

export const SEAT_STATUS_LABELS = {
  available: "Còn trống",
  held: "Đang được giữ",
  booked: "Đã đặt",
  unavailable: "Không khả dụng",
};

const vndFormatter = new Intl.NumberFormat("vi-VN", {
  style: "currency",
  currency: "VND",
  maximumFractionDigits: 0,
});

const timeFormatter = new Intl.DateTimeFormat("vi-VN", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
  timeZone: "Asia/Ho_Chi_Minh",
});

export function formatCurrencyVnd(amount) {
  if (!Number.isFinite(amount)) return "0 ₫";
  return vndFormatter.format(amount);
}

export function formatTimeHoChiMinh(isoString) {
  if (!isoString) return "";
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "";
  return timeFormatter.format(date);
}

export function formatSeatCode(seat) {
  if (!seat) return "";
  return `${seat.row}${seat.number}`;
}

export function getSeatTypeLabel(type) {
  return SEAT_TYPE_LABELS[type] ?? type;
}

export function getSeatStatusLabel(status) {
  return SEAT_STATUS_LABELS[status] ?? status;
}

export function compareSeats(a, b) {
  const rowCmp = String(a.row).localeCompare(String(b.row), "vi", {
    numeric: true,
    sensitivity: "base",
  });
  if (rowCmp !== 0) return rowCmp;
  if (a.number !== b.number) return a.number - b.number;
  return String(a.id).localeCompare(String(b.id));
}

export function groupSeatsByRow(seats = []) {
  if (!Array.isArray(seats) || seats.length === 0) return [];

  const rowMap = new Map();
  for (const seat of seats) {
    if (!seat || typeof seat.row !== "string") continue;
    if (!rowMap.has(seat.row)) {
      rowMap.set(seat.row, []);
    }
    rowMap.get(seat.row).push(seat);
  }

  const sortedRowKeys = [...rowMap.keys()].sort((a, b) =>
    a.localeCompare(b, "vi", { numeric: true, sensitivity: "base" }),
  );

  return sortedRowKeys.map((row) => {
    const rowSeats = [...rowMap.get(row)].sort(compareSeats);
    const items = rowSeats.map((seat, index) => {
      const prev = index > 0 ? rowSeats[index - 1] : null;
      const next = index < rowSeats.length - 1 ? rowSeats[index + 1] : null;
      const gapBefore = prev ? Math.max(0, seat.number - prev.number - 1) : 0;
      const pairedWithPrev = Boolean(
        seat.pairId && prev?.pairId === seat.pairId && gapBefore === 0,
      );
      const pairedWithNext = Boolean(
        seat.pairId &&
          next?.pairId === seat.pairId &&
          next.number - seat.number === 1,
      );

      let pairPosition = "none";
      if (pairedWithPrev && !pairedWithNext) {
        pairPosition = "end";
      } else if (pairedWithNext && !pairedWithPrev) {
        pairPosition = "start";
      } else if (seat.pairId) {
        pairPosition = "isolated";
      }

      return {
        seat,
        aisleBefore: gapBefore > 0,
        pairPosition,
      };
    });

    return { row, seats: rowSeats, items };
  });
}

export function getSeatTypeSummary(seats = []) {
  const byType = new Map();
  for (const seat of seats) {
    if (!seat?.type || !Number.isFinite(seat.price)) continue;
    const current = byType.get(seat.type);
    if (!current) {
      byType.set(seat.type, {
        type: seat.type,
        label: getSeatTypeLabel(seat.type),
        minPrice: seat.price,
        maxPrice: seat.price,
      });
    } else {
      current.minPrice = Math.min(current.minPrice, seat.price);
      current.maxPrice = Math.max(current.maxPrice, seat.price);
    }
  }

  const orderedTypes = [
    ...SEAT_TYPE_ORDER.filter((type) => byType.has(type)),
    ...[...byType.keys()].filter((type) => !SEAT_TYPE_ORDER.includes(type)),
  ];

  return orderedTypes.map((type) => byType.get(type));
}

export function resolveSeatUnit(seats, targetSeatId) {
  if (!Array.isArray(seats) || !targetSeatId) return [];
  const target = seats.find((seat) => seat.id === targetSeatId);
  if (!target) return [];
  if (!target.pairId) return [target];
  return seats.filter((seat) => seat.pairId === target.pairId).sort(compareSeats);
}

export function resolveSeatToggle({
  seats = [],
  selectedSeatIds = [],
  targetSeatId,
  maxSeats = MAX_SELECTED_SEATS,
}) {
  const unitSeats = resolveSeatUnit(seats, targetSeatId);
  if (unitSeats.length === 0) {
    return {
      selectedSeatIds,
      changed: false,
      reason: "NOT_FOUND",
      message: "Không tìm thấy ghế đã chọn trong sơ đồ.",
    };
  }

  const selectedSet = new Set(selectedSeatIds);
  const hasAnySelected = unitSeats.some((seat) => selectedSet.has(seat.id));

  if (hasAnySelected) {
    const unitIdSet = new Set(unitSeats.map((seat) => seat.id));
    const nextIds = selectedSeatIds.filter((id) => !unitIdSet.has(id));
    return {
      selectedSeatIds: nextIds,
      changed: true,
      action: "deselected",
      affectedSeats: unitSeats,
      message: null,
    };
  }

  const unavailableSeat = unitSeats.find((seat) => seat.status !== "available");
  if (unavailableSeat) {
    return {
      selectedSeatIds,
      changed: false,
      reason: "UNAVAILABLE",
      message:
        unitSeats.length > 1
          ? `Cặp ghế đôi ${unitSeats.map(formatSeatCode).join("–")} hiện không còn trống.`
          : `Ghế ${formatSeatCode(unavailableSeat)} hiện không khả dụng.`,
    };
  }

  const nextCount = selectedSet.size + unitSeats.length;
  if (nextCount > maxSeats) {
    return {
      selectedSeatIds,
      changed: false,
      reason: "MAX_SEATS_EXCEEDED",
      message:
        unitSeats.length > 1
          ? `Mỗi lần đặt tối đa ${maxSeats} ghế. Ghế đôi cần ${unitSeats.length} vị trí trống trong giới hạn chọn.`
          : `Bạn chỉ có thể chọn tối đa ${maxSeats} ghế cho mỗi lần đặt.`,
    };
  }

  const seatById = new Map(seats.map((seat) => [seat.id, seat]));
  const mergedIds = [...selectedSet, ...unitSeats.map((seat) => seat.id)];
  mergedIds.sort((idA, idB) => {
    const seatA = seatById.get(idA);
    const seatB = seatById.get(idB);
    if (!seatA || !seatB) return String(idA).localeCompare(String(idB));
    return compareSeats(seatA, seatB);
  });

  return {
    selectedSeatIds: mergedIds,
    changed: true,
    action: "selected",
    affectedSeats: unitSeats,
    message: null,
  };
}

/**
 * Kiểm tra quy tắc ghế lẻ từ docs/service-contracts.md:
 * - Xét từng hàng, chỉ với ghế standard và vip (không có pairId).
 * - Số ghế không liên tiếp, đầu/cuối hàng, ghế đôi và ghế không available đều là biên.
 * - Vi phạm khi sau lựa chọn còn đúng 1 ghế available bị kẹp giữa hai biên và ít nhất 1 phía là ghế vừa chọn.
 * - Ngoại lệ: đoạn trống ban đầu chỉ có 1 hoặc 2 ghế thì không tính vi phạm.
 */
export function findSingleSeatGapViolations(seats = [], selectedSeatIds = []) {
  if (!Array.isArray(seats) || seats.length === 0 || selectedSeatIds.length === 0) {
    return [];
  }
  const selectedSet = new Set(selectedSeatIds);
  const rows = groupSeatsByRow(seats);
  const isolatedSeats = [];

  for (const { seats: rowSeats } of rows) {
    const segments = [];
    let currentSegment = [];

    for (const seat of rowSeats) {
      const eligible =
        (seat.type === "standard" || seat.type === "vip") &&
        !seat.pairId &&
        seat.status === "available";

      if (!eligible) {
        if (currentSegment.length > 0) {
          segments.push(currentSegment);
          currentSegment = [];
        }
        continue;
      }

      const prev = currentSegment.at(-1);
      if (prev && seat.number !== prev.number + 1) {
        segments.push(currentSegment);
        currentSegment = [seat];
      } else {
        currentSegment.push(seat);
      }
    }
    if (currentSegment.length > 0) {
      segments.push(currentSegment);
    }

    for (const segment of segments) {
      // Đoạn trống ban đầu 1 ghế (đã lẻ sẵn) hoặc 2 ghế (ngoại lệ hợp đồng) đều hợp lệ.
      if (segment.length <= 2) continue;
      if (!segment.some((seat) => selectedSet.has(seat.id))) continue;

      let unselectedRun = [];
      for (const seat of segment) {
        if (selectedSet.has(seat.id)) {
          if (unselectedRun.length === 1) {
            isolatedSeats.push(unselectedRun[0]);
          }
          unselectedRun = [];
        } else {
          unselectedRun.push(seat);
        }
      }
      if (unselectedRun.length === 1) {
        isolatedSeats.push(unselectedRun[0]);
      }
    }
  }

  return isolatedSeats;
}

export function reconcileSelectionWithSeatMap({ seats = [], selectedSeatIds = [] }) {
  if (!Array.isArray(selectedSeatIds) || selectedSeatIds.length === 0) {
    return { validSeatIds: [], removedSeats: [] };
  }

  const seatById = new Map(seats.map((seat) => [seat.id, seat]));
  const pairMap = new Map();
  for (const seat of seats) {
    if (!seat?.pairId) continue;
    if (!pairMap.has(seat.pairId)) pairMap.set(seat.pairId, []);
    pairMap.get(seat.pairId).push(seat);
  }

  const validSeatIds = [];
  const removedSeats = [];

  for (const seatId of selectedSeatIds) {
    const seat = seatById.get(seatId);
    if (!seat) {
      removedSeats.push({ id: seatId, code: seatId });
      continue;
    }

    const pairSeats = seat.pairId ? (pairMap.get(seat.pairId) ?? [seat]) : [seat];
    const allAvailable = pairSeats.every((item) => item.status === "available");

    if (allAvailable) {
      validSeatIds.push(seatId);
    } else {
      removedSeats.push({ id: seat.id, code: formatSeatCode(seat), seat });
    }
  }

  return { validSeatIds, removedSeats };
}

export function shouldAcceptIncomingSeatMap(currentSeatMap, incomingSeatMap) {
  if (!incomingSeatMap || !Array.isArray(incomingSeatMap.seats)) return false;
  if (!currentSeatMap) return true;
  if (currentSeatMap.showtimeId !== incomingSeatMap.showtimeId) return true;

  const hasCurrentVersion = Number.isInteger(currentSeatMap.version);
  const hasIncomingVersion = Number.isInteger(incomingSeatMap.version);

  if (hasCurrentVersion && hasIncomingVersion) {
    if (incomingSeatMap.version < currentSeatMap.version) return false;
    if (incomingSeatMap.version > currentSeatMap.version) return true;
  }

  const currentTs = currentSeatMap.updatedAt ? Date.parse(currentSeatMap.updatedAt) : NaN;
  const incomingTs = incomingSeatMap.updatedAt ? Date.parse(incomingSeatMap.updatedAt) : NaN;
  if (!Number.isNaN(currentTs) && !Number.isNaN(incomingTs)) {
    return incomingTs >= currentTs;
  }

  return true;
}

export function applyHeldSeatsToSeatMap(seatMap, heldSeatIds = []) {
  if (!seatMap || !Array.isArray(seatMap.seats) || heldSeatIds.length === 0) {
    return seatMap;
  }
  const heldSet = new Set(heldSeatIds);
  return {
    ...seatMap,
    seats: seatMap.seats.map((seat) =>
      heldSet.has(seat.id) ? { ...seat, status: "held" } : seat,
    ),
  };
}

export function buildHoldIntentSignature(showtimeId, seatIds = []) {
  if (!showtimeId || !Array.isArray(seatIds) || seatIds.length === 0) return "";
  const normalizedIds = [...new Set(seatIds.map((id) => String(id).toLowerCase()))].sort();
  return `${String(showtimeId).toLowerCase()}:${normalizedIds.join(",")}`;
}

export function formatRemainingCountdown(expiresAt, nowMs = Date.now()) {
  if (!expiresAt) return null;
  const expiresMs = Date.parse(expiresAt);
  if (Number.isNaN(expiresMs)) return null;

  const diffMs = expiresMs - nowMs;
  const remainingSeconds = Math.max(0, Math.ceil(diffMs / 1000));
  const minutes = Math.floor(remainingSeconds / 60);
  const seconds = remainingSeconds % 60;
  const formatted = `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;

  return {
    expired: remainingSeconds <= 0,
    remainingSeconds,
    formatted,
  };
}

export function describeBookingApiError(error) {
  const code = error?.code ?? "REQUEST_FAILED";
  const status = error?.status ?? 0;
  const requestId = error?.requestId;
  const retryAfterSeconds = error?.retryAfterSeconds;
  const detailsList = Array.isArray(error?.details)
    ? error.details
        .filter((d) => d && (d.field || d.message))
        .map((d) => (d.field ? `${d.field}: ${d.message}` : d.message))
    : [];

  if (status === 409 || code === "SEAT_UNAVAILABLE") {
    if (code === "HOLD_EXPIRED") {
      return {
        title: "Phiên giữ ghế trước đó đã hết hạn",
        message:
          "Thời hạn giữ ghế của yêu cầu cũ đã kết thúc. Sơ đồ ghế đã được làm mới, vui lòng chọn ghế và thử lại.",
        detailsList,
        requestId,
      };
    }
    if (code === "IDEMPOTENCY_CONFLICT") {
      return {
        title: "Dữ liệu chọn ghế đã thay đổi",
        message:
          "Yêu cầu giữ ghế bị trùng khóa xử lý với lựa chọn khác. Hệ thống đã tạo khóa mới, vui lòng gửi lại.",
        detailsList,
        requestId,
      };
    }
    return {
      title: "Ghế vừa được khách khác chọn",
      message:
        "Một hoặc nhiều ghế bạn chọn không còn trống. Sơ đồ ghế đã được cập nhật mới nhất, vui lòng chọn ghế khác.",
      detailsList,
      requestId,
    };
  }

  if (status === 422 || code === "INVALID_SEAT_SELECTION" || code === "VALIDATION_ERROR") {
    const rawMsg = error?.message ?? "";
    const hasVietnamese = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(rawMsg);
    return {
      title: "Lựa chọn ghế chưa hợp lệ",
      message: hasVietnamese
        ? rawMsg
        : "Vui lòng kiểm tra quy tắc chọn ghế (tối đa 8 ghế, chọn đủ cặp ghế đôi và không để trống 1 ghế lẻ).",
      detailsList,
      requestId,
    };
  }

  if (status === 429 || code === "RATE_LIMITED") {
    const waitHint =
      Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
        ? ` Vui lòng chờ ${retryAfterSeconds} giây trước khi thử lại.`
        : " Vui lòng chờ ít phút rồi thử lại.";
    return {
      title: "Thao tác quá nhanh",
      message: `Bạn đã gửi quá nhiều yêu cầu giữ ghế trong thời gian ngắn.${waitHint}`,
      detailsList,
      requestId,
    };
  }

  if (status === 404 || code === "NOT_FOUND") {
    return {
      title: "Không tìm thấy suất chiếu",
      message: "Suất chiếu này không tồn tại hoặc đã ngừng mở bán.",
      detailsList,
      requestId,
    };
  }

  if (status === 501 || code === "NOT_IMPLEMENTED") {
    return {
      title: "Dịch vụ giữ ghế chưa được kích hoạt",
      message:
        "Core API hiện trả về 501 (NOT_IMPLEMENTED) do module lưu trữ booking đang chờ tích hợp.",
      detailsList,
      requestId,
    };
  }

  return {
    title: "Không thể hoàn tất yêu cầu",
    message:
      status === 0
        ? "Không thể kết nối đến máy chủ. Vui lòng kiểm tra mạng và thử lại."
        : "Hệ thống đang tạm bận hoặc gián đoạn. Bạn có thể thử lại ngay với lựa chọn hiện tại.",
    detailsList,
    requestId,
  };
}
