import assert from "node:assert/strict";
import test from "node:test";
import jsQR from "jsqr";
import { QR_QUIET_ZONE, buildQrSvgModel } from "../src/lib/qr-code.js";

/**
 * Chuyển đổi trực tiếp pathData SVG (đúng dữ liệu được render trên DOM)
 * thành ảnh RGBA để kiểm tra bộ giải mã QR chuẩn (jsQR) đọc ra đúng payload ban đầu.
 */
function rasterizeSvgPathToRgba(model, scale = 4) {
  const width = model.viewBoxSize * scale;
  const height = model.viewBoxSize * scale;
  const data = new Uint8ClampedArray(width * height * 4);

  // Nền trắng (255, 255, 255, 255)
  data.fill(255);

  const cellRegex = /M(\d+),(\d+)h1v1h-1z/g;
  for (const match of model.pathData.matchAll(cellRegex)) {
    const col = Number.parseInt(match[1], 10);
    const row = Number.parseInt(match[2], 10);
    for (let dy = 0; dy < scale; dy += 1) {
      for (let dx = 0; dx < scale; dx += 1) {
        const px = col * scale + dx;
        const py = row * scale + dy;
        const idx = (py * width + px) * 4;
        data[idx] = 0;
        data[idx + 1] = 0;
        data[idx + 2] = 0;
        data[idx + 3] = 255;
      }
    }
  }

  return { data, width, height };
}

test("buildQrSvgModel encodes real ISO QR codes that decode back to exact server qrPayload", () => {
  const payloads = [
    "cinema.v1.signed-opaque-ticket-payload-a1",
    "tkt_v1.8b04a1bc-af8f-4f20-86c4-542c4f910071.4d9f6f83b2a7e1c09a8f1234567890abcdef",
    "eyJhbGciOiJFZERTQSIsInR5cCI6IkpXVCJ9.eyJ0aWQiOiI4YjA0YTFiYy1hZjhmLTRmMjAtODZjNC01NDJjNGY5MTAwNzEifQ.signature-value-here",
  ];

  for (const payload of payloads) {
    const model = buildQrSvgModel(payload);
    assert.equal(model.margin, QR_QUIET_ZONE);
    assert.ok(model.moduleCount >= 21, "ISO QR Version 1+ must be at least 21x21 modules");
    assert.equal(model.viewBoxSize, model.moduleCount + QR_QUIET_ZONE * 2);

    const { data, width, height } = rasterizeSvgPathToRgba(model, 4);
    const decoded = jsQR(data, width, height);
    assert.ok(decoded, `Expected jsQR to decode rendered QR for payload: ${payload}`);
    assert.equal(decoded.data, payload);
  }
});

test("buildQrSvgModel rejects empty payloads", () => {
  assert.throws(() => buildQrSvgModel(""), /non-empty string/i);
  assert.throws(() => buildQrSvgModel(null), /non-empty string/i);
});
