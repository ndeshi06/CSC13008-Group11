# Triển khai Vercel + Render

Tài liệu này mô tả bản demo công khai đang chạy cho Nhóm 11. Hệ thống giữ nguyên
kiến trúc React SPA + ba Express service + PostgreSQL, không phụ thuộc máy local
hay tunnel.

## 1. Kiến trúc và URL công khai

| Thành phần | Nền tảng | URL |
| --- | --- | --- |
| React SPA + Swagger UI | Vercel | https://cinema-group11.vercel.app |
| Swagger UI | Vercel | https://cinema-group11.vercel.app/api-docs |
| OpenAPI JSON | Vercel (static) | https://cinema-group11.vercel.app/docs/openapi.json |
| Core API (qua Vercel rewrite) | Vercel → Render | https://cinema-group11.vercel.app/api/v1/health |
| Core API trực tiếp | Render | https://cinema-core-api-0cjh.onrender.com/api/v1/health |
| Payment Service | Render | https://cinema-payment-service-rssu.onrender.com/health |
| Payment IPN endpoint | Render | https://cinema-payment-service-rssu.onrender.com/webhooks/sepay |
| Notification Service | Render | https://cinema-notification-service-l4hz.onrender.com/health |
| Mailpit UI + API (nhúng trong Notification) | Render | https://cinema-notification-service-l4hz.onrender.com/ (HTTP Basic Auth) |
| PostgreSQL 17 | Render | Không mở công khai; xem mục bảo mật bên dưới |

Vercel phục vụ build của `apps/web`, file `/docs/openapi.json` và cấu hình trong
[`vercel.json`](../vercel.json):

- Rewrite `/api/v1/:path*` sang Core API trên Render
  `https://cinema-core-api-0cjh.onrender.com/api/v1/:path*`.
- Fallback mọi đường dẫn SPA còn lại về `/index.html`.
- Vì frontend và API cùng origin `https://cinema-group11.vercel.app`, cookie
  refresh `refreshToken` (`HttpOnly; Secure; SameSite=Strict;
  Path=/api/v1/auth`) hoạt động bình thường qua bản demo. Khi đổi URL Core API,
  phải cập nhật rewrite trong `vercel.json` rồi deploy lại Vercel.

Render (khu vực Singapore, gói free) chạy ba Docker web service và một PostgreSQL
17 dùng chung hạ tầng với ba logical database `cinema_core`, `cinema_payment`,
`cinema_notification`:

| Service | Render service | Dockerfile | Health check |
| --- | --- | --- | --- |
| Core API | `cinema-core-api` (`srv-dcom9qdckfvc7395lft0`) | `services/api/Dockerfile` | `/api/v1/health` |
| Payment | `cinema-payment-service` (`srv-dcom9qvlk1mc73fcato0`) | `services/payment/Dockerfile` | `/health` |
| Notification | `cinema-notification-service` (`srv-dcom9rl6e07s73b8ml50`) | `services/notification/Dockerfile` | `/health` |
| PostgreSQL 17 | `cinema-db` (`dpg-dcom8oei0phs73bjn0jg-a`) | — | — |

Notification Service trên Render bật `EMBEDDED_MAILPIT=true`: Docker image chứa
binary Mailpit, entrypoint khởi động Mailpit với HTTP ở `127.0.0.1:8025` và SMTP
trên Unix socket `/tmp/mailpit-smtp.sock`, chờ Mailpit sẵn sàng rồi mới chạy
service. Worker tự kết nối socket này qua `MAIL_SMTP_SOCKET`; không mở cổng SMTP
TCP nên probe nội bộ của Render (gửi HTTP `HEAD` tới mọi cổng TCP đang lắng nghe)
không thể chạm vào SMTP và không còn sinh log/toast lỗi cú pháp. Express proxy
UI/API Mailpit ra root của service và yêu cầu HTTP Basic Auth; `/health` và
`/internal/*` vẫn là endpoint riêng của service. Local Docker Compose không đặt
biến này và vẫn dùng container Mailpit riêng như trước.

Các service Render đang theo nhánh `main` với `autoDeployTrigger: off`. Sau khi
push code, cần deploy thủ công trên Render
Dashboard (Manual Deploy → Deploy latest commit) hoặc gọi API:

```bash
curl -X POST \
  -H "Authorization: Bearer $RENDER_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"clearCache":"do_not_clear"}' \
  "https://api.render.com/v1/services/<service-id>/deploys"
```

Vercel cấu hình bằng `vercel.json` ở root repository và liên kết GitHub. Push lên
nhánh production của Vercel để tự động deploy SPA; nếu deploy từ nhánh khác, cần
gán alias production `cinema-group11.vercel.app`.

## 2. Biến môi trường

Không ghi giá trị secret vào tài liệu, mã nguồn hoặc log. Mỗi môi trường dùng bộ
secret riêng; JWT, guest token, QR, webhook, API key tối thiểu 32 byte và Ed25519
keypair riêng. Các biến dưới đây được cấu hình trong Render Dashboard.

### Core API

- `DATABASE_URL`: connection string tới logical database `cinema_core`.
- `NODE_ENV=production`, `HOST=0.0.0.0`, `PORT=10000`.
- `PUBLIC_APP_URL=https://cinema-group11.vercel.app`.
- `CORS_ORIGINS=https://cinema-group11.vercel.app`.
- `JWT_SECRET`, `GUEST_TOKEN_SECRET`, `TICKET_QR_SECRET`,
  `PAYMENT_WEBHOOK_SECRET`.
- `PAYMENT_SERVICE_URL=https://cinema-payment-service-rssu.onrender.com`.
- `NOTIFICATION_SERVICE_URL=https://cinema-notification-service-l4hz.onrender.com`.
- `PAYMENT_SERVICE_API_KEY`, `NOTIFICATION_SERVICE_API_KEY`.
- `CORE_SERVICE_PRIVATE_KEY`, `CORE_SERVICE_PUBLIC_KEY`.
- `TRUST_PROXY_HOPS=4`: số hop proxy tin cậy để `express-rate-limit` lấy đúng IP
  client từ chuỗi Vercel → Render. Không đặt biến này khi chạy local; đổi giá trị
  nếu topology proxy thay đổi. Thiếu biến này, mọi client qua Vercel dùng chung
  một bucket giới hạn đăng nhập/giữ ghế/tra cứu/soát vé.
- `BOOKING_HOLD_RATE_LIMIT=10` (mặc định 10).

### Payment Service

- `PAYMENT_DATABASE_URL`: connection string tới logical database `cinema_payment`.
- `NODE_ENV=production`, `PAYMENT_HOST=0.0.0.0`, `PAYMENT_PORT=10000`.
- `PUBLIC_APP_URL=https://cinema-group11.vercel.app`.
- `CORE_API_INTERNAL_URL=https://cinema-core-api-0cjh.onrender.com`.
- `PAYMENT_SERVICE_API_KEY`, `CORE_SERVICE_PUBLIC_KEY`,
  `PAYMENT_WEBHOOK_SECRET`.
- `SEPAY_ENV=sandbox`, `SEPAY_MERCHANT_ID`, `SEPAY_SECRET_KEY`,
  `SEPAY_IPN_SECRET` (hai secret SePay là hai giá trị khác nhau).
- `SEPAY_SUCCESS_URL` (tùy chọn): mặc định là root của `PUBLIC_APP_URL`.

### Notification Service

- `NOTIFICATION_DATABASE_URL`: connection string tới `cinema_notification`.
- `NODE_ENV=production`, `NOTIFICATION_HOST=0.0.0.0`,
  `NOTIFICATION_PORT=10000`.
- `NOTIFICATION_SERVICE_API_KEY`, `CORE_SERVICE_PUBLIC_KEY`.
- `EMBEDDED_MAILPIT=true`, `MAIL_FROM`: chạy Mailpit ngay trong container
  Notification; worker gửi thư qua Unix socket nội bộ do entrypoint tự tạo.
- `MAILPIT_UI_USER`, `MAILPIT_UI_PASSWORD` (tối thiểu 12 ký tự): bảo vệ UI/API
  Mailpit bằng HTTP Basic Auth. `MAILPIT_UI_URL` tùy chọn, mặc định
  `http://127.0.0.1:8025`.
- Gói free của Render vẫn chặn SMTP ra ngoài (25/465/587), vì vậy Mailpit nhúng
  chỉ nhận thư nội bộ trong container để xem demo, không gửi mail thật. Muốn gửi
  email thật cần nhà cung cấp qua HTTPS API (hoặc hạ tầng cho phép SMTP).

## 3. Database, migration và seed

PostgreSQL trên Render tạo một database mặc định khi khởi tạo. Với bản demo này,
ba logical database `cinema_core`, `cinema_payment`, `cinema_notification` được
tạo trong cùng instance và dùng chung user do Render cấp.

- Payment và Notification tự chạy migration khi service khởi động
  (`db.migrate.latest()` trong `server.js`).
- Core API không tự chạy migration khi khởi động. Chạy migration từ repository
  bằng connection string bên ngoài của Render. Node `pg` cần thêm
  `?uselibpqcompat=true&sslmode=require` cho kết nối ngoài:

  ```bash
  DATABASE_URL='postgresql://USER:PASSWORD@HOST/cinema_core?uselibpqcompat=true&sslmode=require' \
    npm run db:migrate --workspace @cinema/api
  ```

- Để nạp dataset demo (30 phim, 3 rạp, 48 suất chiếu, 24 booking, 15 tài khoản,
  20 payment session), chạy hai lệnh với cùng đường dẫn manifest. Lệnh seed yêu cầu
  `DEMO_SEED_ENABLED=true` và `NODE_ENV` khác `production`, cùng các biến tài
  khoản demo (`DEMO_ADMIN_*`, `DEMO_MANAGER_*`, `DEMO_STAFF_*`,
  `DEMO_CUSTOMER_PASSWORD`) và `TICKET_QR_SECRET` trùng với Core API:

  ```bash
  DATABASE_URL='.../cinema_core?uselibpqcompat=true&sslmode=require' \
  DEMO_SEED_ENABLED=true \
  DEMO_PAYMENT_MANIFEST=/tmp/cinema-payment-manifest.json \
  NODE_ENV=development \
  npm run db:seed:demo --workspace @cinema/api

  PAYMENT_DATABASE_URL='.../cinema_payment?uselibpqcompat=true&sslmode=require' \
  DEMO_SEED_ENABLED=true \
  DEMO_PAYMENT_MANIFEST=/tmp/cinema-payment-manifest.json \
  NODE_ENV=development \
  npm run db:seed:demo --workspace @cinema/payment-service
  ```

  Core seed ghi manifest sau khi hoàn tất transaction; Payment seed đọc lại
  manifest và tự chạy migration trước khi ghi 20 phiên thanh toán. Không dùng
  production database cho kiểm thử và không để lộ connection string hoặc mật
  khẩu demo.

Sau khi migration/seed xong, tắt external access của PostgreSQL trên Render
(Access Control → xóa allowlist `0.0.0.0/0`) hoặc chỉ cho phép IP quản trị tạm
thời khi bảo trì. Các service Render kết nối bằng internal connection string.

## 4. Xác minh đã thực hiện

Ngày 2026-12-28, các kiểm tra qua URL công khai đều đạt:

- `GET /`, `/showtimes`, `/api-docs` (Swagger UI render), `/docs/openapi.json`
  và `/api/v1/health` trả HTTP 200; catalog trả 30 phim.
- Core API, Payment và Notification health trả HTTP 200.
- Đăng nhập demo bằng bốn vai trò Customer, Admin, Manager và Staff thành công;
  SPA hiển thị lịch sử đặt vé của Customer.
- Refresh cookie hoạt động qua Vercel rewrite; xoay vòng token, phát hiện dùng lại
  token cũ trả 401, đăng xuất xóa cookie và origin lạ trả 403.
- Luồng giữ ghế → cập nhật liên hệ → tạo payment session → IPN SePay ký hợp lệ
  gửi trực tiếp tới Payment Service trên Render → booking `confirmed` → 2 vé QR
  đã thành công; payment webhook outbox ghi `sent`.
- POST `/webhooks/sepay` thiếu `X-Secret-Key` trả 401 `INVALID_IPN_SECRET`.
- Rate limit đăng nhập tách đúng theo IP client sau khi cấu hình
  `TRUST_PROXY_HOPS=4`; log Render không còn cảnh báo `ERR_ERL_*`.
- Mailpit nhúng trong Notification Service nhận thư qua SMTP nội bộ trên Unix
  socket `/tmp/mailpit-smtp.sock`; UI ở root service yêu cầu Basic Auth, trả 401
  khi thiếu thông tin và 200 sau khi đăng nhập; `/health` vẫn công khai. Email xác thực /
  đặt lại mật khẩu và email booking được worker chuyển trạng thái `sent` và hiển
  thị trong hộp thư Mailpit trên Render.

Chưa xác minh trong lần triển khai này: callback tự động từ dashboard SePay
(hiện mới kiểm tra bằng IPN ký hợp lệ gửi trực tiếp), thanh toán trên trang hosted
checkout và check-in qua giao diện cloud.

## 5. Giới hạn và lưu ý vận hành

- **Hết hạn PostgreSQL free:** instance `cinema-db` hết hạn lúc
  `2027-01-26T19:17:53Z`. Sau thời điểm này Render có thể xóa database; cần nâng
  cấp hoặc sao lưu/khởi tạo lại dữ liệu trước hạn.
- **Cold start:** web service free ngủ sau khoảng 15 phút không có request; request
  đầu tiên có thể mất vài chục giây và có thể timeout ở lớp gọi ngoài. Các service
  dùng chung hạn mức 750 instance-hours/tháng của tài khoản free.
- **Mailpit nhúng chỉ là hộp thư demo:** Render free chặn SMTP ra ngoài nên
  email không rời khỏi container và không gửi thật tới khách. Hộp thư Mailpit
  lưu trong RAM, mất khi service ngủ sau ~15 phút không có request, restart hoặc
  redeploy; cần mở UI ngay sau khi gửi nếu muốn xem. Không bật Mailpit công khai
  khi chưa có Basic Auth và không dùng cho production.
- **SePay IPN:** cần đăng ký URL
  `https://cinema-payment-service-rssu.onrender.com/webhooks/sepay` trong SePay
  Dashboard với cùng `SEPAY_IPN_SECRET` để hosted checkout tự gọi IPN. Redirect
  trên trình duyệt không xác nhận thanh toán.
- **Bảo mật secret:** secret cloud nằm trong biến môi trường Vercel/Render hoặc
  file tạm quyền `0600` ngoài repository; không commit `.env`, mật khẩu demo, API
  key hay connection string.
- **Phạm vi:** repository chưa có `render.yaml`/blueprint; ba service và database
  được tạo cấu hình thủ công theo bảng ở mục 1. Nếu đổi tên miền hoặc URL service,
  cập nhật đồng thời `vercel.json`, `PUBLIC_APP_URL`, `CORS_ORIGINS`, URL service
  giữa Core/Payment/Notification và URL IPN SePay.
