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
4. Payment service xử lý hoặc simulate payment trong phạm vi project đã được course approve.
5. API chỉ confirm booking sau khi xác minh kết quả payment.
6. Notification service gửi booking confirmation.
7. User lấy e-ticket bằng booking code.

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
