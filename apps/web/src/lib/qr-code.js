import QRCode from "qrcode";

export const QR_QUIET_ZONE = 4;

/**
 * Sinh ma trận QR chuẩn ISO/IEC 18004 từ chính xác chuỗi qrPayload ký số của server.
 * Trả về cấu trúc để render SVG thuần (kèm vùng trắng quiet zone chuẩn 4 module)
 * và cho phép kiểm thử giải mã ngược trực tiếp.
 */
export function buildQrSvgModel(
  payload,
  { errorCorrectionLevel = "M", margin = QR_QUIET_ZONE } = {},
) {
  if (typeof payload !== "string" || payload.length === 0) {
    throw new Error("QR payload must be a non-empty string.");
  }

  const qr = QRCode.create(payload, { errorCorrectionLevel });
  const moduleCount = qr.modules.size;
  const viewBoxSize = moduleCount + margin * 2;
  const pathCommands = [];

  for (let row = 0; row < moduleCount; row += 1) {
    for (let col = 0; col < moduleCount; col += 1) {
      if (qr.modules.get(row, col)) {
        pathCommands.push(`M${col + margin},${row + margin}h1v1h-1z`);
      }
    }
  }

  return {
    payload,
    version: qr.version,
    moduleCount,
    margin,
    viewBoxSize,
    modules: qr.modules,
    pathData: pathCommands.join(""),
  };
}
