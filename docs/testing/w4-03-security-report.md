# W4-03 security and authorization test report

Ngày chạy: 2026-12-18. Kết quả áp dụng cho mã nguồn trong workspace tại thời điểm chạy.

## Kết quả tự động

| Kiểm tra | Kết quả |
| --- | --- |
| `npm run lint` | Đạt, tất cả workspace |
| `npm run contract:lint` | Đạt, 3 OpenAPI documents |
| `npm run build --workspace @cinema/web` | Đạt; entry chính 130.20 KB gzip |
| `npm run test:web` | Đạt, 2/2 tests |
| `npm run test:api` | Đạt, 85/85 Vitest tests; coverage statements 34.51%, lines 37.64% |
| Phần Node tests được gọi trong `npm run test:api` | Đạt, 5/5 tests (seat rules và health của Payment/Notification) |
| `docker compose config --quiet` | Đạt với giá trị mật khẩu demo tạm thời |
| `npm run test:db` | Chưa chạy: môi trường không có `TEST_DATABASE_URL` trỏ tới PostgreSQL test riêng |

Coverage của `services/api` hiện dưới ngưỡng 60% trong hướng dẫn repository. Không coi đây là đạt tiêu chí coverage; cần bổ sung test và chạy lại để đóng mục này.

## Ma trận bảo mật và quyền

| Khu vực | Bằng chứng trong test | Phạm vi đã kiểm tra |
| --- | --- | --- |
| Access/refresh token | `auth-security.test.js`, `auth-service.test.js`, `auth-routes.test.js` | Claims/expiry và chữ ký access token; refresh rotation, reuse/revoke family, logout; cookie có `HttpOnly`, `Secure`, `SameSite=Strict` và kiểm tra Origin |
| Middleware và role | `auth-middleware.test.js`, `management-routes.test.js` | Anonymous bị chặn; role không đủ quyền bị từ chối; manager/staff giới hạn cinema scope |
| Booking ownership | `booking-ownership.test.js`, `booking-routes.test.js` | Booking khác chủ không bị đọc/sửa qua ID; guest lookup token giới hạn cho booking tương ứng |
| Service-to-service | `internal-service-auth.test.js` | API key/token service, audience/scope/expiry và chữ ký sai hoặc token hết hạn |
| Payment webhook | `payment-webhook.test.js` | HMAC/timestamp/payload validation, xác nhận idempotent và nhánh payment thất bại/hết hạn/đến muộn |
| Vé/check-in | `ticket-security.test.js` | QR được ký/xác minh; check-in lặp không tạo lượt check-in mới |
| Notification | `notification-delivery.test.js` | Xác thực service, payload template và idempotency khi nhận notification |
| Transaction với PostgreSQL | `database.test.js` | Có kịch bản kiểm tra migration, callback thanh toán, ticket mỗi ghế và webhook lặp; **chưa thực thi** trong lượt này do thiếu PostgreSQL test URL |

Các bài test API phía trên là test tích hợp với database được mock, không thay thế bài test transaction/constraint trên PostgreSQL. Có test `429` cho login, forgot-password, booking lookup, hold và check-in; body vượt giới hạn trả `413`. Chưa kiểm tra cạnh tranh giữ ghế trên PostgreSQL hay toàn bộ ma trận 400/401/403/404/409/422 cho từng endpoint.

## Chạy lại database integration

Tạo PostgreSQL 17 database riêng cho test, không dùng database demo hoặc production, rồi chạy:

```bash
TEST_DATABASE_URL=postgresql://USER:PASSWORD@127.0.0.1:5432/cinema_core_test npm run test:db
```

Test dùng schema riêng và dọn schema sau khi chạy. Ghi lại kết quả database/transaction trong báo cáo này sau khi có môi trường phù hợp.
