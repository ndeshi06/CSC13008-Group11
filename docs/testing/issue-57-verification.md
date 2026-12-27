# Xác minh môi trường Compose cho Issue #57

Kiểm thử ngày 2026-12-24 với Docker Desktop 4.48.0, Docker Compose 2.40.0
và Node.js 22.23.2. Ba project kiểm thử dùng tên riêng `cinema-57-dev`,
`cinema-57-demo` và `cinema-57-integration`. Cấu hình local hiện có được giữ
nguyên. [Issue #57](https://github.com/ndeshi06/CSC13008-Group11/issues/57)

## Docker Compose và seed

| Kiểm tra | Kết quả |
| --- | --- |
| Cấu hình Compose | Cả ba cấu hình qua `docker compose config --quiet`. Chạy ba stack đồng thời trên các cổng mặc định, mỗi stack có network và volume theo project. |
| Khởi chạy sạch | Demo và dev có 8 service healthy. Integration có 7 service healthy và bỏ qua Web. `core-db-init` thoát mã 0 ở cả ba stack. `payment-demo-init` thoát mã 0 ở demo. |
| Migration và khóa ngoại | Core có 12 migration và 32/32 khóa ngoại hợp lệ. Payment có 3 migration và 2/2 khóa ngoại hợp lệ. Notification có 2 migration và schema hiện tại không có khóa ngoại. |
| Dataset | 30 phim, 2 rạp, 6 phòng, 576 ghế, 48 suất chiếu, 4.608 ghế theo suất, 24 booking, 15 tài khoản và 20 phiên thanh toán. API trả 42 suất đang mở bán sau seed sạch. |
| Dữ liệu giữa Core và Payment | Khớp cả 20 dòng khi đối chiếu session ID, booking ID, số tiền, tiền tệ và trạng thái. |
| Restart, seed lại và reset | Dừng và chạy lại với volume cũ giữ nguyên số lượng và quan hệ dữ liệu. Xóa riêng volume của project demo thử nghiệm rồi khởi tạo lại cho cùng kết quả. |
| Kết nối | Web proxy được Core API và phục vụ OpenAPI 3.1.0. Core, Payment và Notification trả HTTP 200. Mailpit báo sẵn sàng. Core API trả đúng CORS origin `http://localhost:9080`. |

[Xem log trạng thái container, migration và healthcheck](../evidence/issue-57/compose-smoke.txt).

## Tài khoản và luồng demo

- Chromium đăng nhập thành công Customer, Admin, Manager và Staff. Đã xem lịch
  sử và vé QR của khách, báo cáo của Admin và Manager, cùng danh sách khán giả
  theo suất của Staff.
- Tra cứu được booking khách vãng lai `CNMDEMO015`. Staff check-in vé mẫu thành
  công (HTTP 200) và lần thứ hai bị từ chối (HTTP 409).
- Từ lịch chiếu, chọn ghế, giữ ghế, thêm combo, nhập thông tin checkout và tạo
  phiên thanh toán `pending` qua giao diện.
- `npm run test:db` đạt 49/49 khi chạy lại sau lần đầu timeout lúc khởi động
  Core API. `npm run test:db:demo` đạt 2/2 và `npm run test:e2e:integration`
  đạt 18/18. `npm run test:e2e:compose-integration` đạt 9/9, gồm xác nhận
  booking bằng IPN giả lập, email vé QR qua Mailpit, webhook
  sai chữ ký hoặc gửi trùng, retry, hết hạn và khôi phục Payment Service.

## SePay Sandbox qua HTTPS tunnel

- HTTPS tunnel chuyển được POST đến đúng route IPN. POST thiếu secret được
  Payment Service từ chối với HTTP 401. Request tới đường dẫn ngoài policy trả
  HTTP 404.
- Checkout mở tại `pay-sandbox.sepay.vn`. Sau khi merchant cập nhật URL IPN,
  chạy một giao dịch giả lập mới. Trình duyệt quay về trang kết quả demo với
  `checkout=success`. Payment Service nhận IPN qua tunnel HTTPS và ghi
  `PAYMENT_PROCESSED`. Core API trả payment `succeeded`, booking `confirmed`
  và một vé QR. Mailpit nhận đúng một email.
- Gửi lại IPN cho giao dịch đã xác nhận. Secret sai trả HTTP 401. IPN trùng
  trả HTTP 200 và ghi `TRANSACTION_ALREADY_PROCESSED`. Core giữ đúng một vé,
  một thông báo email và một webhook event.
- Với booking thử riêng, xác nhận hủy trên SePay. Trình duyệt quay về frontend
  với `checkout=cancelled`. API trả HTTP 200. Payment chuyển sang `failed`,
  booking quay về `held`, không có vé hoặc thông báo email.

[Xem kết quả Sandbox và log IPN đã lọc](../evidence/issue-57/sepay-sandbox.txt).

## Phát hiện khi triển khai

- Seed với file `.env` cũ dừng ở job `core-db-init` do cặp cấu hình admin
  không đạt điều kiện seed. Lần kiểm thử dùng bộ thông tin xác thực mới từ
  `create-demo-env.sh`. Runbook đã ghi rõ yêu cầu của seed và cách giữ cấu hình cũ.
- Lần thanh toán Sandbox đầu tiên quay về frontend nhưng chưa có IPN. Sau khi
  cập nhật URL IPN trên merchant, giao dịch mới xác nhận thành công qua tunnel.
