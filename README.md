# Cinema Ticket Booking System · Nhóm 11

React SPA và ba dịch vụ Express theo kiến trúc SOA cho đồ án CSC13008.

Để chạy toàn bộ hệ thống từ một checkout mới, xem [Môi trường demo bằng Docker Compose](#môi-trường-demo-bằng-docker-compose).

## Khởi chạy frontend

Yêu cầu: Node.js 22.12+ trong nhánh 22 LTS (đã kiểm tra trên 22.23.4), npm 10+.
Chạy các lệnh sau **từ thư mục gốc repo**:

```bash
npm ci
cp apps/web/.env.example apps/web/.env.local
npm run dev
```

Mở http://127.0.0.1:5173. Vite tự proxy `/api/v1` sang Core API ở
`http://127.0.0.1:3000` cho cả `dev` và `preview`.
`VITE_API_BASE_URL` mặc định là `/api/v1` cho tích hợp cùng origin; có thể đổi sang
URL công khai khi triển khai. Không đặt secret trong biến `VITE_*`.

```bash
npm run lint
npm run contract:lint
npm run build
npm run preview
```

`preview` phục vụ bản build ở http://127.0.0.1:4173, cần chạy `build` trước.
Nếu cổng bận, Vite báo lỗi. Để chạy ở cổng khác, ví dụ `5174`, chạy
`npm run dev -- --port 5174` và đặt `PUBLIC_APP_URL=http://127.0.0.1:5174` trong
`services/api/.env` và `services/payment/.env` khi chạy các service trực tiếp.
Khởi động lại hai service và mở đúng địa chỉ trong `PUBLIC_APP_URL`.
Core API dùng origin này để cho phép các request qua Vite proxy. Payment Service
dùng URL này để chuyển trình duyệt về frontend sau khi checkout qua SePay.

Dùng `CORS_ORIGINS` cho các origin bổ sung, phân tách bằng dấu phẩy. Mỗi origin
phải khớp giao thức, hostname và cổng trong trình duyệt, ví dụ `http://localhost:5174`.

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

### Tra lịch chiếu

`GET /api/v1/showtimes` hỗ trợ kết hợp `movieId`, `cinemaId`, `date`, `format`,
`timeFrom` và `timeTo`. Sau khi chạy seed, thử lọc các suất 3D buổi chiều:

```bash
curl -G http://localhost:3000/api/v1/showtimes \
  --data-urlencode 'format=3D' \
  --data-urlencode 'timeFrom=15:00' \
  --data-urlencode 'timeTo=17:00'

curl -i 'http://localhost:3000/api/v1/showtimes?date=2026-02-29'
```

`date` là ngày lịch `YYYY-MM-DD` tại `Asia/Ho_Chi_Minh`. Ví dụ, `2026-12-15`
lọc `starts_at` từ `2026-12-14T17:00:00.000Z` (bao gồm) đến
`2026-12-15T17:00:00.000Z` (loại trừ). Mỗi cận `HH:mm` dùng được độc lập và bao
gồm cả phút đã nhập. Khi bỏ `date`, lọc theo giờ địa phương của từng ngày. Nếu
`timeFrom` lớn hơn `timeTo`, API trả `400 BAD_REQUEST`. Timestamp trả về dùng UTC.

API lấy các suất `on_sale` chưa bắt đầu, thuộc phim `now_showing` hoặc
`coming_soon` và phòng hoạt động có hỗ trợ định dạng chiếu. `fromPrice` là giá
VND thấp nhất trong các bảng giá đang hoạt động áp dụng cho loại ghế đang hoạt
động trong phòng. Suất thiếu giá áp dụng bị loại.

Kết quả sắp xếp theo thời điểm bắt đầu rồi ID. `page` mặc định là 1, `pageSize`
mặc định là 20 và tối đa 100. `pagination.total` đếm toàn bộ suất khớp trước
phân trang. API trả `data: []` khi không khớp hoặc trang vượt phạm vi. Xem
[ví dụ JSON thành công và lỗi trong OpenAPI](docs/api/openapi.json).

## PostgreSQL cho Core API

Với Docker Compose, chạy từ thư mục gốc:

```bash
bash scripts/create-demo-env.sh  # Chỉ chạy lần đầu khi chưa có .env ở root
cp services/api/.env.example services/api/.env
docker compose up -d --build core-db core-db-init
docker compose wait core-db-init
docker compose logs core-db-init
```

`core-db` chạy PostgreSQL 17 tại `127.0.0.1:5432`. Sau khi database sẵn sàng,
`core-db-init` chạy migration và seed rồi thoát với mã `0`. Kiểm tra mã thoát bằng
`docker compose ps -a core-db-init`. Khi chạy Core API trực tiếp trên máy, đặt mật khẩu
và cổng từ `.env` gốc vào `DATABASE_URL` trong `services/api/.env`. Mật khẩu chứa ký tự đặc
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
chúng. Chạy lại seed để bổ sung các bản ghi demo còn thiếu và dời các suất demo
đã qua còn ở trạng thái `on_sale` sang lịch tương lai.
[Kiểm thử PostgreSQL](#kiểm-thử-postgresql) dùng database riêng và được chạy trong CI.
[ERD và các quyết định cần review](docs/database-erd.md).

## Môi trường demo bằng Docker Compose

Yêu cầu Docker Compose v2, Bash và OpenSSL. Từ thư mục gốc repo, tạo `.env` khi
chưa có file rồi chạy stack:

```bash
bash scripts/create-demo-env.sh
docker compose up -d --build
docker compose ps -a
docker compose logs core-db-init
```

Script tạo mật khẩu PostgreSQL, secret cho Core API và các service, cùng thông tin
đăng nhập admin, manager và staff trong `.env`. Nếu đã có `.env`, đối chiếu với
[.env.example](.env.example) và bổ sung mục còn trống. Giữ mật khẩu PostgreSQL
khớp với volume đang dùng. Giá trị PEM trong `.env` cần nằm trong nháy đơn và dùng
chuỗi `\n` cho mỗi chỗ xuống dòng. Giữ `.env` và khóa riêng ngoài repo và log.

| Thành phần | URL mặc định |
| --- | --- |
| Web demo | [http://localhost:8080](http://localhost:8080) |
| Core API qua web | [http://localhost:8080/api/v1/health](http://localhost:8080/api/v1/health) |
| Core API trực tiếp | [http://localhost:3000/api/v1/health](http://localhost:3000/api/v1/health) |
| OpenAPI Core API | [http://localhost:8080/docs/openapi.json](http://localhost:8080/docs/openapi.json) |
| Mailpit | [http://localhost:8025](http://localhost:8025) |

Các cổng trên máy có thể đổi qua `WEB_PORT`, `CORE_API_PORT`, `CORE_DB_PORT`,
`PAYMENT_PORT` và `MAILPIT_PORT`. Nếu để trống `PUBLIC_APP_URL` trong `.env` ở root, Compose dùng
`http://localhost:${WEB_PORT}` cho CORS, link email và URL trở về sau khi checkout
qua SePay. Khi dùng tên miền HTTPS hoặc chạy Vite riêng, đặt `PUBLIC_APP_URL`
bằng địa chỉ frontend mà trình duyệt mở, ví dụ `http://127.0.0.1:5174`.
Dùng `CORS_ORIGINS` để thêm các origin khác và `SEPAY_SUCCESS_URL` nếu cần
chỉ định riêng URL trở về từ SePay. Nếu `.env` cũ đặt một trong hai URL về cổng
`5173`, cập nhật giá trị hoặc để trống để dùng cổng web của Compose.
Khi test thanh toán qua SePay trong Docker Compose, khai báo `SEPAY_ENV`,
`SEPAY_MERCHANT_ID`, `SEPAY_SECRET_KEY` và `SEPAY_IPN_SECRET` trực tiếp trong
`.env` ở thư mục gốc (không chỉ trong `services/payment/.env`), và **bọc trong dấu
nháy đơn `'...'`** nếu khóa chứa ký tự `$` để tránh Docker Compose nội suy mất biến.
Sau khi sửa `.env`, chạy lại `docker compose up -d --build` để áp dụng cấu hình.

Payment và Notification chạy nội bộ trong Compose. Xem contract tại
[Payment OpenAPI](docs/api/payment-openapi.json),
[Notification OpenAPI](docs/api/notification-openapi.json) và
[service contracts](docs/service-contracts.md).

### Bộ dữ liệu demo mở rộng cho Issue #41

Chế độ `minimal` là mặc định của Compose và dùng fixture nhỏ cho các test hiện tại.
Đặt `SEED_PROFILE=none` để chỉ chạy migration Core. Dùng cấu hình mở rộng bên dưới
trên một project Compose riêng khi cần dữ liệu demo đầy đủ.

1. Tạo `.env` bằng `bash scripts/create-demo-env.sh` nếu chưa có file.
   Với `.env` cũ, bổ sung `DEMO_CUSTOMER_PASSWORD` bằng giá trị sinh từ
   `openssl rand -hex 32` và giữ lại các mật khẩu admin, manager, staff cùng
   `TICKET_QR_SECRET`.
2. Khởi tạo hoặc chạy lại cả hai bước seed.

   ```bash
   DEMO_SEED_ENABLED=true docker compose -p cinema-dataset -f compose.yaml -f compose.demo.yaml up -d --build --wait
   docker compose -p cinema-dataset -f compose.yaml -f compose.demo.yaml logs core-db-init payment-demo-init
   ```

Trên database mới, dataset có 30 phim (15 đang chiếu, 8 sắp chiếu, 7 đã kết thúc),
8 thể loại, 2 rạp với 6 phòng và 576 ghế, 48 suất (42 đang mở bán khi vừa seed),
4.608 bản ghi inventory, 10 combo, 24 booking và 15 tài khoản. Phim dùng poster
minh họa và trailer mẫu từ [Big Buck Bunny](https://peach.blender.org/trailer-page/)
và [Sintel](https://www.youtube.com/watch?v=HOfdboHvshg).

| Luồng demo | Dữ liệu để thử |
| --- | --- |
| Lịch sử đặt vé | `customer01@example.test` đến `customer12@example.test` dùng `DEMO_CUSTOMER_PASSWORD`. |
| Tra cứu vé khách | Mã `CNMDEMO015` và email `guest1@example.test`. |
| QR và check-in | Mở vé `CNMDEMO007` của `customer07@example.test`, rồi check-in bằng tài khoản staff của TP.HCM trong `.env`. |
| Báo cáo | Dùng manager hoặc admin trong `.env`. Chọn khoảng ngày từ hôm qua đến năm ngày sau lúc khởi tạo dataset. |
| Giữ ghế và thanh toán | Chọn suất đang mở bán. Tạo booking và mô phỏng thanh toán qua UI. Booking mẫu có thể xem ngay và seed không gửi email. |

Core ghi dữ liệu trong một transaction rồi xuất manifest payment để Payment Service
kiểm tra và ghi vào database riêng. Nếu bước Payment lỗi sau khi Core thành công,
sửa nguyên nhân và chạy lại lệnh `up` dùng cùng project và cùng `.env`.
Các bước seed giữ lịch của suất đã đặt vé, trạng thái booking, mật khẩu và kết quả check-in.
Giữ nguyên `TICKET_QR_SECRET` giữa các lần chạy để vé đã phát hành còn hiệu lực.
Lịch mở bán được tạo theo giờ Việt Nam lúc seed lần đầu. Dùng reset nếu cần lịch
demo mới sau khi các suất hết hạn.

Khi chạy ngoài Compose, đặt cấu hình Core và Payment cho hai database dev riêng,
bật `DEMO_SEED_ENABLED=true` và đặt cùng một đường dẫn tuyệt đối vào
`DEMO_PAYMENT_MANIFEST` cho hai lệnh seed.

```bash
npm run db:migrate --workspace @cinema/api
npm run db:seed:demo --workspace @cinema/api
npm run db:seed:demo --workspace @cinema/payment-service
```

Chạy `npm run test:db:demo` với `TEST_DATABASE_URL` trỏ đến PostgreSQL 17 dùng cho
kiểm thử để xác minh API, inventory, payment và khả năng chạy lại seed trên các
schema cách ly.

**Reset project demo** sẽ xóa toàn bộ dữ liệu trong các volume của project
`cinema-dataset`. Chỉ chạy khi project này có thể xóa.

```bash
docker compose -p cinema-dataset -f compose.yaml -f compose.demo.yaml down --volumes
DEMO_SEED_ENABLED=true docker compose -p cinema-dataset -f compose.yaml -f compose.demo.yaml up -d --build --wait
```

### Kiểm tra môi trường demo

`core-db-init` phải ở trạng thái `Exited (0)`. Các service còn lại phải `healthy`.
Core API kết nối PostgreSQL qua `core-db:5432` sau khi `core-db-init` hoàn thành
migration và seed.

```bash
curl -fsS http://localhost:8080/api/v1/movies
curl -fsS http://localhost:8080/api/v1/showtimes
curl -fsS http://localhost:8025/readyz
```

Mở `/showtimes` trực tiếp rồi tải lại trang. Chọn một suất còn giờ chiếu, giữ ghế,
checkout với email thử nghiệm và chọn kết quả thanh toán thành công. Trang kết quả
hiện vé QR và Mailpit nhận email xác nhận. Dùng tài khoản demo trong `.env` để thử
đăng nhập theo vai trò. Dùng `docker compose down` để dừng stack và giữ dữ liệu
cho lần chạy tiếp theo.

### Thử luồng giữ ghế

Ví dụ dùng suất demo đang mở bán và ghế A1 đang trống. Lệnh POST in mã HTTP
để tránh ghi token trong đầu ra. Xem payload thành công trong [OpenAPI](docs/api/openapi.json).

```bash
showtime_id=5db5b71b-e7bd-4708-a970-000000000020
hold_key=$(node -e 'console.log(crypto.randomUUID())')

curl -i "http://localhost:3000/api/v1/showtimes/$showtime_id/seats"

hold_demo_seat() {
  curl -sS -o /dev/null -w '%{http_code}\n' http://localhost:3000/api/v1/bookings/holds \
    -H 'Content-Type: application/json' \
    -H "Idempotency-Key: $1" \
    -d "{\"showtimeId\":\"$showtime_id\",\"seatIds\":[\"$2\"]}"
}

hold_demo_seat "$hold_key" 5db5b71b-e7bd-4708-a970-000000000010 # 201, giữ A1
hold_demo_seat "$hold_key" 5db5b71b-e7bd-4708-a970-000000000010 # 201, trả lại hold còn hạn
hold_demo_seat "$hold_key" 5db5b71b-e7bd-4708-a970-000000000011 # 409 IDEMPOTENCY_CONFLICT
```

GET trả `200` với sơ đồ ghế và giá đọc từ PostgreSQL. POST giữ được toàn bộ ghế
trong một giao dịch với thời hạn 5 phút hoặc trả lỗi. Key mới yêu cầu giữ ghế
đang có người giữ sẽ nhận `409 SEAT_UNAVAILABLE`. Khi gửi lại cùng key và body
sau khi hold hết hạn và key vẫn còn được lưu, API trả `409 HOLD_EXPIRED`.
[Contract giữ ghế](docs/service-contracts.md#sơ-đồ-ghế-và-giữ-ghế-w3-03)

### Kiểm thử PostgreSQL

`test:db` và `test:e2e:integration` tự tạo/xóa schema test, nhưng không tự tạo
database PostgreSQL. Với PostgreSQL do Docker Compose quản lý, khởi động database
Core và tạo database kiểm thử một lần:

```bash
CORE_DB_PORT=15432 docker compose -p csc13008-w405-integration up -d core-db
CORE_DB_PORT=15432 docker compose -p csc13008-w405-integration \
  exec -T core-db createdb -U cinema cinema_core_test
```

Nếu báo `database "cinema_core_test" already exists`, database đã được tạo và
có thể bỏ qua bước `createdb`. Không dùng database production. Đặt
`TEST_DATABASE_URL` trỏ tới database `cinema_core_test`, dùng user/mật khẩu
PostgreSQL local trong `.env` và cổng `15432`, rồi chạy từ thư mục gốc:

```bash
TEST_DATABASE_URL=postgresql://USER:PASSWORD@127.0.0.1:15432/cinema_core_test npm run test:db
```

Thông báo `database "cinema_core_test" does not exist` nghĩa là database chưa
được tạo; lỗi `ECONNREFUSED` nghĩa là PostgreSQL chưa chạy hoặc host port chưa
đúng. Không chia sẻ giá trị `TEST_DATABASE_URL` vì nó chứa mật khẩu.

Bộ test tạo schema riêng cho mỗi lần chạy và dọn schema đó khi kết thúc.
Khi nâng cấp từ migration catalog ban đầu, migration tiếp theo tự bổ sung poster
mặc định cho phim đang thiếu ảnh. Nếu database đã có nhiều bảng giá đang hoạt
động cho cùng rạp, định dạng và loại ghế, chọn một bảng giá giữ hoạt động
trước khi chạy migration.

Chạy E2E với Core API và PostgreSQL thật (không mock API) bằng cùng database test:

```bash
TEST_DATABASE_URL=postgresql://USER:PASSWORD@127.0.0.1:15432/cinema_core_test npm run test:e2e:integration
```

Suite cũng tạo rồi xóa schema riêng. Nếu cổng API/web mặc định đang bận, chọn cổng khác:

```bash
INTEGRATION_API_PORT=3300 INTEGRATION_WEB_PORT=5176 \
TEST_DATABASE_URL=postgresql://USER:PASSWORD@127.0.0.1:15432/cinema_core_test \
npm run test:e2e:integration
```

### Payment + Notification E2E trên Docker Compose

Suite này dùng Core API, Payment Service, Notification Service, PostgreSQL và
Mailpit thật. Khởi động stack riêng đúng project name và host port mà test mặc
định sử dụng; cần bảo đảm cổng `13300` và `18026` đang trống:

```bash
CORE_DB_PORT=15432 CORE_API_PORT=13300 MAILPIT_PORT=18026 \
PAYMENT_PORT=3001 BOOKING_HOLD_RATE_LIMIT=100 \
docker compose -p csc13008-w405-integration up -d --build \
  core-api payment-service notification-service mailpit
npm run test:e2e:compose-integration
```

`docker compose` tự khởi động các PostgreSQL và migration/seed dependency của
các service. Test gửi webhook trực tiếp vào Payment Service trong project
`csc13008-w405-integration`; không đổi project name nếu chưa cập nhật test.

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
- SPA có đăng ký/xác minh email, đăng nhập, refresh, logout, quên/đặt lại mật khẩu, hồ sơ và lịch sử booking.
- Admin quản lý rạp, phòng/ghế, phim/thể loại, giá, combo, suất chiếu và quyền user. Manager/staff chỉ đọc dữ liệu trong cụm rạp được gán; API kiểm tra scope ở server.
- Luồng booking demo gồm giữ ghế, combo, thông tin liên hệ, payment service, webhook HMAC, vé QR, email Mailpit và check-in.
- Core API, Payment Service và Notification Service đều có database, OpenAPI/service contract, health check và retry outbox.
- [Báo cáo test bảo mật W4-03](docs/testing/w4-03-security-report.md) ghi rõ lệnh và test chưa chạy.

## Đường dẫn

| Nhóm | URL |
| --- | --- |
| Khách hàng | `/`, `/movies`, `/movies/:movieId`, `/showtimes`, `/cinemas`, `/booking-lookup` |
| Đặt vé | `/booking/:showtimeId/seats`, `/combos`, `/checkout`, `/payment` (cùng tiền tố `/booking/:showtimeId`) |
| Kết quả | `/bookings/:bookingId/success` |
| Tài khoản | `/auth/login`, `/auth/register`, `/auth/verify-email` (xác thực và thiết lập mật khẩu), `/auth/forgot-password`, `/auth/reset-password`, `/account/profile`, `/account/bookings` |
| Admin | `/admin`, `/admin/cinemas`, `/admin/rooms`, `/admin/movies`, `/admin/genres`, `/admin/showtimes`, `/admin/pricing`, `/admin/combos`, `/admin/bookings`, `/admin/users`, `/admin/reports` |
| Manager | `/manager`, `/manager/showtimes`, `/manager/bookings`, `/manager/reports` |
| Staff | `/staff`, `/staff/showtimes/:showtimeId/attendees` |

Các suất chiếu demo có ID UUID cố định trong seed; chọn suất qua API/frontend rồi đi qua các bước booking.

## Cấu trúc

```text
apps/web/src/
  app/             # route catalog và route objects
  components/ui/   # thành phần giao diện dùng chung
  layouts/         # layout khách hàng/workspace và error boundary
  pages/           # customer, auth, booking flow, workspace operations
  lib/             # tiện ích UI
services/api/                       # Core API Express
services/{payment,notification}/    # dịch vụ thanh toán và thông báo
packages/shared/                    # schema/constants dùng chung về sau
docs/api/openapi.json                # OpenAPI cho core API
e2e/                                # kiểm tra route và responsive
```

Workspace mutations gửi JWT trong bộ nhớ; mọi quyền đều được xác minh lại ở Core API. Booking state không lưu access/guest token vào localStorage.

## API và phối hợp nhóm

- [Phân tích yêu cầu và phạm vi task](docs/requirements-analysis.md)
- [API/service contract và các policy đã chốt cho demo](docs/service-contracts.md)
- [OpenAPI 3.1](docs/api/openapi.json): contract public Core API.
- [Kiến trúc](docs/architecture.md) · [Git workflow](docs/workflow.md)

`npm run contract:lint` kiểm tra đặc tả OpenAPI. W4-03 policies cho hủy vé,
khoảng lịch chiếu và occupancy được ghi trong service contract.

## Triển khai SPA

Build command từ root: `npm ci && npm run build`; output directory: `apps/web/dist`.
Host phải rewrite URL không phải file tĩnh về `index.html` để deep link và refresh hoạt động.
Vercel: chọn Root Directory `apps/web`; file `apps/web/vercel.json` đã có SPA rewrite.
Docker Compose chạy SPA cùng ba Express service, ba PostgreSQL và Mailpit.
