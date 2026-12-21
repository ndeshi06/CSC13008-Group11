# Runbook demo W4-06

Runbook này chuẩn bị môi trường Docker Compose, tài khoản và kịch bản trình diễn.
Các tài khoản và mật khẩu thật chỉ nằm trong `.env` local; không chép chúng vào
PR, ảnh chụp màn hình hoặc log.

## Khởi chạy

Yêu cầu Docker Compose v2, Bash và OpenSSL. Từ thư mục gốc repository:

```bash
# Chỉ tạo lần đầu nếu root .env chưa có
bash scripts/create-demo-env.sh

# Chạy bộ dữ liệu mở rộng, gồm customer và payment fixtures
DEMO_SEED_ENABLED=true docker compose -p cinema-demo \
  -f compose.yaml -f compose.demo.yaml up -d --build --wait --wait-timeout 180

docker compose -p cinema-demo -f compose.yaml -f compose.demo.yaml ps -a
```

Với `.env` cũ, kiểm tra có `DEMO_CUSTOMER_PASSWORD` dài 12–72 byte. Nếu thiếu,
sinh giá trị ngẫu nhiên local và thêm vào `.env`; không dùng chung mật khẩu giữa
các máy. Ví dụ chỉ chạy nếu biến còn thiếu:

```bash
printf '\nDEMO_CUSTOMER_PASSWORD=%s\n' "$(openssl rand -hex 32)" >> .env
chmod 600 .env
```

Giữ cùng Compose project và volume để booking, tài khoản và kết quả check-in
được bảo toàn. Không dùng `down --volumes` trên project demo đang dùng.

`core-db-init` và `payment-demo-init` cần có trạng thái `Exited (0)`; các
container chạy dài cần `healthy`. Khi restart hoặc chạy lại `up`, giữ
`DEMO_SEED_ENABLED=true` ở đầu lệnh để Compose truyền cờ seed cho init jobs.

## URL và tài khoản

| Thành phần | URL local |
| --- | --- |
| Frontend | http://localhost:8080 |
| Core API health | http://localhost:8080/api/v1/health |
| Core API trực tiếp | http://localhost:3000/api/v1/health |
| Core OpenAPI | http://localhost:8080/docs/openapi.json |
| Payment health | http://localhost:3001/health |
| Mailpit | http://localhost:8025 |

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

## Dữ liệu seed

Dataset mở rộng có 30 phim, 2 rạp, 6 phòng, 576 ghế, 48 suất (42 suất mở bán
khi vừa seed), 4.608 bản ghi ghế theo suất, 24 booking, 15 user theo vai trò và
20 payment sessions. Booking dựng sẵn hỗ trợ tra cứu và check-in:

- `CNMDEMO015` với email `guest1@example.test` để trình diễn tra cứu vé guest.
- `CNMDEMO007` với email `customer07@example.test` để trình diễn vé QR và
  check-in bằng tài khoản staff.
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
curl -fsS http://localhost:8080/api/v1/health
curl -fsS http://localhost:3001/health
curl -fsS http://localhost:8080/docs/openapi.json
curl -fsS http://localhost:8025/readyz
curl -fsS 'http://localhost:8080/api/v1/movies?pageSize=100'
curl -fsS 'http://localhost:8080/api/v1/showtimes?pageSize=100'
```

Xác nhận `core-db-init` và `payment-demo-init` là `Exited (0)`, còn Web, Core,
Payment, Notification, ba database và Mailpit là `healthy`. Mở frontend, tải lại
`/showtimes`, đăng nhập customer/admin/manager/staff và kiểm tra Mailpit trước
khi bắt đầu trình chiếu.

## Ghi nhận xác minh local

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
