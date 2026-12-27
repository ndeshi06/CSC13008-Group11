# Hướng dẫn phát triển

Các lệnh trong tài liệu này chạy từ thư mục gốc repository, trừ khi có ghi chú
khác. Nếu chỉ muốn chạy toàn bộ ứng dụng để demo, xem [Runbook demo](demo-runbook.md).

## Yêu cầu

- Node.js 22.12+ và npm 10+.
- Docker Compose v2.24.4 trở lên nếu chạy PostgreSQL hoặc toàn bộ hệ thống bằng Docker.

## Chạy frontend ở chế độ phát triển

Cài dependency và tạo cấu hình Vite local. Dùng Core API và database từ Compose:

```bash
bash scripts/create-demo-env.sh
npm ci
docker compose up -d --build --wait
npm run dev
```

Vite chạy tại `http://127.0.0.1:5173` và proxy `/api/v1` sang Core API tại cổng
3000. Compose giữ database, Payment Service và Notification Service chạy trong
nền. Chờ `core-db-init` hiện `Exited (0)` và các service khác `healthy`.

Nếu chỉ cần mở bản Compose đã build, dùng `http://localhost:8080` và không cần
chạy `npm run dev`. Nếu cần chạy Core API trực tiếp trên host, xem
[hướng dẫn cấu hình API](../services/api/README.md). Script tạo `services/api/.env`
với thông tin xác thực và service keys từ root `.env`. Không đặt secret trong
`VITE_*`. Khi thử checkout từ Vite, đặt `PUBLIC_APP_URL=http://127.0.0.1:5173`
trong root `.env` rồi chạy lại Compose để SePay quay về đúng frontend.

Compose mặc định dùng project `cinema-dev`. Dùng `docker compose ps -a`,
`docker compose logs core-api`, `docker compose restart core-api` và
`docker compose down --remove-orphans` để kiểm tra và vận hành project.
Khi thay đổi `.env`, chạy lại `docker compose up -d --wait` để áp dụng cấu hình.
Project demo và integration dùng cổng cùng volume riêng. Xem [bảng cổng](../README.md#các-môi-trường-compose).

## Migration và seed

Khi chạy database CLI trực tiếp trên máy, kiểm tra cấu hình `PG*` hoặc
`DATABASE_URL` trong `services/api/.env` để kết nối đúng PostgreSQL. Sau đó chạy
các lệnh trong workspace Core API:

```bash
npm run db:check --workspace @cinema/api
npm run db:migrate --workspace @cinema/api
npm run db:seed --workspace @cinema/api
```

`db:check` kiểm tra kết nối và in `statement_timeout` (mặc định 5000 ms). Khi
database được cấu hình, API kiểm tra kết nối trước khi mở HTTP port.

`db:rollback` hoàn tác batch migration gần nhất. Một số migration xóa bảng và
dữ liệu khi rollback; chỉ dùng trên database dev/test sau khi đã kiểm tra batch:

```bash
npm run db:rollback --workspace @cinema/api
```

Muốn tạo dataset nhiều phim, rạp, suất chiếu và booking cho demo, dùng hướng dẫn
trong [Runbook demo](demo-runbook.md), không thay seed mặc định của Compose.

## Kiểm thử

Chạy các test không cần PostgreSQL riêng:

```bash
npm run lint
npm run contract:lint
npm run test:api
npm run test:web
npm run test:e2e
```

`test:e2e` tự khởi chạy Vite và kiểm tra điều hướng, tải lại route, lỗi 404 và
bố cục ở các kích thước màn hình. Cài Chromium nếu máy chưa có:

```bash
npx playwright install chromium
```

### Test database PostgreSQL

Test PostgreSQL dùng database `cinema_core_test` riêng; test tự tạo/xóa schema
nhưng không tự tạo database. Ví dụ tạo database riêng bằng Compose ở cổng 15432:

```bash
bash scripts/integration-compose.sh up -d --wait core-db
bash scripts/integration-compose.sh \
  exec -T core-db createdb -U cinema cinema_core_test
```

Nếu báo database đã tồn tại thì bỏ qua lệnh `createdb`. Chạy test với
`TEST_DATABASE_URL` dùng user/password PostgreSQL local trong `.env`:

```bash
TEST_DATABASE_URL=postgresql://cinema:YOUR_LOCAL_PASSWORD@127.0.0.1:15432/cinema_core_test npm run test:db
```

Thay `YOUR_LOCAL_PASSWORD` bằng mật khẩu thật của `CORE_DB_PASSWORD`; không dùng
nguyên chuỗi ví dụ. Nếu mật khẩu có ký tự đặc biệt, URL-encode phần mật khẩu.
Không dán URL có password vào issue, chat hoặc log. Không dùng database production.

`database "cinema_core_test" does not exist` nghĩa là chưa tạo database.
`ECONNREFUSED` nghĩa là PostgreSQL chưa chạy hoặc cổng host chưa đúng.

### E2E với Core API và PostgreSQL thật

Dùng cùng database test riêng. Test chạy Core API và frontend ở cổng riêng:

```bash
INTEGRATION_API_PORT=3300 INTEGRATION_WEB_PORT=5176 \
TEST_DATABASE_URL=postgresql://cinema:YOUR_LOCAL_PASSWORD@127.0.0.1:15432/cinema_core_test \
npm run test:e2e:integration
```

### E2E Payment và Notification trên Compose

Chạy `bash scripts/integration-compose.sh` để khởi động stack W4-05, sau đó
`npm run test:e2e:compose-integration`. Lệnh `bash scripts/integration-compose.sh
down --remove-orphans` dừng stack và giữ lại dữ liệu. Xem README để đổi cổng
hoặc project name cho suite này.

## Lọc lịch chiếu

Endpoint `GET /api/v1/showtimes` nhận các bộ lọc `movieId`, `cinemaId`, `date`,
`format`, `timeFrom` và `timeTo`. Ví dụ tìm suất 3D bắt đầu từ 15:00 đến 17:00:

```bash
curl -G http://localhost:3000/api/v1/showtimes \
  --data-urlencode 'format=3D' \
  --data-urlencode 'timeFrom=15:00' \
  --data-urlencode 'timeTo=17:00'
```

`date` dùng định dạng `YYYY-MM-DD` theo `Asia/Ho_Chi_Minh`; timestamp trong
response là UTC. `pageSize` mặc định là 20 và tối đa 100. Xem đầy đủ schema và
response trong [OpenAPI Core API](api/openapi.json).

## Build frontend

```bash
npm run build
npm run preview
```

`preview` phục vụ build tại `http://127.0.0.1:4173`. Host triển khai SPA cần
rewrite đường dẫn frontend về `index.html` để tải trực tiếp và refresh route.
Swagger UI ở đường dẫn `/api-docs`, đọc contract từ `/docs/openapi.json`; Vite
phục vụ sẵn file OpenAPI trong `dev`, `preview` và `build`.

## Triển khai cloud

Bản demo công khai chạy trên Vercel (SPA/Swagger UI) và Render (Core API,
Payment, Notification, PostgreSQL 17). Xem
[Hướng dẫn triển khai Vercel + Render](deployment.md) để biết URL, biến môi
trường, migration/seed, cách deploy lại và các giới hạn của gói miễn phí.
