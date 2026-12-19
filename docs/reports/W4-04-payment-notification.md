# W4-04 — Hoàn thiện Payment, Notification và môi trường Demo

**Dự án:** Cinema Ticket Booking System – Group 11
**Ngày kiểm thử:** 19/12/2026
**Trạng thái:** Hoàn thành phần Payment và Notification trong phạm vi được giao.

## 1. Mục tiêu

- Hoàn thiện tích hợp Payment Service và Notification Service với Core API.
- Thiết lập môi trường demo bằng Docker Compose.
- Kiểm thử luồng thanh toán mô phỏng và gửi email xác nhận đặt vé.
- Đảm bảo trạng thái đặt vé được xác nhận từ Core API trước khi hiển thị vé điện tử.

## 2. Hướng giải quyết

### 2.1. Payment Service

- Sử dụng Payment Service để quản lý phiên thanh toán.
- Hỗ trợ mô phỏng hai kết quả: thành công và thất bại.
- Sử dụng Idempotency-Key để hạn chế xử lý trùng lặp khi gửi lại yêu cầu.
- Khi thanh toán thành công, Payment Service gửi webhook về Core API.
- Core API kiểm tra webhook và cập nhật trạng thái đặt vé.

### 2.2. Notification Service

- Sử dụng Notification Service để xử lý email thông báo.
- Tích hợp Mailpit làm SMTP server trong môi trường demo.
- Hỗ trợ các mẫu email xác nhận đặt vé, xác thực email và đặt lại mật khẩu.
- Xử lý hàng đợi thông báo và cơ chế thử gửi lại khi gặp lỗi.
- Email xác nhận đặt vé bao gồm mã đặt chỗ và mã QR tương ứng với từng vé.

### 2.3. Môi trường Demo

- Sử dụng Docker Compose để khởi chạy các service.
- Thiết lập PostgreSQL riêng cho Payment Service và Notification Service.
- Cấu hình kết nối giữa Core API, Payment Service, Notification Service và Mailpit.
- Sử dụng health check để kiểm tra tình trạng hoạt động của các container.

## 3. Kiểm thử

| Hạng mục | Kết quả |
|---|---|
| Payment Service health check | PASS |
| Notification Service health check | PASS |
| Kết nối SMTP tới Mailpit | PASS |
| Khởi chạy Docker Compose | PASS |
| Tạo phiên thanh toán | PASS |
| Mô phỏng thanh toán thành công | PASS |
| Webhook cập nhật booking | PASS |
| Tạo vé điện tử và mã QR | PASS |
| Gửi email xác nhận qua Mailpit | PASS |

### Kịch bản kiểm thử tích hợp

1. Khởi chạy môi trường demo bằng Docker Compose.
2. Truy cập website và thực hiện đặt vé.
3. Chọn ghế, nhập thông tin liên hệ và tạo phiên thanh toán.
4. Chọn mô phỏng thanh toán thành công.
5. Kiểm tra Core API cập nhật booking sang trạng thái `confirmed`.
6. Kiểm tra vé điện tử và mã QR được tạo.
7. Truy cập Mailpit và xác nhận email đặt vé được gửi thành công.

**Kết quả thực tế:** Booking được xác nhận thành công, hệ thống tạo 2 vé tương ứng ghế B1 và B2, đồng thời Mailpit nhận được email xác nhận có thông tin đặt chỗ và mã QR.

## 4. Lưu ý và giới hạn

- Payment hiện sử dụng cơ chế mock payment phục vụ kiểm thử demo, chưa tích hợp cổng thanh toán SePay.
- Không thực hiện giao dịch tiền thật.
- Mailpit chỉ dùng để nhận và kiểm tra email trong môi trường phát triển/demo.
- Các secret và thông tin cấu hình riêng được lưu trong `.env`; file này không được đưa lên Git.
- Cần thay mới các secret đã bị lộ trước khi sử dụng trong môi trường dùng chung.

## 5. Kết luận

Các chức năng Payment và Notification trong phạm vi W4-04 đã được triển khai và kiểm thử tích hợp thành công trên môi trường Docker Compose.

Luồng từ tạo phiên thanh toán, mô phỏng kết quả, xác nhận booking, tạo vé điện tử đến gửi email thông báo đã hoạt động đúng trong môi trường demo.
