# Cinema Ticket Booking System · Nhóm 11

React SPA và ba dịch vụ Express theo kiến trúc SOA cho đồ án CSC13008.

## Khởi chạy frontend

Yêu cầu: Node.js 22.12+ trong nhánh 22 LTS (đã kiểm tra trên 22.23.4), npm 10+.
Chạy các lệnh sau **từ thư mục gốc repo**:

```bash
npm ci
cp apps/web/.env.example apps/web/.env.local
npm run dev
```

Mở http://127.0.0.1:5173. Frontend hiện chạy độc lập, chưa cần backend hoặc PostgreSQL.
`VITE_API_BASE_URL` là cấu hình công khai dự kiến cho tích hợp; bản khung chưa gọi API.
Không đặt secret trong biến `VITE_*`.

```bash
npm run lint
npm run contract:lint
npm run build
npm run preview
```

`preview` phục vụ bản build ở http://127.0.0.1:4173, cần chạy `build` trước.
Cổng bận thì Vite có thể chọn cổng kế tiếp; xem URL in trong terminal.

## Khởi chạy Core API

Chạy từ thư mục gốc repo:

```bash
npm ci
npm run dev:api
```

API mặc định lắng nghe tại `127.0.0.1:3000`. Đặt `HOST` hoặc `PORT` trong
`services/api/.env` để đổi địa chỉ hoặc cổng. Xem mục PostgreSQL bên dưới để
thiết lập `DATABASE_URL` khi dùng database.
Chạy `npm run start --workspace @cinema/api` để khởi động ở chế độ thường.

Kiểm tra API từ terminal thứ hai:

```bash
curl -i http://localhost:3000/api/v1/health
```

Health trả HTTP 200 và JSON gồm `status: "ok"`, `service: "api"` và `timestamp`
theo ISO 8601 UTC. Dùng endpoint này để kiểm tra tiến trình API và dùng `db:check`
để kiểm tra kết nối PostgreSQL.
Header `X-Request-Id` dùng để đối chiếu phản hồi với log JSON trong terminal.

## PostgreSQL cho Core API

Với Docker Compose, chạy từ thư mục gốc:

```bash
cp .env.example .env
cp services/api/.env.example services/api/.env
docker compose up -d --build
docker compose wait core-db-init
docker compose logs core-db-init
```

`core-db` chạy PostgreSQL 17 tại `127.0.0.1:5432`. Sau khi database sẵn sàng,
`core-db-init` chạy migration và seed rồi thoát với mã `0`. Kiểm tra mã thoát bằng
`docker compose ps -a core-db-init`. Nếu đổi `CORE_DB_PASSWORD` hoặc `CORE_DB_PORT`,
cập nhật `DATABASE_URL` trong `services/api/.env` cho khớp. Mật khẩu chứa ký tự đặc
biệt cần được mã hóa theo cú pháp URL ở biến `DATABASE_URL`. Mật khẩu khởi tạo chỉ
được áp dụng khi volume PostgreSQL còn trống.

Với PostgreSQL 17 đã cài sẵn, tạo database cho Core API và cập nhật
`services/api/.env`. Dùng một database riêng khi kiểm thử. Chạy các lệnh sau từ root:

```bash
npm ci
npm run db:check --workspace @cinema/api
npm run db:migrate --workspace @cinema/api
npm run db:seed --workspace @cinema/api
```

`db:check` xác minh kết nối và in `statement_timeout`. Giá trị mặc định là 5000 ms
và có thể cấu hình qua `DB_STATEMENT_TIMEOUT_MS`. Khi có `DATABASE_URL`, Core API
kiểm tra kết nối trước khi mở cổng HTTP. Dùng
`npm run db:rollback --workspace @cinema/api` để hoàn tác batch migration gần nhất
trên database dev/test. Hoàn tác migration catalog sẽ xóa các bảng và dữ liệu của
chúng. Seed có thể chạy lại để bổ sung các bản ghi demo còn thiếu.
[Kiểm thử PostgreSQL](#kiểm-thử-postgresql) dùng database riêng và được chạy trong CI.
[ERD và các quyết định cần review](docs/database-erd.md).

### Kiểm thử PostgreSQL

Tạo database test riêng trên PostgreSQL 17, rồi chạy từ thư mục gốc:

```bash
TEST_DATABASE_URL=postgresql://USER:PASSWORD@127.0.0.1:5432/cinema_core_test npm run test:db
```

Bộ test tạo schema riêng cho mỗi lần chạy và dọn schema đó khi kết thúc.
Khi nâng cấp từ migration catalog ban đầu, migration tiếp theo tự bổ sung poster
mặc định cho phim đang thiếu ảnh. Nếu database đã có nhiều bảng giá đang hoạt
động cho cùng rạp, định dạng và loại ghế, chọn một bảng giá giữ hoạt động
trước khi chạy migration.

## Kiểm tra route bằng trình duyệt

```bash
npx playwright install chromium
npm run test:e2e
```

Playwright tự chạy Vite ở 5173, kiểm tra truy cập trực tiếp và tải lại mọi route đã khai báo, 404, điều hướng và bố cục 360/768/1280 px. Có thể cần `npx playwright install --with-deps chromium` trên Linux mới.

## Phạm vi hiện tại

- Vite, React 19, JavaScript ES modules, React Router 8 Data Router.
- Tailwind CSS 4; Button theo mẫu shadcn/ui (Radix Slot/CVA), mã nguồn nằm trong repo.
- Layout khách hàng và layout workspace cho admin, manager, staff.
- Trang chủ, các trang tạm, trạng thái lỗi và 404; route module tải lazy.
- Core API Express với endpoint health, cấu hình môi trường, ghi log và xử lý lỗi JSON.
- Contract OpenAPI 3.1, phân tích yêu cầu và smoke test frontend trong CI.

Các trang quản trị/tài khoản hiện là **preview công khai**, chưa có xác thực, API hoặc thao tác nghiệp vụ. Không dùng làm phân quyền production. Không có tính năng thanh toán/đặt vé thật ở milestone này.

## Đường dẫn

| Nhóm | URL |
| --- | --- |
| Khách hàng | `/`, `/movies`, `/movies/:movieId`, `/showtimes`, `/cinemas`, `/booking-lookup` |
| Đặt vé | `/booking/:showtimeId/seats`, `/combos`, `/checkout`, `/payment` (cùng tiền tố `/booking/:showtimeId`) |
| Kết quả | `/bookings/:bookingId/success` |
| Tài khoản | `/auth/login`, `/auth/register`, `/auth/verify-email`, `/auth/forgot-password`, `/auth/reset-password`, `/account/profile`, `/account/bookings` |
| Admin | `/admin`, `/admin/cinemas`, `/admin/rooms`, `/admin/movies`, `/admin/showtimes`, `/admin/pricing`, `/admin/combos`, `/admin/bookings`, `/admin/users`, `/admin/reports` |
| Manager | `/manager`, `/manager/showtimes`, `/manager/bookings`, `/manager/reports` |
| Staff | `/staff`, `/staff/showtimes/:showtimeId/attendees` |

Ví dụ: http://127.0.0.1:5173/booking/demo-showtime/seats. ID demo chỉ phục vụ trang tạm; API contract yêu cầu UUID thật.

## Cấu trúc

```text
apps/web/src/
  app/             # route catalog và route objects
  components/ui/   # thành phần giao diện dùng chung
  layouts/         # layout khách hàng/workspace và error boundary
  pages/           # home, placeholder, 404
  lib/             # tiện ích UI
services/api/                       # Core API Express
services/{payment,notification}/    # dịch vụ thanh toán và thông báo
packages/shared/                    # schema/constants dùng chung về sau
docs/api/openapi.json                # contract FE/core API dạng draft
e2e/                                # kiểm tra route và responsive
```

Khi nhận task tính năng: thay route tạm trong `apps/web/src/app/router.jsx` bằng module riêng, giữ layout và URL đã thống nhất. `handle` chứa title/description; `routes.js` là danh mục màn hình. Khi làm booking, dùng Context + useReducer cho lựa chọn trong luồng; server state dùng TanStack Query, bộ lọc nằm trên URL. Chưa thêm thư viện chưa dùng như form/query vào bundle của shell.

## API và phối hợp nhóm

- [Phân tích yêu cầu và phạm vi task](docs/requirements-analysis.md)
- [API/service contract, ví dụ, chính sách cần review](docs/service-contracts.md)
- [OpenAPI 3.1](docs/api/openapi.json): import file vào Swagger Editor/Postman để đọc hoặc sinh client sau khi nhóm chốt.
- [Kiến trúc](docs/architecture.md) · [Git workflow](docs/workflow.md)

Health là endpoint đầu tiên của Core API. Các endpoint nghiệp vụ trong OpenAPI
đang ở dạng draft. `npm run contract:lint` kiểm tra đặc tả OpenAPI.

## Triển khai SPA

Build command từ root: `npm ci && npm run build`; output directory: `apps/web/dist`.
Host phải rewrite URL không phải file tĩnh về `index.html` để deep link và refresh hoạt động.
Vercel: chọn Root Directory `apps/web`; file `apps/web/vercel.json` đã có SPA rewrite.
Docker Compose hiện cung cấp database cho Core API. Compose cho cả hệ thống,
SSR share page và triển khai backend nằm ở các task sau.
