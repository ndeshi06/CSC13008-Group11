# W4-03 security and authorization test report

Ngày chạy: 2026-12-18. Kết quả áp dụng cho mã nguồn sau khi xử lý review PR #39.

## Kết quả tự động

| Kiểm tra | Kết quả |
| --- | --- |
| `npm run lint` | Đạt, tất cả workspace |
| `npm run contract:lint` | Đạt, 3 OpenAPI documents |
| `npm run build --workspace @cinema/web` | Đạt; entry chính 130.51 KB gzip |
| `npm run test:web` | Đạt, 2/2 test files |
| `npm run test:api` | Đạt, 123/123 Vitest tests; statements 61.45%, branches 49.60%, functions 68.58%, lines 66.75% |
| Node tests được gọi trong `npm run test:api` | Đạt, 6/6 tests (seat rules, health và payment expiry webhook schema) |
| PostgreSQL integration (`database.test.js`) | Đạt, 47/47 tests; chạy trên schema tạm được tạo và xóa sau test trong PostgreSQL local |
| Playwright E2E | 52/52 đạt 
| `docker compose config --quiet` | Đạt với cấu hình local |

Coverage statements của `services/api` vừa vượt ngưỡng tối thiểu 60% trong hướng dẫn repository. Coverage được đo bởi Vitest; PostgreSQL integration chạy riêng.

## Ma trận bảo mật và quyền

| Khu vực | Bằng chứng trong test | Phạm vi đã kiểm tra |
| --- | --- | --- |
| Access/refresh token | `auth-security.test.js`, `auth-service.test.js`, `auth-routes.test.js` | Claims/expiry và chữ ký access token; refresh rotation, reuse/revoke family, logout; cookie `HttpOnly`, `Secure`, `SameSite=Strict`; Origin và CORS credentials cho login |
| Đăng ký và xác thực email | `auth-routes.test.js`, `auth-service.test.js`, `database.test.js` | Đăng ký chỉ nhận email; không lưu password hash trước email verification; A đăng ký, B đăng ký lại, A đăng ký lần nữa; chỉ liên kết mới nhất xác thực được; B tự đặt mật khẩu bằng setup token một lần có hạn; A không đăng nhập bằng mật khẩu A |
| Migration và password recovery | `database.test.js`, `auth-service.test.js`, `auth-routes.test.js` | Rollback rồi áp dụng lại migration 006; xác nhận hai constraint được tạo lại; khôi phục tài khoản dở dang yêu cầu và lưu tên chủ email cùng mật khẩu mới |
| Middleware và role | `auth-middleware.test.js`, `management-routes.test.js`, `database.test.js` | Anonymous bị chặn; role không đủ quyền bị từ chối; manager/staff bị giới hạn cinema scope |
| Booking ownership | `booking-ownership.test.js`, `booking-routes.test.js`, `database.test.js` | Người khác không đọc/sửa booking qua ID; account booking không phát guest token; guest token hết hạn chỉ còn tra cứu bằng booking code/email |
| Service-to-service | `internal-service-auth.test.js` | API key/token service, audience/scope/expiry và chữ ký sai hoặc token hết hạn |
| Payment webhook | `payment-webhook.test.js`, `payment-service.test.js`, `database.test.js` | HMAC/timestamp/payload validation; event hết hạn tuân theo Core schema; callback idempotent; payment đến muộn sau hủy suất không tạo vé |
| Đồng bộ hủy suất/thanh toán | `database.test.js` | PostgreSQL chạy webhook và hủy suất đồng thời; hủy bị từ chối khi booking đang hoạt động hoặc đã xác nhận; webhook sau hủy hết hạn booking và nhả ghế |
| Vé/check-in | `ticket-security.test.js`, `database.test.js` | Mỗi ghế có vé; QR được ký/xác minh; check-in lặp không tạo lượt check-in mới |
| Frontend identity/cache | `seat-booking.test.js`, `routes.spec.js` | Đổi user trong cùng tab xóa booking state và private query cache; query key tài khoản/workspace có user và cinema scope |
| Thanh toán và combo frontend | `booking-seats.spec.js` | Combo được truy vấn theo cinema của suất; sau lỗi 503, retry giữ nguyên idempotency key |

Các bài test API phía trên có cả test database mock và PostgreSQL integration; phần concurrency, constraint, transaction, ownership guest/account và webhook được chạy trên PostgreSQL local schema tạm. Report không bao gồm kiểm thử tải hoặc đánh giá thủ công ngoài các hạng mục trên.

## Chạy lại database integration

Tạo PostgreSQL 17 database local dành cho test, cấu hình `TEST_DATABASE_URL`, rồi chạy:

```bash
npm run test:db
```

Test tự tạo schema riêng trong database đó và xóa schema sau khi hoàn tất. Không trỏ biến này tới production.
