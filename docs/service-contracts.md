# API và service contracts — W4-03

OpenAPI 3.1 mô tả Core API đang chạy. Các service nội bộ trao đổi theo contract
bên dưới; browser chỉ gọi Core API. [Đặc tả OpenAPI](api/openapi.json)

## Quy ước frontend ↔ core API

- Base local `http://localhost:3000/api/v1`; cấu hình frontend `VITE_API_BASE_URL`. ID tài nguyên UUID, trường JSON camelCase, ngày giờ ISO 8601 UTC có `Z`. Ngày lọc là ngày tại Asia/Ho_Chi_Minh; UI format bằng Intl; tiền số nguyên VND.
- Chi tiết trả object trực tiếp. Danh sách `{ data: [], pagination: { page, pageSize, total } }`, page bắt đầu 1, pageSize mặc định 20, tối đa 100. `sort` chỉ thuộc allowlist; không chuyển tên cột tùy ý vào SQL.
- Body JSON, kiểm chứng server-side, không tin giá/tổng tiền client. Response DTO không có passwordHash/tokenHash/stack trace. JSON lỗi `{ error: { code, message, details?: [{ field, message }] }, requestId }`. `X-Request-Id` xuyên service, không log token hay email đầy đủ.
- Client dùng Authorization Bearer JWT access token trong bộ nhớ (15 phút). Refresh/logout gửi cookie credentials, kiểm tra Origin server-side; refresh token ngẫu nhiên lưu hash, rotation/reuse detection và revoke family. Single-flight refresh và chỉ replay request một lần sau 401; không retry vòng lặp.
- Refresh cookie `HttpOnly; Secure; SameSite=Strict; Path=/api/v1/auth`. Cookie dev dùng HTTP chỉ tắt Secure; production phải HTTPS. Khi triển khai, SPA và API phải cùng site (ví dụ app.example.vn và api.example.vn), vì SameSite Strict không gửi cookie qua hai site khác nhau.
- Guest hold nhận opaque guestToken scope đúng booking; gửi Bearer, không URL/localStorage. Lookup dùng POST code+email và trả lookupToken scope đọc/hủy đúng booking. Backend phải phân biệt loại token, không dùng guest/lookup token cho admin endpoints.
- CORS allowlist cụ thể; không `*` khi credentials. Response cá nhân dùng Cache-Control: no-store. Hold/check-in/lookup/login có rate limit riêng, giới hạn body/query và timeout.
- Các lệnh giữ ghế, tạo payment session, cancel và check-in yêu cầu Idempotency-Key UUID. Retry cùng key/body trả cùng kết quả; dùng lại key khác resource/body trả 409. Key được lưu tối thiểu 24 giờ. GET có thể retry tối đa 2 lần với backoff; POST chỉ retry cùng key khi mạng/5xx. Tôn trọng Retry-After.

## Màn hình → API

| Màn hình / module | Endpoints trong OpenAPI |
| --- | --- |
| Phim, chi tiết | GET /movies?q=&status=&page=; GET /movies/{movieId} |
| Rạp và lịch chiếu | GET /cinemas; GET /showtimes?movieId=&cinemaId=&date=&format=&timeFrom=&timeTo= |
| Chọn ghế | GET /showtimes/{showtimeId}/seats; POST /bookings/holds |
| Combo/thông tin | GET /combos?cinemaId=; GET/PATCH /bookings/{bookingId} |
| Thanh toán SePay | POST /bookings/{bookingId}/payment-sessions; GET .../{paymentSessionId} |
| Kết quả/vé | GET /bookings/{bookingId}; GET /bookings/{bookingId}/tickets |
| Tra cứu/hủy | POST /bookings/lookup; POST /bookings/{bookingId}/cancel |
| Auth | POST /auth/register, /verify-email, /set-password, /login, /refresh, /logout, /forgot-password, /reset-password |
| Tài khoản | GET/PATCH /me; GET /me/bookings |
| Admin/manager booking | GET /management/bookings; GET /management/bookings/{bookingId}; POST /management/bookings/{bookingId}/cancel |
| Lập suất chiếu | GET /management/rooms; GET/POST/PATCH /management/showtimes |
| Staff | POST /staff/tickets/check-in; GET /staff/showtimes/{showtimeId}/attendees |
| Báo cáo | GET /reports/summary?from=&to=&cinemaId=&movieId= |

### Tạo tài khoản và xác thực email

`POST /auth/register` chỉ nhận email. Core lưu tài khoản khách hàng ở trạng thái chưa xác thực với `password_hash = null`, rồi gửi liên kết xác thực dùng một lần (mặc định 60 phút). Đăng ký lại sẽ thay token cũ nhưng không nhận hay thay đổi tên/mật khẩu. Vì vậy người khác có thể yêu cầu gửi lại liên kết, nhưng không thể chọn credentials cho chủ email.

Chủ hộp thư mở liên kết và gọi `POST /auth/verify-email`. Sau khi tiêu thụ token xác thực, Core đánh dấu email đã xác thực và trả một token `set_password` dùng một lần (mặc định 30 phút). Chủ email gửi token này cùng `fullName` và mật khẩu mới tới `POST /auth/set-password`. Chỉ bước này mới lưu password hash và hoàn tất việc tạo tài khoản. Token thiết lập được giữ trong bộ nhớ của trang; nếu tải lại hoặc token hết hạn, chủ email có thể dùng luồng Quên mật khẩu. Với tài khoản chưa có password hash, luồng này cũng yêu cầu `fullName` để hoàn tất hồ sơ.

### Ví dụ JSON

Khách vãng lai gửi yêu cầu giữ ghế mà không có header `Authorization`. Core API trả `401 UNAUTHENTICATED` nếu request có header này.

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

## Sơ đồ ghế và giữ ghế (W3-03)

Core API đọc sơ đồ ghế và tạo hold cho khách vãng lai trên PostgreSQL. Suất chiếu phải đang mở bán, chưa bắt đầu, thuộc phim chưa kết thúc và dùng phòng đang hoạt động có hỗ trợ định dạng chiếu. Suất không đáp ứng điều kiện trả `404 NOT_FOUND` khi đọc sơ đồ hoặc tạo hold mới.

| Nội dung | Quyết định |
| --- | --- |
| Hold TTL | 5 phút theo đồng hồ database, không gia hạn |
| Số ghế mỗi request | 1–8, không trùng |
| Ghế đôi | Phải gửi đủ cả hai ghế cùng `pairId`, sai trả 422 `INVALID_SEAT_SELECTION` |
| Ghế lẻ | Không để lựa chọn tạo ra ghế trống đơn lẻ, sai trả 422 `INVALID_SEAT_SELECTION` (xem bên dưới) |
| Seat status | `available`, `held`, `booked`, `unavailable`. Khi hold hết hạn, ghế đủ điều kiện bán hiển thị `available`. Ghế chưa có giá áp dụng trả `price: 0`. |
| Response | Schema `SeatMap` và `HoldResult` trong OpenAPI |
| Idempotency-Key | UUID, lưu ít nhất 24 giờ cùng hash của `showtimeId` và `seatIds` đã sắp xếp; cùng body trả lại kết quả cũ, khác body trả 409 `IDEMPOTENCY_CONFLICT` |
| Guest token | Opaque, `base64url(HMAC-SHA256(GUEST_TOKEN_SECRET, bookingId))`, scope đúng một booking, chỉ lưu SHA-256, hết hạn cùng hold; gửi bằng Bearer, không đưa vào URL, log, localStorage |
| Retry | Chỉ khi lỗi mạng/500/503, tối đa 2 lần, cùng key và body; 429 chờ theo `Retry-After` |
| Hold hết hạn | Giải phóng trong transaction giữ ghế tiếp theo |
| Rate limit | 10 request/phút/IP cho `POST /bookings/holds` |

GET dùng một snapshot chỉ đọc. `version` là thời điểm đọc từ PostgreSQL tính bằng Unix milliseconds. `updatedAt` là cùng thời điểm ở định dạng ISO 8601 UTC.

**Quy tắc ghế lẻ.** Xét từng hàng, chỉ với ghế `standard` và `vip`. Số ghế không liên tiếp, đầu hàng, ghế đôi và ghế không `available` đều là biên. Từ chối khi sau lựa chọn còn một ghế `available` bị kẹp giữa hai biên và ít nhất một phía là ghế vừa chọn. Ngoại lệ: đoạn trống ban đầu chỉ có 2 ghế thì được chọn 1. Ghế đã lẻ từ trước không tính.

**Replay.** `GUEST_TOKEN_SECRET` dài tối thiểu 32 byte, lấy từ biến môi trường. Server dùng booking ID và cùng secret để trả lại booking và token cũ với HTTP 201 khi hold còn hạn. Ai có `Idempotency-Key` và body đều nhận được token, vì vậy client sinh key ngẫu nhiên (UUID v4), server không log key. Replay sau khi hold hết hạn trả 409 `HOLD_EXPIRED` trong thời gian lưu key.

Booking module cung cấp `getSeatMap(db, { showtimeId })` và `createHold(db, { showtimeId, seatIds, idempotencyKey })`, trả đúng `SeatMap` và `HoldResult`, báo lỗi bằng `BookingError(code, message, details)`.

## Vòng đời booking và polling

`held → pending_payment → confirmed`. Hold hết hạn → expired; payment failed có thể tạo phiên mới nếu còn thời hạn; cancel hợp lệ → cancelled. Trạng thái payment riêng: pending → succeeded/failed/expired. Chỉ callback từ Payment Service sau khi xác minh SePay IPN và transaction Core API thành công mới chuyển booking sang confirmed và phát vé. Không tin kết quả redirect từ trình duyệt.

- Hold 5 phút, tối đa 8 ghế; ghế đôi phải đủ pair, không để ghế lẻ (xem mục Sơ đồ ghế và giữ ghế).
- Ghế đọc mỗi 5 giây khi trang đang hiển thị, cleanup khi rời route; 409 thì refresh SeatMap và yêu cầu chọn lại. WebSocket là mở rộng.
- Payment polling mỗi 2 giây, dừng terminal/hết hạn; sau succeeded tiếp tục xác nhận booking ở API với giới hạn chờ 30 giây, sau đó hiển thị pending và cho tra cứu lại, không tự báo thành công.
- Booking PATCH không gia hạn TTL; tạo payment session chỉ khi hold còn hạn. Phiên không dài hơn thời hạn giữ ghế.
- Policy demo đã chốt: hold chưa hết hạn được hủy ngay; booking confirmed được hủy khi còn ít nhất 60 phút trước giờ chiếu và chưa check-in. Refund chỉ mô phỏng.
- Payment success đến sau khi booking hết hạn/hủy không xác nhận booking và không tạo vé. Giao dịch đã được SePay ghi nhận nhưng booking không còn hợp lệ cần được đưa vào quy trình đối soát/thủ công; không được giả định tiền đã tự động hoàn lại.
- Showtime chiếm phòng trên khoảng nửa mở `[startsAt, endsAt)`; buffer chuyển phòng bằng 0. Draft có thể trùng lịch, các suất `on_sale`, `started`, `completed` không thể chồng lấn.
- Báo cáo: doanh thu là tổng `total_amount` của booking confirmed; vé bán là số ghế đã xác nhận; occupancy là ghế confirmed chia tổng ghế active của các suất `on_sale`, `started`, `completed` trong khoảng ngày Asia/Ho_Chi_Minh inclusive.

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

## Quản trị và vận hành

Các endpoint và DTO quản trị dưới đây đã được triển khai ở Core API và được mô tả trong OpenAPI (tag Management).

| Module | API | Quyền |
| --- | --- | --- |
| Cụm rạp | /admin/cinemas, /admin/cinemas/{cinemaId} | admin |
| Phòng/ghế | /admin/rooms, /admin/rooms/{id}/seats | admin |
| Phòng để lập lịch | /management/rooms | admin/manager scopeToCinema |
| Phim/thể loại | /admin/movies, /admin/genres | admin |
| Suất chiếu | /management/showtimes, /management/showtimes/{id} | admin/manager scopeToCinema |
| Giá/combo | /admin/pricing-rules, /admin/combos | admin |
| Đặt chỗ | /management/bookings, /management/bookings/{bookingId}, /management/bookings/{bookingId}/cancel | admin/manager scopeToCinema |
| User | /admin/users, /admin/users/{id}/access | admin |

Các danh sách có pagination, input được validate ở server. Xóa hẳn tài nguyên đang được tham chiếu trả `409 RESOURCE_IN_USE`. API chặn sửa sơ đồ ghế của phòng đã có suất chiếu. Manager/staff nhận `404` với cinema ngoài scope được gán. Admin/manager hủy booking theo cùng policy: hold hoặc payment pending còn hạn được hủy ngay; booking confirmed cần còn ít nhất 60 phút trước giờ chiếu và chưa check-in. Hủy giải phóng ghế, hết hạn payment session đang pending và yêu cầu Idempotency-Key.

### Quản lý rạp (Issue #63)

Các đường dẫn dưới đây dùng prefix `/api/v1`. Mọi thao tác trên `/admin/cinemas` yêu cầu Bearer token của admin. Thiếu token trả `401`. Customer, staff và manager nhận `403`, kể cả khi truy cập rạp được phân công.

| Thao tác | Kết quả |
| --- | --- |
| `GET /admin/cinemas?page=1&pageSize=20` | `200` với `data` gồm cả rạp ngừng hoạt động và `pagination` gồm `page`, `pageSize`, `total`. Tối đa 100 rạp mỗi trang. |
| `GET /admin/cinemas/{cinemaId}` | `200` với một `AdminCinema`. |
| `POST /admin/cinemas` | `201` với `AdminCinema` vừa tạo. Mặc định `isActive=true`. |
| `PATCH /admin/cinemas/{cinemaId}` | `200` với `AdminCinema` sau cập nhật. Gửi ít nhất một trường. Dùng `{"isActive":true}` để kích hoạt lại. |
| `DELETE /admin/cinemas/{cinemaId}` | Vô hiệu hóa và trả `204` không có body, kể cả khi rạp đã ngừng hoạt động. |

`AdminCinema` gồm `id`, `name`, `address`, `city`, `phone`, `email`, `isActive` và `roomCount`. Chỉ đọc `id` và `roomCount`. Tổng số phòng bao gồm cả phòng ngừng hoạt động. Khi tạo rạp, bắt buộc nhập tên, địa chỉ và thành phố, tối đa lần lượt 150, 300 và 100 ký tự sau khi trim. Số điện thoại gồm 9–15 chữ số, có thể bắt đầu bằng `+`. Email tối đa 254 ký tự. Hai trường liên hệ có thể bỏ qua hoặc gửi `null` để xóa. UUID sai trả `400`, rạp không tồn tại trả `404`, body không hợp lệ trả `422` kèm `error.details`.

`DELETE` và `PATCH {"isActive":false}` trả `409 RESOURCE_IN_USE` nếu có suất `on_sale` hoặc `started`, booking `held` hoặc `pending_payment` còn hạn, hoặc booking `confirmed` cho suất chưa kết thúc. Khi gặp lỗi, mọi trường đều giữ nguyên. Phòng, suất nháp, suất đã hủy và lịch sử vé đã xem không tự chặn thao tác.

Danh sách công khai `GET /cinemas` chỉ trả rạp hoạt động với `id`, `name`, `address`, `city`. Rạp ngừng hoạt động bị ẩn khỏi danh sách combo, suất và phim theo lịch chiếu. Xem sơ đồ ghế hoặc giữ chỗ mới tại rạp này trả `404 NOT_FOUND`. Tạo, chỉnh lịch hoặc mở bán suất trả `409 CINEMA_INACTIVE`. Kích hoạt lại rạp giữ nguyên trạng thái riêng của từng phòng và suất chiếu.

## Core ↔ payment service

SPA chỉ gọi core; service payment không public cho browser. Service sở hữu DB payment riêng, không đọc/ghi DB core. Prefix nội bộ `/internal/v1`.

- POST `/internal/v1/payment-sessions`: request `{ id, bookingId, amount, currency: "VND", expiresAt }`, Idempotency-Key; 201 `{ id, bookingId, status: "pending", amount, currency, expiresAt }`. Core tạo UUID `id` trước để giữ khóa ngoại nhất quán khi callback về.
- Request core→payment dùng `X-API-Key` so sánh constant-time **và** Bearer service JWT Ed25519 (`iss=core-api`, `aud=payment`, `scope=payments:write/read`, exp 60 giây). Secret/keypair riêng môi trường, allowlist thuật toán. Timeout 5 giây, tối đa 2 retry exponential backoff cùng idempotency key với lỗi mạng/5xx.
- Payment callback POST Core `/api/v1/internal/v1/payments/webhook`: `{ eventId, paymentSessionId, bookingId, status, amount, currency, occurredAt }`. Headers `X-Event-Id`, `X-Timestamp` (Unix giây), `X-Signature` HMAC-SHA256 hex của `${timestamp}.${rawBody}`; verify raw bytes constant-time, eventId khớp body, lệch tối đa 5 phút. 401 sai signature/time, 409 nội dung lệch booking/amount, 204 event đã xử lý hoặc được xử lý thành công.
- Core lưu eventId unique, kiểm tra amount/currency/expiry và booking state trước transaction confirm + tạo đúng một vé mỗi ghế + ghi notification outbox. Callback retry cùng eventId trả 204; payload khác dùng lại eventId trả 409. Booking hủy/hết hạn không được confirm bởi late-success.
- Payment Service khởi tạo checkout bằng SePay Sandbox và trả checkout fields cho Core API để frontend thực hiện thanh toán. `SEPAY_SUCCESS_URL` cấu hình URL chuyển hướng sau checkout; redirect chỉ phục vụ trải nghiệm người dùng, không xác nhận thanh toán.
- SePay gửi IPN đến Payment Service. Service xác minh header `X-Secret-Key` trước khi xử lý payload. Chỉ xử lý notification có `notification_type = ORDER_PAID`, `order_status = CAPTURED`, `transaction_status = APPROVED`, `transaction_type = PAYMENT` và currency `VND`.
- Payment Service đối chiếu `order_invoice_number`, số tiền đơn hàng và số tiền giao dịch với payment session tương ứng. Transaction identifier được lấy từ `transaction.transaction_id` hoặc `transaction.id`, lưu tại `sepay_transaction_id` để chống xử lý trùng. Giao dịch không hợp lệ, sai số tiền, session hết hạn hoặc đã ở trạng thái cuối sẽ không được xác nhận.
- IPN hợp lệ cập nhật payment session thành `succeeded` và tạo event trong webhook outbox để gửi callback về Core API. IPN trùng transaction đã xử lý cho cùng session được nhận diện là duplicate, không tạo event thanh toán mới.

### Ví dụ request/response của Payment Service

#### 1. Tạo phiên thanh toán

Request:

```http
POST /internal/v1/payment-sessions
Content-Type: application/json
X-API-Key: <service-api-key>
Authorization: Bearer <service-jwt>
Idempotency-Key: 8b04a1bc-af8f-4f20-86c4-542c4f910001
```

```json
{
  "id": "8b04a1bc-af8f-4f20-86c4-542c4f910003",
  "bookingId": "8b04a1bc-af8f-4f20-86c4-542c4f910002",
  "amount": 150000,
  "currency": "VND",
  "expiresAt": "2026-12-20T12:05:00Z"
}
```

Response `201 Created`:

```json
{
  "id": "8b04a1bc-af8f-4f20-86c4-542c4f910003",
  "bookingId": "8b04a1bc-af8f-4f20-86c4-542c4f910002",
  "status": "pending",
  "amount": 150000,
  "currency": "VND",
  "expiresAt": "2026-12-20T12:05:00Z"
}
```

#### 2. Ví dụ webhook thanh toán gửi về Core API

Payment Service gửi request đến Core API:

```http
POST /api/v1/internal/v1/payments/webhook
Content-Type: application/json
X-Event-Id: event-payment-001
X-Timestamp: 1797768060
X-Signature: <hmac-sha256-signature>
```

Request body:

```json
{
  "eventId": "event-payment-001",
  "paymentSessionId": "8b04a1bc-af8f-4f20-86c4-542c4f910003",
  "bookingId": "8b04a1bc-af8f-4f20-86c4-542c4f910002",
  "status": "succeeded",
  "amount": 150000,
  "currency": "VND",
  "occurredAt": "2026-12-20T12:01:00Z"
}
```

Core API trả về `204 No Content` khi sự kiện được xử lý thành công hoặc đã được xử lý trước đó.

#### 3. Các trường hợp lỗi của Payment Service

| HTTP | Error code | Ý nghĩa |
| --- | --- | --- |
| 400 | INVALID_REQUEST | Request không đúng định dạng |
| 401 | INVALID_SERVICE_CREDENTIALS | Thông tin xác thực service không hợp lệ |
| 404 | PAYMENT_SESSION_NOT_FOUND | Không tìm thấy phiên thanh toán |
| 409 | IDEMPOTENCY_CONFLICT | Trùng Idempotency-Key nhưng payload khác |
| 409 | PAYMENT_SESSION_FINAL | Phiên thanh toán đã ở trạng thái cuối |
| 422 | PAYMENT_SESSION_EXPIRED | Thời hạn phiên không ở tương lai |
| 500 | INTERNAL_ERROR | Lỗi nội bộ service |
| 503 | PAYMENT_UNAVAILABLE | Payment Service tạm thời không khả dụng |

Ví dụ response lỗi:

```json
{
  "error": {
    "code": "PAYMENT_SESSION_EXPIRED",
    "message": "Phiên thanh toán đã hết hạn."
  },
  "requestId": "req-payment-001"
}
```

#### 4. Quy định timeout và retry

- Timeout cho mỗi request từ Core API đến Payment Service là 5 giây.
- Tối đa 2 lần retry sau lần gọi đầu tiên.
- Chỉ retry khi xảy ra lỗi mạng hoặc HTTP 5xx.
- Sử dụng exponential backoff giữa các lần retry.
- Các lần retry phải sử dụng cùng `Idempotency-Key` và payload ban đầu.
- Không retry các lỗi HTTP 4xx, đặc biệt là lỗi validation và idempotency conflict.
- Tổng thời gian xử lý phải có giới hạn, không được retry vô hạn.
- Nếu không xác định được kết quả thanh toán cuối cùng, Core API có thể truy vấn lại payment session để đối soát trạng thái.
- Đối với webhook gửi từ Payment Service về Core API, phải sử dụng lại cùng `eventId` khi retry để tránh xử lý thanh toán trùng lặp.

## Core ↔ notification service

- POST `/internal/v1/notifications`: `{ eventId, template: "booking-confirmed" | "verify-email" | "reset-password", recipientEmail, data }`. `data` theo template: booking `{ bookingId, bookingCode, tickets }`; email auth `{ actionUrl, expiresAt }`. Không nhận template HTML tùy ý từ client.
- 202 `{ id, status: "queued" }`; GET `/internal/v1/notifications/{id}` → `{ id, status: "queued" | "sent" | "failed", sentAt }`. Status/error chỉ gửi core; không lộ recipient trong public response.
- `X-API-Key` + service JWT Ed25519 `aud=notification`, scope `notifications:write/read`, exp 60s. EventId/Idempotency-Key deduplicate ≥24h. Timeout 5s, tối đa 2 retry mạng/5xx cùng key; core outbox tiếp tục retry có giới hạn, lưu trạng thái cần xử lý khi hết retry.
- Nodemailer/qrcode + Mailpit cho demo. Escape dữ liệu trong email; actionUrl chỉ dùng origin cấu hình, không nhận URL từ browser. Không ghi token xác thực vào log. Notification failure không rollback booking đã confirmed; Core outbox và notification queue đều retry theo exponential backoff.

### Ví dụ request/response của Notification Service

#### 1. Tạo thông báo

Request:

```http
POST /internal/v1/notifications
Content-Type: application/json
X-API-Key: <service-api-key>
Authorization: Bearer <service-jwt>
Idempotency-Key: 8b04a1bc-af8f-4f20-86c4-542c4f910005
```

```json
{
  "eventId": "event-booking-001",
  "template": "booking-confirmed",
  "recipientEmail": "customer@example.com",
  "data": {
    "bookingId": "8b04a1bc-af8f-4f20-86c4-542c4f910002",
    "bookingCode": "CNM8A24B",
    "tickets": [
      {
        "movieTitle": "Demo Movie",
        "cinemaName": "Cinema Demo",
        "showtime": "2026-12-20T12:00:00Z",
        "seat": "A5"
      }
    ]
  }
}
```

Response `202 Accepted`:

```json
{
  "id": "notification-001",
  "status": "queued"
}
```

`202 Accepted` có nghĩa là thông báo đã được tiếp nhận để xử lý bất đồng bộ, không đồng nghĩa email đã gửi thành công.

#### 2. Truy vấn trạng thái thông báo

Request:

```http
GET /internal/v1/notifications/notification-001
```

Response `200 OK`:

```json
{
  "id": "notification-001",
  "status": "sent",
  "sentAt": "2026-12-20T12:02:00Z"
}
```

Các trạng thái có thể có:

- `queued`: Thông báo đang chờ xử lý.
- `sent`: Thông báo đã được gửi thành công.
- `failed`: Gửi thông báo thất bại sau khi thực hiện retry theo chính sách.

Trường `sentAt` có giá trị `null` khi thông báo chưa được gửi thành công.

#### 3. Ví dụ dữ liệu theo template

Đối với template `verify-email`:

```json
{
  "eventId": "event-verify-001",
  "template": "verify-email",
  "recipientEmail": "customer@example.com",
  "data": {
    "actionUrl": "https://example.com/verify?token=demo-token",
    "expiresAt": "2026-12-20T13:00:00Z"
  }
}
```

Đối với template `reset-password` cũng sử dụng cấu trúc `data` gồm `actionUrl` và `expiresAt`.

Service chỉ chấp nhận các template được định nghĩa trước, không nhận nội dung HTML tùy ý từ client.

#### 4. Các trường hợp lỗi của Notification Service

| HTTP | Error code | Ý nghĩa |
| --- | --- | --- |
| 400 | INVALID_REQUEST | Request không đúng định dạng |
| 401 | INVALID_SERVICE_CREDENTIALS | Thông tin xác thực service không hợp lệ |
| 404 | NOTIFICATION_NOT_FOUND | Không tìm thấy thông báo |
| 409 | IDEMPOTENCY_CONFLICT | Trùng Idempotency-Key nhưng payload khác |
| 422 | INVALID_TEMPLATE | Template thông báo không được hỗ trợ |
| 422 | INVALID_TEMPLATE_DATA | Dữ liệu truyền vào template không hợp lệ |
| 429 | RATE_LIMITED | Vượt quá giới hạn request |
| 500 | INTERNAL_ERROR | Lỗi nội bộ service |
| 503 | DELIVERY_UNAVAILABLE | Notification Service tạm thời không khả dụng |

Ví dụ response lỗi:

```json
{
  "error": {
    "code": "INVALID_TEMPLATE",
    "message": "Template thông báo không được hỗ trợ."
  },
  "requestId": "req-notification-001"
}
```

Các request có cùng `eventId` và cùng payload phải được nhận diện để tránh gửi thông báo trùng lặp. Nếu cùng Idempotency-Key nhưng payload khác, service trả về HTTP 409.

#### 5. Quy định timeout và retry

- Timeout cho mỗi request từ Core API đến Notification Service là 5 giây.
- Tối đa 2 lần retry sau lần gọi đầu tiên.
- Chỉ retry khi xảy ra lỗi mạng hoặc HTTP 5xx.
- Sử dụng exponential backoff giữa các lần retry.
- Các lần retry phải sử dụng cùng `eventId`, `Idempotency-Key` và payload ban đầu.
- Không retry các lỗi HTTP 4xx và idempotency conflict.
- Tổng thời gian xử lý phải có giới hạn, không được retry vô hạn.
- Việc gửi thông báo được thực hiện bất đồng bộ. Core API sử dụng notification ID để truy vấn trạng thái khi cần thiết.
- Gửi thông báo thất bại không được làm rollback booking đã xác nhận.
- Core API cần giữ lại các sự kiện thất bại trong outbox để retry có giới hạn và đối soát sau đó.

## Quy trình đổi contract

1. Thay đổi payload cập nhật OpenAPI và ví dụ trong cùng PR, chạy `npm run contract:lint`.
2. Backend cập nhật schema, migration, test quyền và callers trước merge.
3. S2S contracts hiện được mô tả ở tài liệu này; endpoint callback Core được mô tả trong OpenAPI.
4. Breaking change cập nhật version và caller trước merge.
