# W4-05 — Báo cáo kiểm thử tích hợp và regression

**Ngày cập nhật:** 2026-12-22 (Asia/Ho_Chi_Minh)
**Base branch:** `origin/main`
**Môi trường:** Local test environment, PostgreSQL và Docker Compose integration stack.

## 1. Mục tiêu

Kiểm thử tích hợp và regression cho các luồng booking, payment, notification, management, authentication, authorization và Staff check-in.

Các kiểm thử được phân biệt thành:
- Automated unit/API/database tests.
- Automated Playwright E2E với real API và PostgreSQL.
- Automated real-service E2E trên Docker Compose.
- Manual real-service verification.

## 2. Kết quả kiểm thử tự động

| Bộ kiểm thử | Kết quả |
|---|---:|
| Core API — Vitest | 141/141 |
| Node service/API tests | 19/19 |
| Frontend tests | 6/6 |
| PostgreSQL integration | 47/47 |
| Playwright UI regression | 74/74 |
| Admin/Manager real API + PostgreSQL E2E | 12/12 |
| Booking + Staff check-in real API + PostgreSQL E2E | 6/6 |
| Payment + Notification real-service Compose E2E | 9/9 |
| Workspace lint | PASS |

Core API coverage từ lượt chạy Vitest mới nhất:

- Statements: 63.44%.
- Branches: 52.06%.
- Functions: 69.47%.
- Lines: 68.49%.

Các tỷ lệ coverage trên chỉ áp dụng cho Core API Vitest run, không đại diện cho coverage toàn dự án.

Integration E2E gồm 18 tests trong một lượt chạy:

- Admin/Manager real API + PostgreSQL: 12 tests.
- Booking và Staff check-in real API + PostgreSQL: 6 tests, gồm 3 booking tests và 3 Staff check-in tests.

Kết quả 18/18 là kết quả của toàn bộ lệnh `npm.cmd run test:e2e:integration`. Các nhóm trên là phân chia phạm vi kiểm thử, không phải những bộ test độc lập để cộng thêm vào tổng.

Các kết quả của những suite khác được ghi nhận từ các lượt chạy tương ứng, không phải một lần chạy full-suite duy nhất.

## 3. Phạm vi kiểm thử chi tiết

### 3.1 Core API, PostgreSQL và frontend

- Core API: 141 Vitest tests trên 13 files.
- Node service/API tests: 19 tests.
- Frontend: 6 tests.
- PostgreSQL integration: 47 tests, bao gồm migration, constraints, authentication, booking hold, concurrency và rollback.
- UI regression: 74 Playwright tests.

### 3.2 Admin / Manager management E2E

**Kết quả: 12/12 PASS.**

Kiểm thử bằng Playwright với real Core API và PostgreSQL.

Phạm vi:
- Admin tạo và cập nhật cinema.
- Admin tạo và cập nhật movie.
- Admin tạo và cập nhật room.
- Admin tạo và cập nhật showtime.
- Xác minh dữ liệu được lưu trong PostgreSQL và phản ánh qua các API request tiếp theo.
- Manager truy cập các chức năng quản lý showtime được phép.
- Manager không thể truy cập các chức năng Admin-only.
- Manager không thể quản lý showtime ngoài cinema được phân công.
- Kiểm tra unauthenticated request và invalid token.
- Kiểm tra quyền của Admin, Manager và Staff.

### 3.3 Booking và Staff check-in E2E

**Kết quả: 6/6 PASS.**

Kiểm thử booking và Staff UI với real Core API và PostgreSQL.

Phạm vi:
- Các scenario booking được kiểm tra thông qua real API và PostgreSQL.
- Staff check-in ticket hợp lệ.
- Ticket đã check-in không thể sử dụng lại.
- QR payload không hợp lệ bị từ chối.
- Ticket thuộc booking hết hạn bị từ chối.
- Kiểm tra `checked_in_at` và `checked_in_by` trong PostgreSQL.
- Các lần check-in bị từ chối không làm thay đổi trạng thái check-in của ticket.

Nhóm này gồm 3 booking tests và 3 Staff check-in tests trong lần chạy Integration E2E tổng hợp 18/18.

### 3.4 Payment + Notification real-service E2E

**Kết quả: 9/9 PASS.**

Chạy trên Docker Compose integration stack với Core API, Payment Service, Notification Service, PostgreSQL và Mailpit thật.

| Scenario | Kết quả |
|---|---:|
| Failed payment không phát hành ticket | PASS |
| Successful payment, idempotency và QR email | PASS |
| Signed webhook idempotency và changed-payload replay rejection | PASS |
| Payment Service recovery không tạo payment/ticket trùng | PASS |
| Notification Service recovery không tạo ticket trùng và gửi một email | PASS |
| Invalid webhook signature | PASS |
| Expired webhook timestamp | PASS |
| Conflicting event sau khi payment state thay đổi | PASS |
| Retry webhook sau lần xử lý Core API thất bại ban đầu | PASS |

Các assertion quan trọng:
- Invalid signature và expired timestamp bị từ chối với HTTP 401.
- Reuse event ID với payload thay đổi bị từ chối bằng HTTP 409 `EVENT_ID_CONFLICT`.
- Webhook retry sau lỗi xử lý ban đầu được xử lý thành công.
- Payment và notification recovery không phát hành ticket trùng.
- Notification delivery được xác minh qua Mailpit.

## 4. Manual real-service verification

Ngày thực hiện: 2026-12-21.

Một luồng booking/payment thành công được kiểm tra thủ công trên Docker Compose với service thật:

1. Tạo booking và giữ ghế.
2. Cập nhật thông tin liên hệ.
3. Tạo payment session.
4. Mô phỏng thanh toán thành công.
5. Xác minh booking chuyển sang `confirmed`.
6. Lấy ticket đã phát hành.
7. Kiểm tra email xác nhận trong Mailpit.
8. Xác minh QR inline trong email qua Content-ID.

**Kết quả: PASS.**

Đây là bằng chứng manual verification, không được cộng vào automated test totals.

## 5. Các vấn đề phát hiện và xử lý

- PostgreSQL test fixture trùng email với manager demo: thay email fixture và chạy lại thành công.
- Playwright polling assertion có race condition: chuyển sang `expect.poll`.
- Integration test bị xung đột port/origin: bổ sung cấu hình port và allowed origin.
- Webhook test có thể chạy nhầm Compose project: cố định project `csc13008-w405-integration`.
- Real-service test gặp HTTP 429 do booking hold rate limit: bổ sung `BOOKING_HOLD_RATE_LIMIT`. Mặc định ứng dụng và Compose vẫn sử dụng giới hạn 10; lệnh Compose integration được cấu hình rõ `BOOKING_HOLD_RATE_LIMIT=100`.
- Điều chỉnh assertion ticket-list để kiểm tra đúng response `data` array.

## 6. Giới hạn kiểm thử

- Các kết quả chỉ xác nhận những scenario được liệt kê trong báo cáo.
- Không khẳng định mọi tình huống concurrency, duplicate delivery hoặc replay đều đã được kiểm thử.
- Admin/Manager và Staff đã có real API + PostgreSQL E2E cho các scenario nêu trên; điều này không đồng nghĩa mọi edge case của management và check-in đều đã được bao phủ.
- Payment/Notification recovery và webhook retry đã được kiểm thử trong các scenario cụ thể; không chứng minh mọi dạng service failure đều được xử lý.
- Email rendering và tiếng Việt trên email client thực tế chưa được kiểm tra độc lập.
- Không sử dụng production database hoặc email khách hàng thật.
- Kết quả 18/18 là kết quả của toàn bộ lệnh `npm.cmd run test:e2e:integration`, không phải tổng của các bộ kiểm thử độc lập.

## 7. Kết luận

Các automated test được ghi nhận đều PASS trong những lượt chạy tương ứng.

W4-05 đã bổ sung bằng chứng kiểm thử cho:
- Core API, PostgreSQL và frontend regression.
- Admin/Manager management với real API và PostgreSQL.
- Booking và Staff check-in với real API và PostgreSQL.
- Payment, Notification, webhook replay, retry và service recovery trên Docker Compose thật.

Manual verification được báo cáo riêng biệt với automated tests.

Kết quả xác nhận các phạm vi đã kiểm thử đạt yêu cầu, nhưng không được hiểu là toàn bộ hệ thống đã được kiểm thử đầy đủ trong mọi tình huống.
