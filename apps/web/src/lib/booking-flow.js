export const PAYMENT_POLL_INTERVAL_MS = 2_000;
export const BOOKING_CONFIRM_POLL_INTERVAL_MS = 2_000;
export const BOOKING_CONFIRM_TIMEOUT_MS = 30_000;
export const MAX_COMBO_QUANTITY = 10;
export const MAX_COMBO_ITEMS = 20;

export const BOOKING_STATUS_META = {
  held: {
    label: "Đang giữ ghế",
    tone: "info",
    description: "Ghế đang được giữ tạm thời. Hãy hoàn tất thanh toán trước khi hết hạn.",
  },
  pending_payment: {
    label: "Đang chờ thanh toán",
    tone: "warning",
    description: "Đặt chỗ đang chờ xác nhận kết quả thanh toán.",
  },
  confirmed: {
    label: "Đã xác nhận",
    tone: "success",
    description: "Đặt vé thành công, vé điện tử đã được phát hành.",
  },
  cancelled: {
    label: "Đã hủy",
    tone: "muted",
    description: "Đặt vé đã được hủy theo yêu cầu và ghế đã được giải phóng.",
  },
  expired: {
    label: "Đã hết hạn",
    tone: "danger",
    description: "Phiên giữ ghế đã hết hạn nên đặt chỗ không còn hiệu lực.",
  },
};

export const PAYMENT_STATUS_META = {
  pending: {
    label: "Đang chờ thanh toán",
    tone: "warning",
  },
  succeeded: {
    label: "Thanh toán thành công",
    tone: "success",
  },
  failed: {
    label: "Thanh toán thất bại",
    tone: "danger",
  },
  expired: {
    label: "Phiên thanh toán hết hạn",
    tone: "danger",
  },
};

const dateTimeFormatter = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "Asia/Ho_Chi_Minh",
});

export function formatDateTimeHoChiMinh(isoString) {
  if (!isoString) return "";
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "";
  return dateTimeFormatter.format(date);
}

export function getBookingStatusMeta(status) {
  return (
    BOOKING_STATUS_META[status] ?? {
      label: status || "Không xác định",
      tone: "muted",
      description: "",
    }
  );
}

export function getPaymentStatusMeta(status) {
  return (
    PAYMENT_STATUS_META[status] ?? {
      label: status || "Không xác định",
      tone: "muted",
    }
  );
}

export function buildComboPatchItems(selectedCombos = {}) {
  const entries = [];
  for (const [comboId, rawQty] of Object.entries(selectedCombos)) {
    const quantity = Number.parseInt(String(rawQty), 10);
    if (!comboId || !Number.isSafeInteger(quantity) || quantity < 1) continue;
    entries.push({
      comboId,
      quantity: Math.min(MAX_COMBO_QUANTITY, quantity),
    });
  }
  entries.sort((a, b) => a.comboId.localeCompare(b.comboId));
  return entries.slice(0, MAX_COMBO_ITEMS);
}

export function estimateCombosTotal(combosCatalog = [], selectedCombos = {}) {
  const priceById = new Map();
  for (const combo of combosCatalog) {
    if (combo?.id && Number.isFinite(combo.price)) {
      priceById.set(combo.id, combo.price);
    }
  }
  let total = 0;
  for (const [comboId, rawQty] of Object.entries(selectedCombos)) {
    const qty = Number.parseInt(String(rawQty), 10);
    if (!Number.isSafeInteger(qty) || qty < 1) continue;
    const price = priceById.get(comboId) ?? 0;
    total += price * Math.min(MAX_COMBO_QUANTITY, qty);
  }
  return total;
}

export function countSelectedComboUnits(selectedCombos = {}) {
  let count = 0;
  for (const rawQty of Object.values(selectedCombos)) {
    const qty = Number.parseInt(String(rawQty), 10);
    if (Number.isSafeInteger(qty) && qty > 0) {
      count += Math.min(MAX_COMBO_QUANTITY, qty);
    }
  }
  return count;
}

export function maskEmailForDisplay(email) {
  if (typeof email !== "string" || !email.includes("@")) return "";
  const [local, domain] = email.trim().split("@");
  if (!local || !domain) return "";
  const visiblePrefix = local.slice(0, Math.min(2, local.length));
  return `${visiblePrefix}***@${domain}`;
}

export function extractFieldErrors(details) {
  const fieldErrors = {};
  if (!Array.isArray(details)) return fieldErrors;
  for (const item of details) {
    if (!item?.field || !item?.message) continue;
    const rawField = String(item.field);
    // Chuẩn hóa tên trường dạng contact.fullName -> fullName để gắn trực tiếp vào form input.
    const normalizedField = rawField.includes(".")
      ? rawField.split(".").pop()
      : rawField;
    if (!fieldErrors[rawField]) fieldErrors[rawField] = item.message;
    if (normalizedField && !fieldErrors[normalizedField]) {
      fieldErrors[normalizedField] = item.message;
    }
  }
  return fieldErrors;
}

export function describeFlowApiError(error, context = "booking") {
  const status = error?.status ?? 0;
  const code = error?.code ?? "REQUEST_FAILED";
  const requestId = error?.requestId;
  const retryAfterSeconds = error?.retryAfterSeconds;
  const fieldErrors = extractFieldErrors(error?.details);
  const detailsList = Array.isArray(error?.details)
    ? error.details
        .filter((d) => d && (d.field || d.message))
        .map((d) => (d.field ? `${d.field}: ${d.message}` : d.message))
    : [];

  if (status === 401 || code === "UNAUTHENTICATED" || code === "TOKEN_EXPIRED") {
    return {
      title: "Phiên truy cập không hợp lệ hoặc đã hết hạn",
      message:
        context === "account"
          ? "Vui lòng đăng nhập để xem lịch sử đặt vé và quản lý vé của bạn."
          : "Phiên giữ ghế hoặc mã truy cập booking đã hết hạn. Vui lòng tra cứu lại vé hoặc chọn lại suất chiếu.",
      fieldErrors,
      detailsList,
      requestId,
      status,
      code,
    };
  }

  if (status === 403 || code === "FORBIDDEN") {
    return {
      title: "Không có quyền thực hiện thao tác này",
      message: "Tài khoản hoặc phiên tra cứu hiện tại không được phép truy cập thao tác này.",
      fieldErrors,
      detailsList,
      requestId,
      status,
      code,
    };
  }

  if (status === 404 || code === "NOT_FOUND") {
    return {
      title:
        context === "lookup"
          ? "Không tìm thấy đặt vé phù hợp"
          : "Không tìm thấy dữ liệu đặt vé",
      message:
        context === "lookup"
          ? "Không có đơn đặt vé nào khớp với mã đặt chỗ và email bạn vừa nhập. Hãy kiểm tra lại thông tin."
          : "Đơn đặt vé hoặc phiên thanh toán không tồn tại hoặc không thuộc quyền sở hữu của phiên hiện tại.",
      fieldErrors,
      detailsList,
      requestId,
      status,
      code,
    };
  }

  if (status === 409) {
    if (code === "HOLD_EXPIRED") {
      return {
        title: "Phiên giữ ghế đã hết hạn",
        message:
          "Thời gian giữ ghế tạm thời đã kết thúc nên bạn không thể tiếp tục thanh toán. Vui lòng chọn lại ghế.",
        fieldErrors,
        detailsList,
        requestId,
        status,
        code,
      };
    }
    if (code === "BOOKING_NOT_EDITABLE") {
      return {
        title: "Không thể cập nhật đơn đặt vé",
        message:
          "Đơn đặt vé đã hết hạn giữ ghế hoặc đã chuyển sang trạng thái không còn chỉnh sửa được.",
        fieldErrors,
        detailsList,
        requestId,
        status,
        code,
      };
    }
    if (code === "CONTACT_REQUIRED") {
      return {
        title: "Thiếu thông tin liên hệ",
        message:
          "Vui lòng hoàn tất thông tin họ tên, email và số điện thoại ở bước Thông tin trước khi thanh toán.",
        fieldErrors,
        detailsList,
        requestId,
        status,
        code,
      };
    }
    if (code === "PAYMENT_ALREADY_PENDING") {
      return {
        title: "Đang có phiên thanh toán hoạt động",
        message:
          "Đơn đặt vé này đang có phiên thanh toán chờ xử lý. Vui lòng tiếp tục phiên hiện tại hoặc làm mới trạng thái.",
        fieldErrors,
        detailsList,
        requestId,
        status,
        code,
      };
    }
    if (code === "BOOKING_ALREADY_CONFIRMED") {
      return {
        title: "Đơn đã được thanh toán",
        message:
          "Thanh toán vừa được xác nhận nên ghế không bị trả lại. Vé của bạn vẫn còn hiệu lực.",
        fieldErrors,
        detailsList,
        requestId,
        status,
        code,
      };
    }
    if (code === "CANCELLATION_NOT_ALLOWED") {
      return {
        title: "Không thể hủy đặt vé",
        message:
          "Đơn đặt vé không còn đáp ứng chính sách hủy của hệ thống (ví dụ đã quá hạn hủy trước giờ chiếu hoặc đã check-in).",
        fieldErrors,
        detailsList,
        requestId,
        status,
        code,
      };
    }
    if (code === "BOOKING_NOT_CONFIRMED") {
      return {
        title: "Vé điện tử chưa sẵn sàng",
        message: "Vé chỉ được phát hành sau khi thanh toán được xác nhận.",
        fieldErrors,
        detailsList,
        requestId,
        status,
        code,
      };
    }
    if (code === "IDEMPOTENCY_CONFLICT") {
      return {
        title: "Xung đột khóa xử lý yêu cầu",
        message:
          "Yêu cầu trùng khóa Idempotency-Key với nội dung khác. Hệ thống đã tạo khóa mới, vui lòng thử lại.",
        fieldErrors,
        detailsList,
        requestId,
        status,
        code,
      };
    }
    return {
      title: "Trạng thái đặt vé đã thay đổi",
      message:
        "Không thể hoàn tất thao tác do trạng thái đơn đặt vé đã thay đổi. Vui lòng tải lại để cập nhật.",
      fieldErrors,
      detailsList,
      requestId,
      status,
      code,
    };
  }

  if (status === 422 || code === "VALIDATION_ERROR") {
    return {
      title: "Thông tin nhập chưa hợp lệ",
      message: "Vui lòng kiểm tra lại các trường bị đánh dấu lỗi trước khi gửi lại.",
      fieldErrors,
      detailsList,
      requestId,
      status,
      code,
    };
  }

  if (status === 429 || code === "RATE_LIMITED") {
    const waitHint =
      Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
        ? ` Vui lòng chờ ${retryAfterSeconds} giây rồi thử lại.`
        : " Vui lòng chờ ít phút rồi thử lại.";
    return {
      title: "Bạn thao tác quá nhanh",
      message: `Hệ thống tạm giới hạn số lần gửi yêu cầu.${waitHint}`,
      fieldErrors,
      detailsList,
      requestId,
      status,
      code,
    };
  }

  if (status === 501 || code === "NOT_IMPLEMENTED") {
    return {
      title: "Tính năng chưa sẵn sàng",
      message: "Tính năng này đang tạm ngưng. Vui lòng thử lại sau.",
      fieldErrors,
      detailsList,
      requestId,
      status,
      code,
    };
  }

  return {
    title: "Không thể hoàn tất yêu cầu",
    message:
      status === 0
        ? "Không thể kết nối đến máy chủ. Vui lòng kiểm tra mạng và thử lại; chưa có giao dịch nào được xác nhận."
        : "Hệ thống đang tạm gián đoạn. Vui lòng thử lại sau ít giây.",
    fieldErrors,
    detailsList,
    requestId,
    status,
    code,
  };
}
