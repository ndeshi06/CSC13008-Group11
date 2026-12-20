# W4-05 — Báo cáo kiểm thử tích hợp và regression

**Ngày chạy:** 2026-12-20 (Asia/Ho_Chi_Minh). **Base branch:** `origin/main`. **Môi trường:** Docker Compose local; PostgreSQL test được cô lập theo schema tạm và tự xóa sau mỗi lượt.

## Kết quả

Các bộ test đang có đã được chạy. Những test Core API/PostgreSQL, E2E UI và lint đều pass sau khi sửa hai fixture/assertion test. Không phát hiện lỗi Critical hoặc High trong phạm vi đã chạy.

| Bộ kiểm thử | Kết quả | Bằng chứng |
| --- | --- | --- |
| Core API Vitest/Supertest | **130/130**, 12 files | `npm run test:api` |
| API statement coverage | **62,56%** (lines 67,85%) | Vượt mục tiêu 60% của `services/api` |
| Node suites gọi kèm test:api | **6/6** | seat rules, Payment Service expiry event, health Payment/Notification |
| Frontend tests | **6/6** | `npm run test:web` |
| PostgreSQL integration | **47/47** | migration, constraint, auth, booking hold, concurrency, rollback, API routes |
| Core API + PostgreSQL Playwright E2E | **3/3** | tìm phim → suất chiếu → giữ ghế; tranh chấp 409; lựa chọn ghế sai 422 |
| Playwright UI regression | **74/74** | `E2E_PORT=5177 npm run test:e2e` |
| Lint toàn workspace | **Pass** | `npm run lint` |

`docker compose ps -a` cho thấy web, Core API, Payment Service, Notification Service, ba PostgreSQL và Mailpit ở trạng thái healthy; `core-db-init` hoàn tất với exit code 0.

## Phạm vi được xác minh

- **Tìm kiếm, lịch chiếu và giữ ghế:** E2E dùng Core API thật và PostgreSQL thật. Booking/ghế được kiểm tra trực tiếp trong schema test; hai khách cùng tranh một ghế chỉ một lượt giữ thành công.
- **Lỗi ghế:** E2E xác minh `409 SEAT_UNAVAILABLE` và `422 INVALID_SEAT_SELECTION`; test PostgreSQL còn kiểm tra rollback và giữ ghế đồng thời.
- **Thanh toán:** API tests xác minh chữ ký, timestamp, callback thành công/thất bại, sự kiện trùng lặp và cập nhật trạng thái booking bằng DB mock. UI E2E kiểm tra retry và timeout bằng API mock. Payment Service có test hết hạn phiên và schema webhook.
- **Thông báo:** API outbox tests xác minh payload/dedup/retry bằng fetch và DB mock; test service xác minh health endpoint.
- **Auth/role/quản trị/check-in:** các suite API/UI hiện có kiểm tra validation, JWT/refresh, scope, operations và check-in; phần lớn dùng DB/API mock. PostgreSQL integration xác minh một số đường auth và scope thực.

## Khoảng trống còn lại

Các service đều healthy và lệnh kiểm thử hiện có đều chạy được, nhưng repository **chưa có E2E tự động chạy xuyên Core API → Payment Service → webhook → Notification Service/Mailpit**. Vì vậy email xác nhận có QR và trạng thái booking sau payment chưa được xác nhận bằng một luồng dịch vụ thật; các kiểm tra hiện tại cho các phần này là mock/unit/integration ở ranh giới từng service. Các luồng quản trị phim/rạp/phòng/suất chiếu và check-in cũng chưa có E2E DB-backed xuyên stack.

Đây là thiếu coverage trong bộ test, không phải lệnh bị chặn bởi môi trường. Không ghi các luồng trên là pass. Nếu nghiệm thu cần bằng chứng thực tế ngoài bộ test hiện có, các hạng mục cần chạy thủ công/ngoài suite là: payment success/failure qua Payment Service và webhook; webhook gửi lặp; email/QR tới Mailpit và retry/timeout; tạo dữ liệu quản trị và check-in với role thực.

## Lỗi phát hiện và xử lý

| Mức độ | Phát hiện | Kết quả |
| --- | --- | --- |
| Low — test fixture | PostgreSQL test chèn `manager@example.test` trùng tài khoản demo do seed tạo. | Đổi fixture sang địa chỉ riêng; lần chạy lại pass 47/47. Không phải lỗi nghiệp vụ. |
| Low — test ổn định | Assertion polling đọc counter ngay sau virtual clock; một lượt chạy full suite fail 1/69, chạy riêng pass. | Chuyển sang `expect.poll`; regression cuối trên branch base main pass 74/74. |
| Low — test wiring | E2E integration dùng cổng mặc định trùng service local và cần origin được allowlist. | Thêm cấu hình cổng API/web/proxy và thêm origin test vào API child process; lượt chạy cuối pass 3/3. |

Không còn lỗi Critical/High chưa xử lý trong các test đã chạy. Khoảng trống coverage ở trên vẫn cần được đóng trước khi coi tiêu chí “tích hợp toàn hệ thống” đã được nghiệm thu đầy đủ.

## Chạy lại

```bash
npm run test:api
npm run test:web
npm run lint
E2E_PORT=5177 npm run test:e2e
```

Với database PostgreSQL test riêng:

```bash
TEST_DATABASE_URL=postgresql://USER:PASSWORD@127.0.0.1:5432/cinema_core_test npm run test:db
INTEGRATION_API_PORT=3300 INTEGRATION_WEB_PORT=5176 \
TEST_DATABASE_URL=postgresql://USER:PASSWORD@127.0.0.1:5432/cinema_core_test \
npm run test:e2e:integration
```

Không dùng production database. Hai bộ PostgreSQL tạo schema riêng và xóa schema đó khi kết thúc.
