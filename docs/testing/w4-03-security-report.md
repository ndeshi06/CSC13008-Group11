# W4-03 security and authorization test report

Ngày chạy: 2026-12-19. Kết quả áp dụng cho thay đổi Auth/Operations hiện tại trên branch `feat/w4-03-account-operations`.

## Kết quả tự động

| Kiểm tra | Kết quả |
| --- | --- |
| `npm run lint` | Đạt, tất cả workspace |
| `npm run contract:lint` | Đạt, 3 OpenAPI documents |
| `npm run build --workspace @cinema/web` | Đạt; entry chính 131.19 KB gzip |
| `npm run test:web` | Đạt, 25/25 tests trong 3 files |
| `npm run test:api` | Đạt, 130/130 Vitest tests; statements 62.56%, branches 50.67%, functions 69.25%, lines 67.85% |
| Node tests được gọi trong `npm run test:api` | Đạt, 6/6 tests (seat rules, health và payment expiry webhook schema) |
| PostgreSQL integration (`database.test.js`) | Chưa chạy trên mã hiện tại: thiếu `TEST_DATABASE_URL`. Lần gần nhất 47/47 đạt ngày 2026-12-18 trên trạng thái trước thay đổi booking operations. |
| Playwright E2E (`npm run test:e2e`) | Đạt, 57/57 |
| `docker compose config --quiet` | Đạt sau thay đổi lần này. |

Coverage statements của `services/api` đạt 62.56%, vượt ngưỡng tối thiểu 60% trong hướng dẫn repository. Coverage được đo bởi Vitest; PostgreSQL integration chạy riêng. Lệnh `npm run test:db` đã được thử nhưng dừng trước khi chạy test vì môi trường không có `TEST_DATABASE_URL`; không có database production nào được truy cập.

## Ma trận bảo mật và quyền

| Khu vực | Bằng chứng trong test | Phạm vi đã kiểm tra |
| --- | --- | --- |
| Access/refresh token | `auth-security.test.js`, `auth-service.test.js`, `auth-routes.test.js` | Claims/expiry và chữ ký access token; refresh rotation, reuse/revoke family, logout; cookie `HttpOnly`, `Secure`, `SameSite=Strict`; Origin và CORS credentials cho login |
| Đăng ký và xác thực email | `auth-routes.test.js`, `auth-service.test.js`, `database.test.js` | Đăng ký chỉ nhận email; không lưu password hash trước email verification; A đăng ký, B đăng ký lại, A đăng ký lần nữa; chỉ liên kết mới nhất xác thực được; B tự đặt mật khẩu bằng setup token một lần có hạn; A không đăng nhập bằng mật khẩu A |
| Migration và password recovery | `database.test.js`, `auth-service.test.js`, `auth-routes.test.js` | Rollback rồi áp dụng lại migration 006; xác nhận hai constraint được tạo lại; khôi phục tài khoản dở dang yêu cầu và lưu tên chủ email cùng mật khẩu mới |
| Middleware và role | `auth-middleware.test.js`, `management-routes.test.js`, `database.test.js` | Anonymous bị chặn; role không đủ quyền bị từ chối; manager/staff bị giới hạn cinema scope |
| Booking ownership | `booking-ownership.test.js`, `booking-routes.test.js`, `database.test.js` | Người khác không đọc/sửa booking qua ID; account booking không phát guest token; guest token hết hạn chỉ còn tra cứu bằng booking code/email |
| Booking operations | `operations-coverage.test.js`, `routes.spec.js` | Admin/manager list và xem chi tiết booking; manager ngoài cinema nhận 404; customer không dùng được management route; admin/manager hủy hold/payment pending còn hạn hoặc booking confirmed cách giờ chiếu ít nhất 60 phút nếu chưa check-in; Idempotency-Key, giải phóng ghế, hết hạn payment pending; checked-in booking trả 409 |
| Showtime room scope | `operations-coverage.test.js`, `routes.spec.js` | Danh sách phòng để lập lịch được phân trang; manager chỉ thấy phòng trong cinema được gán và yêu cầu cinema ngoài scope trả 404; form lập lịch dùng lựa chọn cinema/phòng theo scope |
| Admin catalog and seat layout | `routes.spec.js` | Điều hướng thể loại; form có trường có cấu trúc cho phim/thể loại, phòng, giá, combo và người dùng; tạo thể loại và sơ đồ ghế theo dãy không nhập JSON thủ công |
| Service-to-service | `internal-service-auth.test.js` | API key/token service, audience/scope/expiry và chữ ký sai hoặc token hết hạn |
| Payment webhook | `payment-webhook.test.js`, `payment-service.test.js`, `database.test.js` | HMAC/timestamp/payload validation; event hết hạn tuân theo Core schema; callback idempotent; payment đến muộn sau hủy suất không tạo vé |
| Đồng bộ hủy suất/thanh toán | `database.test.js` | PostgreSQL chạy webhook và hủy suất đồng thời; hủy bị từ chối khi booking đang hoạt động hoặc đã xác nhận; webhook sau hủy hết hạn booking và nhả ghế |
| Vé/check-in | `ticket-security.test.js`, `database.test.js` | Mỗi ghế có vé; QR được ký/xác minh; check-in lặp không tạo lượt check-in mới |
| Frontend identity/cache | `seat-booking.test.js`, `routes.spec.js` | Đổi user trong cùng tab xóa booking state và private query cache; query key tài khoản/workspace có user và cinema scope |
| Thanh toán và combo frontend | `booking-seats.spec.js` | Combo được truy vấn theo cinema của suất; sau lỗi 503, retry giữ nguyên idempotency key |

Các bài test API phía trên có cả test database mock và PostgreSQL integration. Phần concurrency, constraint, transaction, ownership guest/account và webhook từng được chạy trên PostgreSQL local schema tạm trong lượt 2026-12-18; phần thay đổi Auth/Operations ngày 2026-12-19 chưa có lượt PostgreSQL integration mới. Report không bao gồm kiểm thử tải hoặc đánh giá thủ công ngoài các hạng mục trên.

## Chạy lại database integration

Tạo PostgreSQL 17 database local dành cho test, cấu hình `TEST_DATABASE_URL`, rồi chạy:

```bash
npm run test:db
```

Test tự tạo schema riêng trong database đó và xóa schema sau khi hoàn tất. Không trỏ biến này tới production.
