# Cinema Ticket Booking System

Ứng dụng đặt vé xem phim của Nhóm 11, gồm React SPA, Core API, Payment Service,
Notification Service và PostgreSQL. Các service chạy cùng nhau bằng Docker
Compose.

## Bắt đầu nhanh

Yêu cầu: Docker Compose v2, Bash và OpenSSL. Chạy từ thư mục gốc repository:

```bash
# Chỉ chạy nếu chưa có file .env
bash scripts/create-demo-env.sh

docker compose up -d --build
docker compose ps -a
```

Chờ các container chạy lâu dài hiện `healthy`. `core-db-init` là job khởi tạo,
nên trạng thái đúng là `Exited (0)`. Compose mặc định dùng bộ seed nhỏ. Muốn
chạy dataset đầy đủ cho buổi demo, xem [Runbook demo](docs/demo-runbook.md).

| Mở | Địa chỉ |
| --- | --- |
| Ứng dụng | [http://localhost:8080](http://localhost:8080) |
| Kiểm tra Core API | [http://localhost:8080/api/v1/health](http://localhost:8080/api/v1/health) |
| Tài liệu Core API | [http://localhost:8080/docs/openapi.json](http://localhost:8080/docs/openapi.json) |
| Mailpit | [http://localhost:8025](http://localhost:8025) |

Kiểm tra nhanh API:

```bash
curl -fsS http://localhost:8080/api/v1/health
```

Lệnh dừng stack nhưng giữ database và dữ liệu:

```bash
docker compose down
```

Không thêm `--volumes` trừ khi muốn xóa dữ liệu Compose.

## Phát triển trên máy

Muốn chạy frontend có hot reload, trước tiên khởi động backend bằng Compose
(bỏ qua nếu stack đã chạy):

```bash
# Chỉ chạy nếu root .env chưa có
bash scripts/create-demo-env.sh

docker compose up -d --build
```

Sau đó mở terminal khác và chạy Vite:

```bash
npm ci
cp -n apps/web/.env.example apps/web/.env.local
npm run dev
```

Frontend mở tại `http://127.0.0.1:5173`. Cách cấu hình database, chạy migration
và test có trong [Hướng dẫn phát triển](docs/development-guide.md).

## Các lệnh thường dùng

| Mục đích | Lệnh |
| --- | --- |
| Lint | `npm run lint` |
| Kiểm tra OpenAPI | `npm run contract:lint` |
| Test API và service | `npm run test:api` |
| Test giao diện | `npm run test:web` |
| Test E2E trình duyệt | `npm run test:e2e` |
| Test PostgreSQL | `npm run test:db` |

Test database cần PostgreSQL test riêng. Xem [cách tạo database và chạy test](docs/development-guide.md#kiểm-thử)
trước khi chạy `test:db` hoặc E2E tích hợp.

## Chức năng chính

- Tìm phim, xem suất chiếu, chọn ghế và đặt vé với hoặc không cần tài khoản.
- Thanh toán qua Payment Service; tạo vé QR và gửi email qua Notification Service.
- Khách hàng xem hồ sơ và lịch sử đặt vé.
- Quản trị viên quản lý toàn hệ thống; quản lý rạp và nhân viên thao tác theo phạm vi rạp được giao.
- Nhân viên xem danh sách khách và check-in vé.

## Đường dẫn giao diện

| Khu vực | Đường dẫn chính |
| --- | --- |
| Khách hàng | `/`, `/movies`, `/showtimes`, `/cinemas`, `/booking-lookup` |
| Đặt vé | `/booking/:showtimeId/seats`, `/booking/:showtimeId/combos`, `/booking/:showtimeId/checkout`, `/booking/:showtimeId/payment` |
| Kết quả | `/bookings/:bookingId/success` |
| Tài khoản | `/auth/login`, `/auth/register`, `/auth/verify-email`, `/auth/forgot-password`, `/auth/reset-password`, `/account/profile`, `/account/bookings` |
| Admin | `/admin/cinemas`, `/admin/rooms`, `/admin/movies`, `/admin/showtimes`, `/admin/users`, `/admin/reports` |
| Manager | `/manager/showtimes`, `/manager/bookings`, `/manager/reports` |
| Staff | `/staff/showtimes/:showtimeId/attendees` |

## Tài liệu

- [Runbook demo W4-06](docs/demo-runbook.md): dữ liệu và tài khoản demo, URL, kịch bản trình diễn, kết quả kiểm tra.
- [Hướng dẫn phát triển và kiểm thử](docs/development-guide.md): chạy frontend/API riêng, database, migration và test.
- [OpenAPI Core API](docs/api/openapi.json)
- [OpenAPI Payment Service](docs/api/payment-openapi.json)
- [OpenAPI Notification Service](docs/api/notification-openapi.json)
- [Service contract và chính sách nghiệp vụ](docs/service-contracts.md)
- [Kiến trúc](docs/architecture.md) · [ERD](docs/database-erd.md) · [Quy trình nhóm](docs/workflow.md)

## Cấu trúc repository

```text
apps/web/                    React SPA
services/api/                Core API và PostgreSQL migrations/seeds
services/payment/            Payment Service
services/notification/       Notification Service
packages/shared/             Dữ liệu dùng chung
docs/                        API, kiến trúc, database, demo và test reports
e2e/                         Playwright E2E
```

Không commit `.env` hoặc secret. Dùng `.env.example` để xem tên biến cấu hình.
