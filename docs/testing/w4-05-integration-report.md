# W4-05 — Báo cáo kiểm thử tích hợp và regression

**Ngày kiểm thử:** 2026-12-20 đến 2026-12-21 (Asia/Ho_Chi_Minh).
**Base branch:** `origin/main`.
**Môi trường:** Docker Compose local; PostgreSQL test được cô lập theo schema riêng và tự xóa sau mỗi lượt kiểm thử.

## 1. Kết quả kiểm thử tự động

Các bộ test hiện có đã được chạy. Core API, PostgreSQL integration, E2E UI và lint đều pass sau khi xử lý các vấn đề liên quan đến test fixture, assertion và cấu hình môi trường. Không phát hiện lỗi Critical hoặc High trong phạm vi đã kiểm thử.

| Bộ kiểm thử | Kết quả | Bằng chứng |
| --- | --- | --- |
| Core API Vitest/Supertest | **130/130**, 12 files | `npm run test:api` |
| API statement coverage | **62,56%** (lines 67,85%) | Vượt mục tiêu 60% của `services/api` |
| Node suites gọi kèm test:api | **6/6** | Seat rules, Payment Service expiry event, Payment/Notification health |
| Frontend tests | **6/6** | `npm run test:web` |
| PostgreSQL integration | **47/47** | Migration, constraint, auth, booking hold, concurrency, rollback, API routes |
| Core API + PostgreSQL Playwright E2E | **3/3** | Tìm phim → suất chiếu → giữ ghế; tranh chấp 409; lựa chọn ghế sai 422 |
| Playwright UI regression | **74/74** | `E2E_PORT=5177 npm run test:e2e` |
| Payment + Notification real-service Playwright E2E | **3/3 passed, 0 failed (6.6s)** | `npm run test:e2e:compose-integration`; thanh toán thất bại, thành công + QR email và signed webhook replay |
| Lint toàn workspace | **Pass** | `npm run lint` |

`docker compose ps -a` cho thấy Web, Core API, Payment Service, Notification Service, ba PostgreSQL và Mailpit ở trạng thái healthy; `core-db-init` hoàn tất với exit code 0.

## 2. Phạm vi được xác minh bằng kiểm thử tự động

- **Tìm kiếm, lịch chiếu và giữ ghế:** Playwright E2E sử dụng Core API thật và PostgreSQL thật. Booking và ghế được kiểm tra trực tiếp trong schema test; khi hai khách cùng tranh một ghế, chỉ một lượt giữ thành công.
- **Xử lý lỗi ghế:** E2E xác minh `409 SEAT_UNAVAILABLE` và `422 INVALID_SEAT_SELECTION`. PostgreSQL integration còn kiểm tra rollback và giữ ghế đồng thời.
- **Thanh toán:** API tests xác minh chữ ký, timestamp, callback thành công/thất bại, sự kiện trùng lặp và cập nhật trạng thái booking bằng DB mock. UI E2E kiểm tra retry và timeout bằng API mock. Payment Service có test hết hạn phiên và schema webhook.
- **Thông báo:** API outbox tests xác minh payload, deduplication và retry bằng fetch/DB mock. Notification Service có test health endpoint.
- **Auth, role, quản trị và check-in:** Các suite API/UI hiện có kiểm tra validation, JWT/refresh, scope, operations và check-in. Phần lớn các kiểm tra này sử dụng DB/API mock; PostgreSQL integration xác minh một số luồng auth và scope thực tế.
- **Payment + Notification real-service E2E:** Playwright chạy **3/3 test** trên Docker Compose với Core API, Payment Service, Notification Service, PostgreSQL và Mailpit thật. Luồng thanh toán thất bại xác minh payment chuyển sang `failed`, booking giữ trạng thái `held` và không phát hành vé. Luồng thanh toán thành công xác minh idempotency, booking `confirmed`, ticket được tạo và email chứa QR inline được Mailpit tiếp nhận. Test webhook bổ sung xác minh chữ ký hợp lệ, xử lý idempotent khi gửi lại cùng event và từ chối payload thay đổi nhưng dùng cùng event ID với HTTP `409 EVENT_ID_CONFLICT`.

## 3. Manual real-service E2E verification — 2026-12-21

Ngoài các automated test phía trên, đã thực hiện một lượt kiểm thử E2E thủ công trên môi trường Docker Compose local với các service thật, không mock Payment Service hoặc Notification Service.

| Bước | Kết quả | Bằng chứng |
| --- | --- | --- |
| Tạo booking và giữ ghế A1 | **PASS** | Core API trả HTTP success; booking ở trạng thái `held`. |
| Cập nhật thông tin liên hệ | **PASS** | Core API cập nhật booking thành công. |
| Tạo payment session | **PASS** | Core API gọi Payment Service và nhận session `pending`. |
| Mô phỏng thanh toán thành công | **PASS** | Payment Service xử lý request thành công. |
| Webhook được xác thực chữ ký và xử lý thành công | **PASS** | Booking chuyển sang `confirmed` khi polling Core API. |
| Phát hành ticket | **PASS** | Core API trả về một ticket tương ứng ghế A1. |
| Notification delivery | **PASS** | Mailpit nhận email gửi tới `qa.integration@example.test`. |
| QR inline trong email | **PASS** | HTML email tham chiếu `cid:ticket-0`; Mailpit ghi nhận inline PNG có Content-ID tương ứng. |

**Luồng đã xác minh:**

`Core API → Payment Service → Signed webhook → Core API → Ticket issuance → Notification Service → SMTP → Mailpit`

Kết quả xác nhận một luồng booking và thanh toán thành công xuyên các service thật, bao gồm phát hành ticket và gửi email xác nhận có QR inline.

Đây là kiểm thử thủ công, không phải automated Playwright E2E. Kết quả chỉ áp dụng cho luồng thanh toán thành công với một booking thử nghiệm.

## 4. Khoảng trống kiểm thử còn lại

- Automated real-service E2E đã bao phủ thanh toán thành công, thanh toán thất bại và xử lý signed webhook.
- Đã kiểm tra việc gửi lại cùng event ID với cùng payload được xử lý idempotent và cùng event ID nhưng payload thay đổi bị từ chối bằng `409 EVENT_ID_CONFLICT`. Điều này không đồng nghĩa mọi tình huống duplicate/replay webhook đều đã được kiểm thử.
- Chưa bao phủ cross-service concurrency và retry/timeout khi service không khả dụng.
- Chưa có E2E DB-backed xuyên stack cho quản trị phim, rạp, phòng, suất chiếu và check-in. Một số chức năng check-in đã có kiểm thử PostgreSQL integration, nhưng chưa có full-stack E2E tương ứng.
- Chưa xác minh riêng khả năng hiển thị chính xác tiếng Việt trong email trên client thực tế. Cần kiểm tra thêm trước khi kết luận phần encoding.

Không đánh dấu các kịch bản chưa thực hiện là PASS. Kết quả automated test và manual E2E là hai loại bằng chứng riêng biệt.

## 5. Lỗi phát hiện và xử lý

| Mức độ | Phát hiện | Kết quả |
| --- | --- | --- |
| Low — test fixture | PostgreSQL test chèn `manager@example.test` trùng tài khoản demo do seed tạo. | Đổi fixture sang địa chỉ riêng; lần chạy lại pass 47/47. Không phải lỗi nghiệp vụ. |
| Low — test ổn định | Assertion polling đọc counter ngay sau virtual clock; một lượt chạy full suite fail 1/69, chạy riêng pass. | Chuyển sang `expect.poll`; regression cuối trên branch base main pass 74/74. |
| Low — test wiring | E2E integration dùng cổng mặc định trùng service local và cần origin được allowlist. | Thêm cấu hình cổng API/web/proxy và thêm origin test vào API child process; lượt chạy cuối pass 3/3. |
| Low — test wiring | Automated real-service E2E ban đầu gửi signed webhook tới nhầm Compose project khi có nhiều project cùng chạy. | Chỉ định rõ project `csc13008-w405-integration` khi thực hiện Docker Compose exec; lượt chạy cuối pass 3/3. |

Không còn lỗi Critical/High chưa xử lý trong các test đã chạy. Tuy nhiên, các khoảng trống coverage nêu trên vẫn cần được đóng trước khi coi tiêu chí tích hợp toàn hệ thống đã được nghiệm thu đầy đủ.

## 6. Hướng dẫn chạy lại

Các lệnh dưới đây dùng cú pháp Bash/Git Bash. Nếu chạy bằng PowerShell trên Windows, sử dụng `npm.cmd` thay cho `npm`.

### Automated tests

```bash
npm run test:api
npm run test:web
npm run lint
E2E_PORT=5177 npm run test:e2e
```

### PostgreSQL integration

`test:db` chỉ tạo/xóa schema riêng; database `cinema_core_test` phải tồn tại
trước. Với PostgreSQL của Docker Compose, tạo database một lần bằng:

```bash
CORE_DB_PORT=15432 docker compose -p csc13008-w405-integration up -d core-db
CORE_DB_PORT=15432 docker compose -p csc13008-w405-integration \
  exec -T core-db createdb -U cinema cinema_core_test
```

Sau đó đặt `TEST_DATABASE_URL` dùng thông tin PostgreSQL local trong `.env` và
cổng `15432`, rồi chạy lệnh dưới đây. Nếu database đã tồn tại thì bỏ qua bước
`createdb`. Không chia sẻ URL vì giá trị này chứa mật khẩu.

```bash
TEST_DATABASE_URL=postgresql://USER:PASSWORD@127.0.0.1:15432/cinema_core_test npm run test:db
```

Lỗi `database "cinema_core_test" does not exist` nghĩa là cần tạo database;
`ECONNREFUSED` nghĩa là PostgreSQL chưa chạy hoặc host port chưa đúng.

### Core API + PostgreSQL Playwright integration

```bash
INTEGRATION_API_PORT=3300 INTEGRATION_WEB_PORT=5176 \
TEST_DATABASE_URL=postgresql://USER:PASSWORD@127.0.0.1:15432/cinema_core_test \
npm run test:e2e:integration
```

Không sử dụng production database. Các bộ PostgreSQL integration tạo schema riêng và xóa schema đó khi kết thúc.

### Payment + Notification real-service Playwright E2E

Khởi chạy stack kiểm thử riêng với tên project/cổng mà suite đang dùng. Cần
đảm bảo host port `13300` và `18026` còn trống:

```bash
CORE_DB_PORT=15432 CORE_API_PORT=13300 MAILPIT_PORT=18026 \
docker compose -p csc13008-w405-integration up -d --build \
  core-api payment-service notification-service mailpit
```

Compose tự khởi động database và init dependency của các service. Sau đó chạy:

```bash
npm run test:e2e:compose-integration
```

Bộ test sử dụng Docker Compose project `csc13008-w405-integration`, với Core API tại `http://127.0.0.1:13300` và Mailpit tại `http://127.0.0.1:18026` theo cấu hình mặc định.

**Lượt chạy gần nhất:** `npm run test:e2e:compose-integration` — **3 passed,
0 failed trong 6.6 giây**. Cả ba scenario được chạy trên stack riêng; không mock
các service nghiệp vụ.

Cần khởi động các service thuộc project tích hợp trước khi chạy test. Không chạy nhầm sang Compose project khác vì test gửi signed webhook trực tiếp tới Payment Service container thuộc project tích hợp.

Bộ test bao gồm:
- Thanh toán thất bại: booking vẫn `held`, không phát hành ticket.
- Thanh toán thành công: booking `confirmed`, ticket được phát hành và QR email được Mailpit tiếp nhận.
- Signed webhook: cùng event ID và payload được xử lý idempotent; payload thay đổi với cùng event ID bị từ chối.

### Manual real-service E2E

Manual E2E được thực hiện trên Docker Compose project riêng `csc13008-w405-integration`, sử dụng Core API, Payment Service, Notification Service, PostgreSQL và Mailpit thật.

Luồng kiểm thử gồm tạo booking, cập nhật contact, tạo payment session, mô phỏng thanh toán thành công, xác minh booking confirmed, lấy ticket và kiểm tra email/QR inline trong Mailpit.

Không đưa guest token, QR payload hoặc thông tin xác thực vào báo cáo hay log chia sẻ.

## 7. Kết luận

Các automated test hiện có đều đạt kết quả đã ghi nhận. Ngoài ra, một luồng E2E thủ công xuyên Core API, Payment Service, webhook, Notification Service và Mailpit đã được xác minh thành công.

Automated real-service E2E đã cung cấp thêm bằng chứng cho cả luồng thanh toán thành công, thất bại và xử lý signed webhook. Cụ thể, test xác minh webhook hợp lệ, replay cùng payload được xử lý idempotent và replay cùng event ID nhưng payload thay đổi bị từ chối.

Tuy nhiên, cross-service concurrency, retry/timeout khi service không khả dụng, E2E quản trị/check-in xuyên stack và hiển thị tiếng Việt trên email client thực tế vẫn là những khoảng trống cần tiếp tục kiểm thử.

Vì vậy, kết quả hiện tại xác nhận các phạm vi đã kiểm thử đạt yêu cầu, nhưng chưa đủ cơ sở để tuyên bố toàn bộ hệ thống đã được kiểm thử E2E tự động hoàn chỉnh.
