# API và service contracts — draft 0.1

**Trạng thái:** đề xuất để nhóm review, chưa phải API đang chạy. Đặc tả thực thi được về mặt schema: [`api/openapi.json`](api/openapi.json), OpenAPI 3.1. Core backend là chủ sở hữu nghiệp vụ; frontend không tự xác nhận ghế/thanh toán/vé.

## Quy ước frontend ↔ core API

- Base local dự kiến `http://localhost:3000/api/v1`; cấu hình frontend `VITE_API_BASE_URL`. ID tài nguyên UUID, trường JSON camelCase, ngày giờ ISO 8601 UTC có `Z`. Ngày lọc là ngày tại Asia/Ho_Chi_Minh; UI format bằng Intl; tiền số nguyên VND.
- Chi tiết trả object trực tiếp. Danh sách `{ data: [], pagination: { page, pageSize, total } }`, page bắt đầu 1, pageSize mặc định 20, tối đa 100. `sort` chỉ thuộc allowlist; không chuyển tên cột tùy ý vào SQL.
- Body JSON, kiểm chứng server-side, không tin giá/tổng tiền client. Response DTO không có passwordHash/tokenHash/stack trace. JSON lỗi `{ error: { code, message, details?: [{ field, message }] }, requestId }`. `X-Request-Id` xuyên service, không log token hay email đầy đủ.
- Client dùng Authorization Bearer JWT access token trong bộ nhớ (15 phút). Refresh/logout gửi cookie credentials, kiểm tra Origin server-side; refresh token ngẫu nhiên lưu hash, rotation/reuse detection và revoke family. Single-flight refresh và chỉ replay request một lần sau 401; không retry vòng lặp.
- Refresh cookie `HttpOnly; Secure; SameSite=Strict; Path=/api/v1/auth`. Dev HTTP có cấu hình cookie riêng; production phải HTTPS. **Cần deploy SPA/API cùng site** (ví dụ app.example.vn và api.example.vn); các domain Vercel/Render khác site sẽ không dùng được Strict mặc định. Không âm thầm đổi sang None. Nhóm chốt topology trước tích hợp auth.
- Guest hold nhận opaque guestToken scope đúng booking; gửi Bearer, không URL/localStorage. Lookup dùng POST code+email và trả lookupToken scope đọc/hủy đúng booking. Backend phải phân biệt loại token, không dùng guest/lookup token cho admin endpoints.
- CORS allowlist cụ thể; không `*` khi credentials. Response cá nhân dùng Cache-Control: no-store. Hold/check-in/lookup/login có rate limit riêng, giới hạn body/query và timeout.
- Các lệnh giữ ghế, payment session, simulate, cancel và check-in yêu cầu Idempotency-Key UUID. Retry cùng key/body trả cùng kết quả, key/body khác 409; lưu key ít nhất 24 giờ (đề xuất). GET có thể retry tối đa 2 lần với backoff; POST chỉ retry cùng key khi mạng/5xx, không retry lỗi validation/conflict. Tôn trọng Retry-After.

## Màn hình → API

| Màn hình / module | Endpoints trong OpenAPI |
| --- | --- |
| Phim, chi tiết | GET /movies?q=&status=&page=; GET /movies/{movieId} |
| Rạp và lịch chiếu | GET /cinemas; GET /showtimes?movieId=&cinemaId=&date=&format=&timeFrom=&timeTo= |
| Chọn ghế | GET /showtimes/{showtimeId}/seats; POST /bookings/holds |
| Combo/thông tin | GET /combos?cinemaId=; GET/PATCH /bookings/{bookingId} |
| Thanh toán mô phỏng | POST /bookings/{bookingId}/payment-sessions; GET .../{paymentSessionId}; POST .../{paymentSessionId}/simulate |
| Kết quả/vé | GET /bookings/{bookingId}; GET /bookings/{bookingId}/tickets |
| Tra cứu/hủy | POST /bookings/lookup; POST /bookings/{bookingId}/cancel |
| Auth | POST /auth/register, /verify-email, /login, /refresh, /logout, /forgot-password, /reset-password |
| Tài khoản | GET/PATCH /me; GET /me/bookings |
| Staff | POST /staff/tickets/check-in; GET /staff/showtimes/{showtimeId}/attendees |
| Báo cáo | GET /reports/summary?from=&to=&cinemaId=&movieId= |

### Ví dụ JSON

Giữ ghế (guest không cần access token, customer gửi JWT):

```http
POST /api/v1/bookings/holds
Content-Type: application/json
Idempotency-Key: 8b04a1bc-af8f-4f20-86c4-542c4f910001
```

```json
{"showtimeId":"8b04a1bc-af8f-4f20-86c4-542c4f910002","seatIds":["8b04a1bc-af8f-4f20-86c4-542c4f910003"]}
```

201 trả về:

```json
{
  "booking": {
    "id": "8b04a1bc-af8f-4f20-86c4-542c4f910004",
    "bookingCode": "CNM8A24B",
    "showtimeId": "8b04a1bc-af8f-4f20-86c4-542c4f910002",
    "status": "held",
    "seatIds": ["8b04a1bc-af8f-4f20-86c4-542c4f910003"],
    "combos": [], "total": 95000, "currency": "VND",
    "expiresAt": "2026-12-20T12:05:00Z", "canCancel": true,
    "createdAt": "2026-12-20T12:00:00Z"
  },
  "guestToken": "opaque-demo-token"
}
```

Conflict 409:

```json
{"error":{"code":"SEAT_UNAVAILABLE","message":"Một hoặc nhiều ghế vừa được chọn."},"requestId":"req-demo-001"}
```

Danh sách GET /movies:

```json
{"data":[],"pagination":{"page":1,"pageSize":20,"total":0}}
```

## Vòng đời booking và polling

`held → pending_payment → confirmed`. Hold hết hạn → expired; payment failed có thể tạo phiên mới nếu còn thời hạn; cancel hợp lệ → cancelled. Trạng thái payment riêng: pending → succeeded/failed/expired. Chỉ webhook đã xác minh và transaction core mới chuyển confirmed/phát vé; không tin kết quả redirect hoặc client simulate.

- Đề xuất hold 5 phút, tối đa 8 ghế; ghế đôi phải đủ pair, không để ghế lẻ theo quy tắc backend. Các con số này cần nhóm review.
- Ghế đọc mỗi 5 giây khi trang đang hiển thị, cleanup khi rời route; 409 thì refresh SeatMap và yêu cầu chọn lại. WebSocket là mở rộng.
- Payment polling mỗi 2 giây, dừng terminal/hết hạn; sau succeeded tiếp tục xác nhận booking ở API với giới hạn chờ 30 giây, sau đó hiển thị pending và cho tra cứu lại, không tự báo thành công.
- Booking PATCH không gia hạn TTL; tạo payment session chỉ khi hold còn hạn. Phiên không dài hơn thời hạn giữ ghế.
- Đề xuất hủy ít nhất 60 phút trước giờ chiếu và chưa check-in; server trả canCancel; refund chỉ mô phỏng. Chính sách cụ thể cần nhóm chốt.

## Mã lỗi dùng chung

| HTTP | code ví dụ | Xử lý FE |
| --- | --- | --- |
| 400 | BAD_REQUEST | Hiển thị lỗi request |
| 401 | UNAUTHENTICATED, TOKEN_EXPIRED | Refresh một lần hoặc yêu cầu đăng nhập |
| 403 | FORBIDDEN, ORIGIN_NOT_ALLOWED | Thông báo không có quyền |
| 404 | NOT_FOUND | Cũng dùng cho tài nguyên của người khác/tra cứu sai |
| 409 | SEAT_UNAVAILABLE, HOLD_EXPIRED, BOOKING_NOT_EDITABLE, CANCELLATION_NOT_ALLOWED, TICKET_ALREADY_USED, IDEMPOTENCY_CONFLICT | Cập nhật dữ liệu và thông báo rõ |
| 422 | VALIDATION_ERROR, INVALID_SEAT_SELECTION | details theo field để gắn vào form |
| 429 | RATE_LIMITED | Tôn trọng Retry-After |
| 500/503 | INTERNAL_ERROR, SERVICE_UNAVAILABLE | Thông báo tạm lỗi, ghi requestId; không lộ stack |

OpenAPI khai báo envelope lỗi dùng chung cho mỗi operation; không có nghĩa mọi mã đều xảy ra ở mọi endpoint.

## Quản trị: draft cần review cùng backend

Các endpoint và DTO quản trị dưới đây đã có trong OpenAPI (tag Management). Đây vẫn là đề xuất; người phụ trách backend cần review schema/quyền/chính sách trước khi FE sinh client hoặc triển khai tính năng.

| Module | API dự kiến | Quyền |
| --- | --- | --- |
| Cụm rạp | /admin/cinemas, /admin/cinemas/{id} | admin |
| Phòng/ghế | /admin/rooms, /admin/rooms/{id}/seats | admin |
| Phim/thể loại | /admin/movies, /admin/genres | admin |
| Suất chiếu | /management/showtimes, /management/showtimes/{id} | admin/manager scopeToCinema |
| Giá/combo | /admin/pricing-rules, /admin/combos | admin |
| Đặt chỗ | /management/bookings | admin/manager scopeToCinema |
| User | /admin/users, /admin/users/{id}/access | admin |

Cần chốt DTO, filters, validation, trạng thái xóa mềm/không xóa dữ liệu có booking, tránh trùng lịch phòng. Quyền kiểm tra tại server, không chỉ ẩn nút UI.

## Core ↔ payment service (đề xuất nội bộ)

SPA chỉ gọi core; service payment không public cho browser. Service sở hữu DB payment riêng, không đọc/ghi DB core. Prefix nội bộ `/internal/v1`.

- POST `/internal/v1/payment-sessions`: request `{ bookingId, amount, currency: "VND", expiresAt }`, Idempotency-Key; 201 `{ id, bookingId, status: "pending", amount, currency, expiresAt }`.
- POST `/internal/v1/payment-sessions/{id}/simulate`: `{ outcome: "succeeded" | "failed" }`, cùng idempotency; chỉ demo, core đã kiểm tra ownership. GET cùng resource cho reconciliation khi callback lỗi.
- Request core→payment dùng `X-API-Key` so sánh constant-time **và** Bearer service JWT Ed25519 (`iss=core-api`, `aud=payment`, `scope=payments:write/read`, exp 60 giây). Secret/keypair riêng môi trường, allowlist thuật toán. Timeout 5 giây, tối đa 2 retry exponential backoff cùng idempotency key với lỗi mạng/5xx.
- Payment callback POST core `/internal/v1/payments/webhook`: `{ eventId, paymentSessionId, bookingId, status, amount, currency, occurredAt }`. Headers `X-Event-Id`, `X-Timestamp` (Unix giây), `X-Signature` HMAC-SHA256 hex của `${timestamp}.${rawBody}`; verify raw bytes constant-time, eventId khớp body, lệch tối đa 5 phút. 401 sai signature/time, 409 nội dung lệch booking/amount, 204 event đã xử lý hoặc được xử lý thành công.
- Core lưu eventId unique, kiểm tra amount/currency/expiry trước transaction confirm + tạo vé + ghi outbox notification. Lỗi callback retry cùng eventId, có reconciliation; không mất email/vé nếu notification lỗi. Quyết định refund/late-success cần chốt: mặc định không confirm ghế đã hết hạn, ghi nhận để xử lý/refund giả lập.

## Core ↔ notification service (đề xuất nội bộ)

- POST `/internal/v1/notifications`: `{ eventId, template: "booking-confirmed" | "verify-email" | "reset-password", recipientEmail, data }`. `data` theo template: booking `{ bookingId, bookingCode, tickets }`; email auth `{ actionUrl, expiresAt }`. Không nhận template HTML tùy ý từ client.
- 202 `{ id, status: "queued" }`; GET `/internal/v1/notifications/{id}` → `{ id, status: "queued" | "sent" | "failed", sentAt }`. Status/error chỉ gửi core; không lộ recipient trong public response.
- `X-API-Key` + service JWT Ed25519 `aud=notification`, scope `notifications:write/read`, exp 60s. EventId/Idempotency-Key deduplicate ≥24h. Timeout 5s, tối đa 2 retry mạng/5xx cùng key; core outbox tiếp tục retry có giới hạn, lưu trạng thái cần xử lý khi hết retry.
- Nodemailer/qrcode + Mailpit cho demo. Escape dữ liệu trong email; actionUrl chỉ dùng origin cấu hình, không nhận URL từ browser. Không ghi token xác thực vào log. Notification thất bại không rollback booking đã confirmed.

## Quy trình đổi contract

1. FE/BE cùng review draft, chốt chính sách còn mở trong requirements-analysis.md.
2. Thay đổi payload cập nhật OpenAPI + ví dụ trong cùng PR, chạy `npm run contract:lint`.
3. Backend triển khai schema và contract tests; FE thay placeholder bằng module API theo contract đã duyệt.
4. Breaking change cần thảo luận nhóm; cập nhật version và caller trước merge. S2S ở trên là thiết kế draft bằng prose, chưa phải OpenAPI nội bộ đã validate.
