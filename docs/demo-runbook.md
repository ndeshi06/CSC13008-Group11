# Runbook demo W4-06

Runbook này chuẩn bị môi trường Docker Compose, tài khoản và kịch bản trình diễn.
Các tài khoản và mật khẩu thật chỉ nằm trong `.env` local; không chép chúng vào
PR, ảnh chụp màn hình hoặc log.

## Khởi chạy

Yêu cầu Docker Compose v2.24.4 trở lên, Bash và OpenSSL. Từ thư mục gốc repository:

```bash
# Tạo các file cấu hình môi trường còn thiếu
bash scripts/create-demo-env.sh

# Khởi chạy demo và chờ các service sẵn sàng
bash scripts/demo-compose.sh
bash scripts/demo-compose.sh ps -a
```

Script ghép `compose.yaml` và `compose.demo.yaml` với project mặc định
`cinema-demo`. Dùng cùng project và volume để giữ booking và trạng thái check-in.
Nếu dùng `-p <project>` hoặc `COMPOSE_PROJECT_NAME`, dùng cùng tên trong mọi lệnh.
Có thể đổi cổng host bằng các biến `DEMO_*_PORT` trong `.env.example`.

```bash
bash scripts/demo-compose.sh logs core-db-init payment-demo-init
bash scripts/demo-compose.sh restart core-api
bash scripts/demo-compose.sh down --remove-orphans
```

Chạy lại `bash scripts/demo-compose.sh` sau khi sửa `.env`. Khi cần tạo lại
dataset, dùng [quy trình reset](../README.md#reset-dataset-demo) cho đúng project.

`core-db-init` và `payment-demo-init` cần có trạng thái `Exited (0)`, còn các
container chạy dài cần `healthy`.

## URL và tài khoản

| Thành phần | URL local |
| --- | --- |
| Frontend | http://localhost:9080 |
| Core API health | http://localhost:9080/api/v1/health |
| Core API trực tiếp | http://localhost:13000/api/v1/health |
| Core OpenAPI | http://localhost:9080/docs/openapi.json |
| Payment health | http://localhost:13001/health |
| Mailpit | http://localhost:18025 |

Notification Service chỉ mở trong mạng Docker Compose; kiểm tra health từ trong
container (`http://127.0.0.1:3002/health`). Đây là service-to-service, không phải
URL trình duyệt. Các URL trên là local, repository hiện không cấu hình URL cloud
công khai.

| Vai trò | Tài khoản | Mật khẩu lấy từ |
| --- | --- | --- |
| Customer | `customer01@example.test` đến `customer12@example.test` | `DEMO_CUSTOMER_PASSWORD` trong `.env` |
| Admin | giá trị `DEMO_ADMIN_EMAIL` (mặc định `admin@example.test`) | `DEMO_ADMIN_PASSWORD` |
| Manager | giá trị `DEMO_MANAGER_EMAIL` (mặc định `manager@example.test`) | `DEMO_MANAGER_PASSWORD` |
| Staff | giá trị `DEMO_STAFF_EMAIL` (mặc định `staff@example.test`) | `DEMO_STAFF_PASSWORD` |

Các mật khẩu admin, manager, staff và customer được sinh ngẫu nhiên khi tạo
`.env`. Giữ riêng `.env` và không chụp màn hình phần mật khẩu.
Nếu dùng file `.env` cũ, kiểm tra các cặp email và mật khẩu demo. Seed yêu cầu
mật khẩu từ 12 đến 72 byte UTF-8. Script thiết lập giữ nguyên giá trị đã điền.

## Dữ liệu seed

Dataset mở rộng có 30 phim, 3 rạp, 6 phòng, 576 ghế, 48 suất (42 suất mở bán
khi vừa seed), 4.608 bản ghi ghế theo suất, 24 booking, 15 user theo vai trò và
20 payment sessions. Booking dựng sẵn hỗ trợ tra cứu và check-in:

- `CNMDEMO015` với email `guest1@example.test` để trình diễn tra cứu vé guest.
- `CNMDEMO007` với email `customer07@example.test` để trình diễn vé QR và
  check-in bằng tài khoản staff.
- `Cinema Demo Thủ Đức` chưa có phòng hay suất chiếu. Dùng tài khoản admin
  gọi `DELETE /api/v1/admin/cinemas/{cinemaId}` cho rạp này. Kiểm tra rạp vẫn
  nằm trong danh sách quản trị với `isActive=false` và đã ẩn ở `GET /api/v1/cinemas`.
  Gửi `PATCH` cùng URL quản trị với `{"isActive":true}` để kích hoạt lại.
  Khi `Cinema Demo Đà Nẵng` còn suất mở bán, thử vô hiệu hóa sẽ trả `409 RESOURCE_IN_USE`.
  Seed lại giữ nguyên thông tin liên hệ và trạng thái đã chỉnh.
- Chọn một suất còn mở bán trên giao diện cho luồng đặt vé mới. Lịch suất seed
  theo thời điểm chạy lần đầu; chạy seed lại không làm mới lịch của suất đã có
  booking. Nếu lịch demo đã qua, chỉ reset project demo riêng theo hướng dẫn ở
  README sau khi đã xác nhận dữ liệu trong volume đó có thể xóa.

## Kịch bản trình diễn

1. **Thiết lập hệ thống (admin):** đăng nhập, mở `/admin/cinemas`,
   `/admin/rooms`, `/admin/movies`, `/admin/showtimes`; trình bày rạp, sơ đồ
   phòng/ghế, catalog và suất chiếu seed. Dùng form quản trị nếu cần tạo hoặc
   cập nhật dữ liệu trực tiếp trong buổi demo.
2. **Đăng nhập và lịch sử:** đăng nhập bằng customer demo, mở `/account/bookings`
   và mở chi tiết booking. Nếu cần trình bày đăng ký mới, dùng email thử nghiệm
   riêng rồi lấy link xác minh từ Mailpit.
3. **Đặt vé khi đăng nhập:** từ `/showtimes`, chọn suất đang mở bán, chọn ghế,
   combo (nếu cần), nhập liên hệ và tạo phiên thanh toán. Hoàn tất thanh toán
   qua SePay Sandbox, trở lại trang kết quả và mở vé QR. Luồng thanh toán thật
   cần cấu hình SePay sandbox trong `.env`.
4. **Guest booking và tra cứu:** đặt vé không đăng nhập; dùng email guest ở
   bước checkout. Sau khi thanh toán xác nhận, mở `/booking-lookup` và tra bằng
   booking code cùng email.
5. **Vận hành, check-in và báo cáo:** đăng nhập manager, xem suất, booking và
   báo cáo theo rạp được gán; chuyển sang staff, mở danh sách khách của suất,
   quét/mở vé `CNMDEMO007` để check-in. Admin có thể mở `/admin/reports` xem
   toàn hệ thống.

## Kiểm tra trước buổi demo

Chạy các endpoint này sau khi stack đã healthy:

```bash
curl -fsS http://localhost:9080/api/v1/health
curl -fsS http://localhost:13001/health
curl -fsS http://localhost:9080/docs/openapi.json
curl -fsS http://localhost:18025/readyz
curl -fsS 'http://localhost:9080/api/v1/movies?pageSize=100'
curl -fsS 'http://localhost:9080/api/v1/showtimes?pageSize=100'
```

Xác nhận `core-db-init` và `payment-demo-init` là `Exited (0)`, còn Web, Core,
Payment, Notification, ba database và Mailpit là `healthy`. Mở frontend, tải lại
`/showtimes`, đăng nhập customer/admin/manager/staff và kiểm tra Mailpit trước
khi bắt đầu trình chiếu.

## SePay Sandbox và ngrok

1. Trong Cổng thanh toán SePay, chọn Sandbox. Điền `SEPAY_MERCHANT_ID`,
   `SEPAY_SECRET_KEY` và `SEPAY_IPN_SECRET` Sandbox vào root `.env` rồi chạy lại
   script demo. Ba biến này thuộc Payment Service.
2. `DEMO_PUBLIC_APP_URL` mặc định là `http://localhost:9080` và được dùng cho CORS,
   liên kết email và URL quay lại từ checkout. Điền `DEMO_SEPAY_SUCCESS_URL` nếu
   cần chỉ định riêng địa chỉ frontend quay lại. Kiểm tra URL này trên trình
   duyệt dùng để thanh toán. Tham số kết quả do Payment Service tạo.
3. Đăng nhập ngrok và lưu Traffic Policy sau vào file cục bộ `payment-ipn.yml`.
   Chính sách chỉ cho phép POST tới đường dẫn IPN của Payment Service.
   [ngrok Traffic Policy](https://ngrok.com/docs/gateway/traffic-policy/actions/deny)

   ```yaml
   on_http_request:
     - expressions:
         - "req.method != 'POST' || req.url.path != '/webhooks/sepay'"
       actions:
         - type: deny
           config:
             status_code: 404
   ```

4. Chạy tunnel trên máy có thể truy cập cổng Payment của demo.

   ```bash
   ngrok http http://127.0.0.1:13001 --traffic-policy-file payment-ipn.yml --inspect=false
   ```

5. Tại **Cổng thanh toán → Cấu hình → IPN**, đặt URL thành
   `https://<ngrok-domain>/webhooks/sepay`, chọn xác thực bằng Secret Key và dùng
   cùng `SEPAY_IPN_SECRET`. Trước khi chạy giao dịch, POST thử không có
   `X-Secret-Key` và xác nhận ứng dụng trả HTTP 401. Dùng môi trường và giao dịch
   thử nghiệm của Sandbox. [Tài liệu IPN SePay](https://developer.sepay.vn/vi/cong-thanh-toan/IPN)
6. Thử thanh toán thành công và hủy trên hai booking khác nhau. Với thanh toán
   thành công, kiểm tra IPN HTTP 200 trong cổng SePay, booking `confirmed`,
   payment `succeeded`, trang kết quả, một bộ vé và email QR trong Mailpit.
   Gửi lại IPN từ Sandbox để kiểm tra vé và email không bị tạo thêm. Ghi trạng
   thái trả về, số lượng bản ghi và kết quả hủy vào báo cáo. Che token trong URL,
   header, dữ liệu cá nhân và QR khi lưu bằng chứng. Dừng tunnel sau khi kiểm tra.

## Ghi nhận xác minh local

Kết quả kiểm thử cấu hình Compose hiện tại được ghi trong
[báo cáo Issue #57](testing/issue-57-verification.md). Phần dưới ghi lại lần chạy
W4-06 ban đầu.

Ngày 2026-12-21, project Compose cô lập `cinema-w4-06-demo` được build, khởi chạy,
restart các database và service rồi chạy lại init/seed. Kết quả sau seed:

| Kiểm tra | Kết quả |
| --- | --- |
| Compose services | Tất cả service chạy dài `healthy`; hai init job `Exited (0)` |
| Core API, Payment health, Notification health trong container, Mailpit ready | HTTP 200/ready |
| OpenAPI | `3.1.0` |
| Catalog | 30 phim, 2 rạp, 6 phòng, 576 ghế, 42 suất mở bán |
| Inventory và booking | 4.608 ghế theo suất, 24 booking |
| Payment dataset | 20 payment sessions |
| Users | 12 customer, 1 admin, 1 manager, 1 staff |
| Đăng nhập demo | Customer, Admin, Manager, Staff đều HTTP 200 |
| Migration/seed chạy lại sau restart | Hoàn tất; số lượng dataset không tăng |

Smoke check W4-06 không sử dụng SePay sandbox, không tạo booking qua giao diện,
và không chạy thao tác check-in. Riêng W4-05 đã chạy bộ E2E Payment/Notification
trên Compose project cô lập: 3/3 pass. Bộ này xác minh payment thất bại giữ
booking ở trạng thái held và không phát vé; payment thành công xác nhận booking,
phát đúng một vé và gửi email QR; webhook phát lại idempotent, còn payload khác
dùng lại event trả conflict. Kết quả đó không thay cho việc thử SePay Sandbox
bằng merchant credentials của buổi demo.

## Video dự phòng và giới hạn triển khai

Repository chưa có file video dự phòng (`.mp4`/`.webm`). Trước buổi trình diễn,
ghi màn hình tối đa 15 phút theo năm kịch bản phía trên; kiểm tra video có thể
mở offline và không hiển thị password, `.env`, token, API key hoặc dữ liệu cá
nhân thật. Lưu video vào nơi nhóm thống nhất, không commit nếu file vượt giới
hạn dung lượng Git; đưa link nội bộ vào PR.

Môi trường đã xác minh là local Docker Compose. Chưa có URL cloud để bàn giao.
Lần smoke check W4-06 chưa thử giao dịch SePay Sandbox, đăng ký/xác minh email
mới, checkout trên giao diện hoặc thao tác check-in.
