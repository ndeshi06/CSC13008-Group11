# W4-04 — Hoàn thiện Payment, Notification và môi trường Demo

**Dự án:** Cinema Ticket Booking System – Group 11
**Ngày kiểm thử:** 19/12/2026
**Trạng thái:** Hoàn thành tích hợp SePay Sandbox và Notification trong phạm vi được giao.

## 1. Mục tiêu

- Hoàn thiện tích hợp Payment Service với SePay Sandbox.
- Xử lý xác nhận thanh toán thông qua SePay IPN.
- Tích hợp Payment Service và Notification Service với Core API.
- Thiết lập môi trường demo bằng Docker Compose.
- Kiểm thử luồng thanh toán, xác nhận booking và gửi thông báo sau thanh toán.

## 2. Nội dung triển khai

### 2.1. Tích hợp SePay Sandbox

Payment Service được tích hợp với SePay thông qua thư viện `sepay-pg-node`.

Các chức năng đã triển khai:

- Tạo payment session gắn với booking.
- Tạo thông tin checkout theo cấu hình SePay.
- Sử dụng `SEPAY_ENV=sandbox` để kết nối môi trường thử nghiệm.
- Cấu hình merchant ID, secret key, IPN secret và success URL thông qua biến môi trường.
- Lưu thông tin invoice và transaction ID để đối chiếu giao dịch.

Mock Payment là cơ chế mô phỏng thanh toán được sử dụng trong giai đoạn phát triển trước đó. Các endpoint và chức năng mô phỏng này đã được loại bỏ khỏi implementation hiện tại. SePay Sandbox là luồng thanh toán thử nghiệm được tích hợp thay thế, không phải thanh toán production.

### 2.2. Luồng xử lý SePay IPN

Luồng xác nhận thanh toán được thực hiện như sau:

1. Người dùng khởi tạo thanh toán và Core API phối hợp với Payment Service tạo payment session.
2. Payment Service tạo checkout information và trả thông tin chuyển hướng đến SePay Sandbox.
3. Người dùng thực hiện thanh toán trên môi trường SePay Sandbox.
4. SePay gửi thông báo IPN đến endpoint `POST /webhooks/sepay`.
5. Payment Service kiểm tra cấu hình bí mật và xác thực thông tin giao dịch.
6. Hệ thống đối chiếu invoice, số tiền, đơn vị tiền tệ và thông tin giao dịch với payment session.
7. Khi IPN hợp lệ, trạng thái thanh toán được cập nhật và sự kiện callback được đưa vào webhook outbox để gửi đến Core API.
8. Core API xử lý kết quả thanh toán và cập nhật trạng thái booking.
9. Notification Service thực hiện gửi thông báo tương ứng.

Browser redirect sau thanh toán chỉ phục vụ điều hướng giao diện, không được xem là bằng chứng xác nhận thanh toán. Trạng thái thanh toán được xác nhận dựa trên IPN hợp lệ từ SePay.

### 2.3. Notification Service

Notification Service tiếp nhận sự kiện từ Core API và xử lý gửi email thông báo.

Trong môi trường demo, Mailpit được sử dụng để kiểm tra email đầu ra mà không cần gửi email đến người nhận thực tế.

### 2.4. Môi trường Demo

Docker Compose được sử dụng để tổ chức các service và thành phần hạ tầng phục vụ demo, bao gồm Core API, Payment Service, Notification Service, cơ sở dữ liệu và Mailpit.

Các service giao tiếp thông qua cấu hình môi trường và service contract đã được định nghĩa trong tài liệu dự án.

## 3. Kiểm thử và kết quả

| STT | Nội dung kiểm thử | Kết quả |
|---|---|---|
| 1 | Tạo payment session và thông tin checkout SePay Sandbox | Đạt – có evidence |
| 2 | Thực hiện thanh toán thử nghiệm trên SePay Sandbox | Đạt – có evidence |
| 3 | Nhận IPN và xác nhận kết quả thanh toán | Đạt – thể hiện qua luồng tích hợp và booking được xác nhận |
| 4 | Cập nhật trạng thái booking sau thanh toán | Đạt – có evidence |
| 5 | Gửi email thông báo sau khi booking được xác nhận | Đạt – có evidence Mailpit |
| 6 | Kiểm thử API và các chức năng liên quan | Theo kết quả chạy test của dự án |
| 7 | Kiểm thử cấu hình production SePay | Chưa thực hiện – phạm vi báo cáo là Sandbox |

### 3.1. Evidence SePay Sandbox

Các ảnh minh chứng được lưu tại `docs/evidence/sepay-sandbox/`:

- `01-sepay-payment-success.png`: Minh chứng giao dịch thanh toán thử nghiệm thành công trên SePay Sandbox.
- `02-booking-confirmed.png`: Minh chứng booking được xác nhận sau luồng thanh toán.
- `03-ticket-email-mailpit.png`: Minh chứng email thông báo và thông tin vé được gửi đến Mailpit.

### 3.2. Phạm vi kiểm thử

Các evidence trên ghi nhận kết quả kiểm thử tích hợp thực tế trên môi trường Sandbox. Chúng không thay thế cho unit test riêng của hàm xử lý IPN.

Mock Payment không được sử dụng để tạo ra các kết quả kiểm thử SePay Sandbox trong báo cáo này.

## 4. Lưu ý và giới hạn

- SePay Sandbox là môi trường thử nghiệm, không đại diện cho giao dịch tiền thật trên production.
- IPN endpoint cần có thể truy cập từ SePay; khi phát triển local cần cấu hình public URL phù hợp.
- Các thông tin nhạy cảm như merchant secret, IPN secret và API key phải được quản lý bằng biến môi trường, không đưa vào source code hoặc tài liệu công khai.
- Cần kiểm thử cấu hình và thông tin xác thực riêng trước khi triển khai production.
- **Xử lý thanh toán khi Payment Session hết hạn:** Nếu khách hàng thực tế đã thanh toán nhưng Payment Session tương ứng đã hết hạn, IPN có thể bị từ chối với HTTP 409 do xung đột trạng thái session. Khi đó, khách hàng có thể đã bị trừ tiền nhưng booking không được tự động xác nhận và vé không được phát hành. Đây là giới hạn hiện tại của hệ thống. Những trường hợp này cần được đối soát thủ công với SePay để xác minh giao dịch, sau đó xử lý booking thủ công hoặc hoàn tiền tùy kết quả xác minh. Hệ thống hiện chưa hỗ trợ tự động đối soát thanh toán muộn và hoàn tiền.

## 5. Kết luận

Payment Service đã được tích hợp với SePay Sandbox để tạo checkout và tiếp nhận IPN xác nhận thanh toán. Kết quả thanh toán được xử lý thông qua IPN hợp lệ thay vì dựa vào browser redirect. Luồng tích hợp đã được kiểm thử với evidence về thanh toán thành công, booking được xác nhận và email thông báo qua Mailpit.

Mock Payment đã được loại bỏ khỏi implementation hiện tại. Các kết quả kiểm thử trong báo cáo phản ánh luồng SePay Sandbox, không nhầm lẫn với cơ chế mô phỏng thanh toán trước đây.
