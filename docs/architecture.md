# Architecture — Initial Decisions

Đây là tài liệu khởi đầu.

## Cấu trúc hệ thống
- `apps/web`: React SPA được render ở client-side.
- `services/api`: REST API chính và nơi xử lý nghiệp vụ cốt lõi.
- `services/payment`: ranh giới của payment service.
- `services/notification`: ranh giới của email/notification service.
- PostgreSQL: cơ sở dữ liệu quan hệ chính.
- `packages/shared`: chỉ chứa shared types/schema/constants thực sự dùng chung; tránh import server-only code vào browser bundle.

## Quy tắc
1. Frontend giao tiếp với backend qua JSON REST API; không truy cập PostgreSQL trực tiếp từ SPA.
2. `services/api` chịu trách nhiệm xử lý nghiệp vụ cốt lõi (core domain operations) và authorization.
3. Ranh giới của payment và notification service phải được mô tả bằng service contracts rõ ràng.
4. Secrets phải nằm trong environment variables, không commit vào source control.
5. Ghi lại service-to-service authentication và timeout/retry behavior trước khi implement protected calls.
6. Booking và seat availability phải được enforce server-side; seat state trên UI không phải nguồn dữ liệu authoritative.

## Luồng đặt vé ban đầu
1. Guest/customer tìm phim và showtimes.
2. User chọn showtime và seats.
3. API kiểm tra availability và tạo temporary booking/seat hold theo policy đã thống nhất.
4. Payment service tạo payment session và tích hợp SePay Sandbox để khởi tạo checkout.
5. SePay gửi IPN; Payment service xác minh notification và cập nhật payment status.
6. API chỉ confirm booking sau khi nhận và xác minh callback payment hợp lệ.
7. Notification service gửi booking confirmation.
8. User lấy e-ticket bằng booking code.

**Lưu ý:** Browser redirect không được xem là bằng chứng thanh toán thành công. Mock Payment simulation đã bị loại bỏ; SePay Sandbox là môi trường tích hợp và kiểm thử hiện tại. Production chưa được xác minh.

## Các quyết định cần xác nhận
- Package manager và workspace configuration.
- Exact route/API version prefix.
- Payment/notification có chạy thành separate deployable processes trong initial milestone hay không.
- Seat hold expiry và concurrency strategy.
- Booking/payment state machine.
- Authentication token transport và refresh behavior.

## Frontend shell milestone

- Dùng npm workspaces với `apps/web` là workspace hiện tại; root lockfile để cài lặp lại bằng npm ci.
- React 19 + Vite, JavaScript ES modules; Data Router 8 qua createBrowserRouter, layout lồng nhau và lazy page module.
- URL frontend và đề xuất prefix core `/api/v1` ở README và OpenAPI. Các protected screens hiện chỉ là preview; auth/backend nằm ở task sau.
- Contract 0.1-draft mô tả đề xuất hold TTL, state machine, token transport và S2S; nhóm cần review trước triển khai.
- Chưa có Docker/service runtime hoặc database trong milestone này.

## Payment Session Data Ownership and Synchronization

The Payment Service is responsible for payment processing. It manages payment sessions, SePay invoice information, checkout initialization, and payment status based on verified SePay IPN events.

The Core API maintains a local copy of the checkout URL and checkout fields in `core_payment_sessions` so the frontend can retrieve checkout information through the Core API without directly accessing the Payment Service. These fields are a checkout snapshot used for frontend delivery, not an independent source of payment status.

Payment status is synchronized from the Payment Service to the Core API through authenticated internal payment webhooks. The Core API validates each event, checks the payment session and booking information, and updates the local payment session and related booking data within a database transaction. Duplicate webhook events are handled idempotently using the event ID and payload hash.

Booking cancellation also expires pending payment sessions in the Core API. The frontend only displays checkout information while the payment session is pending; terminal payment states are handled through the synchronized session status.

The `core_payment_sessions` table includes a non-null `updated_at` column, initialized when a session is created. It is updated whenever checkout information or payment session status changes, allowing the latest local modification time to be tracked.
