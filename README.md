# Cinema Ticket Booking System

Ứng dụng đặt vé xem phim của Nhóm 11, gồm React SPA, Core API, Payment Service,
Notification Service và PostgreSQL. Các service được triển khai và quản lý bằng
Docker Compose; bản demo công khai chạy trên Vercel và Render.

## 1. Bắt đầu nhanh

### Yêu cầu môi trường

- Docker Compose v2.24.4 trở lên (hỗ trợ thay danh sách cổng bằng `!override`).
- Bash.
- OpenSSL.
- Node.js và npm (nếu muốn chạy frontend riêng để phát triển).

Chạy các lệnh sau từ thư mục gốc repository:

```bash
# Tạo các file cấu hình môi trường còn thiếu
bash scripts/create-demo-env.sh

# Khởi chạy hệ thống
docker compose up -d --build --wait

# Kiểm tra trạng thái các container
docker compose ps -a
```

Chờ các container chạy lâu dài chuyển sang trạng thái `healthy`.

`core-db-init` là job khởi tạo database nên trạng thái đúng là `Exited (0)`.

Compose mặc định sử dụng bộ seed nhỏ phục vụ phát triển và kiểm thử. Nếu cần\
dataset đầy đủ cho buổi demo, xem mục Dataset demo mở rộng.

### Các môi trường Compose

| Môi trường | Project mặc định | Lệnh khởi chạy | Web | Core API | Payment | Core DB | Mailpit |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Development | `cinema-dev` | `docker compose up -d --build --wait` | 8080 | 3000 | 3001 | 5432 | 8025 |
| Demo | `cinema-demo` | `bash scripts/demo-compose.sh` | 9080 | 13000 | 13001 | 15433 | 18025 |
| Integration W4-05 | `csc13008-w405-integration` | `bash scripts/integration-compose.sh` | — | 13300 | 13301 | 15432 | 18026 |

Development dùng `compose.yaml`. Hai script tương ứng ghép thêm
`compose.demo.yaml` và `compose.integration.yaml`. Mỗi project có network và
volume riêng. Cổng ở bảng là cổng loopback trên host. Giao tiếp trong mạng
Compose dùng service hostname và cổng của container.

Dùng cùng cấu hình và tên project khi chạy `ps -a`, `logs`, `restart` hoặc
`down --remove-orphans`. Ví dụ `bash scripts/demo-compose.sh logs core-api`.
Với project cũ, dùng đúng tên đã khởi chạy qua `-p` nếu cần tiếp tục dùng volume
cũ. Kiểm tra `docker compose ls -a` trước khi dừng project cũ đang chiếm cổng.

### **Địa chỉ truy cập**

| Thành phần        | Địa chỉ                                                                                                   |
| ----------------- | --------------------------------------------------------------------------------------------------------- |
| Ứng dụng          | [http://localhost:8080](http://localhost:8080?utm_source=chatgpt.com)                                     |
| Kiểm tra Core API | [http://localhost:8080/api/v1/health](http://localhost:8080/api/v1/health?utm_source=chatgpt.com)         |
| Swagger UI        | [http://localhost:8080/api-docs](http://localhost:8080/api-docs?utm_source=chatgpt.com)                   |
| Tài liệu Core API | [http://localhost:8080/docs/openapi.json](http://localhost:8080/docs/openapi.json?utm_source=chatgpt.com) |
| Mailpit           | [http://localhost:8025](http://localhost:8025?utm_source=chatgpt.com)                                     |

### **Bản demo công khai (Vercel + Render)**

Bản demo cloud chạy độc lập với máy local: React SPA và Swagger UI được phục vụ
trên Vercel, còn Core API, Payment Service, Notification Service và PostgreSQL 17
chạy trên Render (khu vực Singapore):

| Thành phần                | URL công khai                                                                                          |
| ------------------------- | ------------------------------------------------------------------------------------------------------ |
| Ứng dụng (SPA)            | [https://cinema-group11.vercel.app](https://cinema-group11.vercel.app)                                 |
| Swagger UI                | [https://cinema-group11.vercel.app/api-docs](https://cinema-group11.vercel.app/api-docs)               |
| Kiểm tra Core API         | [https://cinema-group11.vercel.app/api/v1/health](https://cinema-group11.vercel.app/api/v1/health)     |
| OpenAPI JSON              | [https://cinema-group11.vercel.app/docs/openapi.json](https://cinema-group11.vercel.app/docs/openapi.json) |
| Core API trực tiếp        | [https://cinema-core-api-0cjh.onrender.com/api/v1/health](https://cinema-core-api-0cjh.onrender.com/api/v1/health)       |
| Payment Service health    | [https://cinema-payment-service-rssu.onrender.com/health](https://cinema-payment-service-rssu.onrender.com/health)       |
| Notification Service health | [https://cinema-notification-service-l4hz.onrender.com/health](https://cinema-notification-service-l4hz.onrender.com/health) |
| Mailpit cloud (Basic Auth) | [https://cinema-notification-service-l4hz.onrender.com/](https://cinema-notification-service-l4hz.onrender.com/) |

`vercel.json` cấu hình Vercel build `apps/web`, phục vụ `/docs/openapi.json` và
rewrite `/api/v1/*` sang Core API trên Render. Nhờ cùng origin, cookie refresh
`HttpOnly; Secure; SameSite=Strict; Path=/api/v1/auth` hoạt động qua bản demo mà
không cần cấu hình tunnel. Chi tiết kiến trúc, biến môi trường, migration/seed,
cách deploy và giới hạn của gói miễn phí nằm trong
[Hướng dẫn triển khai](docs/deployment.md).

Tài khoản demo dùng các email như mục
[Dữ liệu phục vụ các kịch bản demo](#dữ-liệu-phục-vụ-các-kịch-bản-demo); mật
khẩu cloud được cấp riêng ngoài repository và không ghi vào tài liệu. Với bản
local, dùng các biến `DEMO_*` trong `.env`. Ở bản cloud, Mailpit được nhúng trong
Notification Service và bảo vệ bằng HTTP Basic Auth (`MAILPIT_UI_USER` /
`MAILPIT_UI_PASSWORD` trên Render); email giao dịch được ghi vào hộp thư Mailpit
trong container thay vì gửi ra ngoài, và hộp thư sẽ mất khi service ngủ/restart.
Booking, thanh toán, vé QR và tra cứu vẫn hoạt động. Web service free ngủ sau
khoảng 15 phút không có request nên request đầu tiên có thể chậm; PostgreSQL free
của bản demo hết hạn ngày 2027-01-26.

### **Cấu hình môi trường**

Compose đọc root `.env` để nội suy các biến được khai báo cho từng container.
Script tạo thông tin xác thực cục bộ cho database, xác thực API và tài khoản
demo. File `.env` của từng service phục vụ chạy tiến trình trên host. Frontend
trong Compose gọi API qua Nginx và trình duyệt truy cập cùng origin.

Các biến cổng development là `WEB_PORT`, `CORE_API_PORT`, `CORE_DB_PORT`,
`PAYMENT_PORT` và `MAILPIT_PORT`. Demo dùng các biến tương ứng bắt đầu bằng
`DEMO_`. Integration dùng các biến `W405_*_PORT` trong `.env.example`.
Các giá trị mặc định được liệt kê trong bảng trên.

Nếu để trống `PUBLIC_APP_URL` trong file `.env` ở thư mục gốc, Compose sử dụng:

```
http://localhost:${WEB_PORT}
```

Giá trị này được sử dụng cho CORS, link trong email và URL quay trở lại sau khi\
checkout qua SePay.

Khi sử dụng tên miền HTTPS hoặc chạy Vite riêng, đặt `PUBLIC_APP_URL` bằng địa\
chỉ frontend mà trình duyệt truy cập, ví dụ:

```
PUBLIC_APP_URL=http://127.0.0.1:5174
```

Sử dụng `CORS_ORIGINS` để bổ sung các origin khác và `SEPAY_SUCCESS_URL` nếu\
muốn chỉ định riêng URL quay trở lại từ SePay.

Nếu file `.env` cũ đang cấu hình một trong hai URL quay về cổng `5173`, cần\
cập nhật giá trị tương ứng hoặc để trống để sử dụng cổng web của Compose.

#### **Cấu hình SePay**

Script `scripts/create-demo-env.sh` thêm các dòng cấu hình SePay còn thiếu vào
`.env` ở thư mục gốc. Để thử thanh toán Sandbox qua Docker Compose, điền Merchant
ID, Secret Key và IPN Secret từ cấu hình SePay Sandbox của bạn:

```
SEPAY_ENV=sandbox
SEPAY_MERCHANT_ID=
SEPAY_SECRET_KEY=
SEPAY_IPN_SECRET=
```

Compose đọc các biến này từ `.env` ở thư mục gốc và truyền chúng vào Payment Service.

Nếu secret chứa ký tự `$`, hãy bọc giá trị trong dấu nháy đơn `'...'` để tránh\
Docker Compose nội suy biến ngoài ý muốn.

Sau khi thay đổi `.env`, chạy lại `bash scripts/demo-compose.sh` cho stack demo
hoặc `docker compose up -d --build --wait` cho development. Xem cấu hình
IPN và URL quay lại trong [runbook demo](docs/demo-runbook.md#sepay-sandbox-và-render).

Payment Service và Notification Service chạy nội bộ trong Docker Compose.

Tài liệu API và contract:

- [Payment OpenAPI](https://docs/api/payment-openapi.json?utm_source=chatgpt.com)
- [Notification OpenAPI](https://docs/api/notification-openapi.json?utm_source=chatgpt.com)
- [Service contracts](https://docs/service-contracts.md?utm_source=chatgpt.com)

### **Kiểm tra nhanh API**

Sau khi các service đã khởi động, kiểm tra Core API:

```
curl -fsS http://localhost:8080/api/v1/health
```

Nếu API hoạt động bình thường, endpoint sẽ trả về HTTP 200.

### **Dừng hệ thống**

Dừng stack mặc định nhưng giữ lại database và dữ liệu:

```
docker compose down
```

Không thêm `--volumes` trừ khi muốn xóa dữ liệu được lưu trong volume của\
Compose project hiện tại.

Lưu ý: Lệnh trên chỉ dừng project Compose mặc định. Các project được khởi chạy\
với tên riêng cần được dừng bằng đúng project name và cấu hình Compose tương ứng.

## **2. Phát triển trên máy**

Có thể chạy frontend riêng bằng Vite để hỗ trợ hot reload trong quá trình phát\
triển. Backend vẫn được khởi chạy bằng Docker Compose.

### **Khởi chạy backend**

Từ thư mục gốc repository:

```
bash scripts/create-demo-env.sh

docker compose up -d --build --wait
```

Script tạo `.env` cho Core API, Payment và Notification, cùng `apps/web/.env.local`
cho Vite. Các service lấy khóa và mật khẩu database tương ứng từ `.env` ở
thư mục gốc. Khi chạy lại, script bổ sung thông tin xác thực còn thiếu ở root
và giữ các file cấu hình đã có của từng service.

Nếu backend đã chạy thì có thể bỏ qua bước khởi động lại.

### **Khởi chạy frontend**

Mở một terminal khác:

```
npm ci

npm run dev
```

Frontend mặc định được mở tại:

```
http://127.0.0.1:5173
```

Nếu chạy Vite riêng, cần kiểm tra lại `PUBLIC_APP_URL` và `CORS_ORIGINS`\
trong cấu hình root `.env` để đảm bảo frontend có thể giao tiếp với backend.

Thông tin chi tiết về database, migration và kiểm thử được trình bày trong\
[Hướng dẫn phát triển](https://docs/development-guide.md?utm_source=chatgpt.com).

## **3. Các lệnh thường dùng**

Chạy các lệnh sau từ thư mục gốc repository:

| Mục đích             | Lệnh                    |
| -------------------- | ----------------------- |
| Lint                 | `npm run lint`          |
| Kiểm tra OpenAPI     | `npm run contract:lint` |
| Test API và service  | `npm run test:api`      |
| Test giao diện       | `npm run test:web`      |
| Test E2E trình duyệt | `npm run test:e2e`      |
| Test PostgreSQL      | `npm run test:db`       |

Test database cần PostgreSQL test riêng. Xem mục\
Kiểm thử PostgreSQL trước khi chạy `test:db` hoặc\
E2E tích hợp.

### **Contract giữ ghế**

- GET trả về HTTP `200` cùng sơ đồ ghế và giá được đọc từ PostgreSQL.
- POST giữ toàn bộ ghế trong một transaction với thời hạn 5 phút hoặc trả về lỗi.
- Key mới yêu cầu giữ ghế đang có người giữ sẽ nhận `409 SEAT_UNAVAILABLE`.
- Khi gửi lại cùng key và body sau khi hold hết hạn, nếu key vẫn còn được lưu,\
  API trả về `409 HOLD_EXPIRED`.

Chi tiết xem [Contract giữ ghế](https://docs/service-contracts.md?utm_source=chatgpt.com#s%C6%A1-%C4%91%E1%BB%93-gh%E1%BA%BF-v%C3%A0-gi%E1%BB%AF-gh%E1%BA%BF-w3-03).

## **4. Kiểm thử PostgreSQL**

`test:db` và `test:e2e:integration` tự tạo và xóa schema test, nhưng không tự\
tạo database PostgreSQL.

Với PostgreSQL được quản lý bằng Docker Compose, cần khởi động Core database\
và tạo database kiểm thử một lần.

### **Khởi động PostgreSQL test**

```
bash scripts/integration-compose.sh up -d --wait core-db
```

Tạo database kiểm thử:

```
bash scripts/integration-compose.sh \
  exec -T core-db createdb -U cinema cinema_core_test
```

Nếu nhận được thông báo:

```
database "cinema_core_test" already exists
```

database đã được tạo và có thể bỏ qua bước `createdb`.

Không sử dụng database production cho kiểm thử.

### **Chạy test database**

Đặt `TEST_DATABASE_URL` trỏ tới database `cinema_core_test`, sử dụng user,\
mật khẩu PostgreSQL local trong `.env` và cổng `15432`.

```
TEST_DATABASE_URL=postgresql://USER:PASSWORD@127.0.0.1:15432/cinema_core_test \
  npm run test:db
```

Trong đó, thay `USER` và `PASSWORD` bằng thông tin PostgreSQL local tương ứng.

Một số lỗi thường gặp:

- `database "cinema_core_test" does not exist`: database kiểm thử chưa được tạo.
- `ECONNREFUSED`: PostgreSQL chưa chạy hoặc host port chưa chính xác.

Không chia sẻ giá trị `TEST_DATABASE_URL` vì biến này có chứa thông tin mật khẩu.

Bộ test tạo schema riêng cho mỗi lần chạy và dọn schema đó khi kết thúc.

Khi nâng cấp từ migration catalog ban đầu, migration tiếp theo tự bổ sung poster\
mặc định cho các phim chưa có ảnh.

Nếu database đã có nhiều bảng giá đang hoạt động cho cùng rạp, định dạng và loại\
ghế, cần chọn một bảng giá giữ trạng thái hoạt động trước khi chạy migration.

### **Chạy E2E với Core API và PostgreSQL thật**

Suite này sử dụng Core API và PostgreSQL thật, không mock API.

Sử dụng cùng database test đã tạo ở bước trước:

```
TEST_DATABASE_URL=postgresql://USER:PASSWORD@127.0.0.1:15432/cinema_core_test \
  npm run test:e2e:integration
```

Suite cũng tạo và xóa schema riêng.

Nếu cổng API hoặc frontend mặc định đang được sử dụng, có thể chọn cổng khác:

```
INTEGRATION_API_PORT=3300 INTEGRATION_WEB_PORT=5176 \
TEST_DATABASE_URL=postgresql://USER:PASSWORD@127.0.0.1:15432/cinema_core_test \
npm run test:e2e:integration
```

## **5. Dataset demo mở rộng**

Compose mặc định sử dụng chế độ seed `minimal`, phục vụ các test hiện tại.

Có thể đặt:

```
SEED_PROFILE=none
```

để chỉ chạy migration Core mà không sử dụng bộ seed mặc định.

Khi cần dataset đầy đủ cho buổi demo, dùng script nạp cả hai file Compose.

### **Chuẩn bị môi trường**

Tạo cấu hình môi trường và bổ sung thông tin xác thực demo còn thiếu:

```
bash scripts/create-demo-env.sh
```

### **Khởi chạy dataset demo**

```bash
bash scripts/demo-compose.sh
```

Script bật dataset demo trong project `cinema-demo` và chờ các service sẵn sàng.
Frontend demo mở tại `http://localhost:9080`.

Xem trạng thái và log của các bước khởi tạo bằng các lệnh sau.

```bash
bash scripts/demo-compose.sh ps -a
bash scripts/demo-compose.sh logs core-db-init payment-demo-init
```

### **Dữ liệu được khởi tạo**

Trên database mới, dataset demo bao gồm:

| Thành phần                    | Số lượng |
| ----------------------------- | -------- |
| Phim                          | 30       |
| Phim đang chiếu               | 15       |
| Phim sắp chiếu                | 8        |
| Phim đã kết thúc              | 7        |
| Thể loại                      | 8        |
| Rạp                           | 3        |
| Phòng chiếu                   | 6        |
| Ghế                           | 576      |
| Suất chiếu                    | 48       |
| Suất đang mở bán khi vừa seed | 42       |
| Showtime-seat records         | 4.608    |
| Combo                         | 10       |
| Booking                       | 24       |
| Tài khoản                     | 15       |

Phim sử dụng poster minh họa và trailer mẫu từ:

- [Big Buck Bunny](https://peach.blender.org/trailer-page/?utm_source=chatgpt.com)
- [Sintel](https://www.youtube.com/watch?v=HOfdboHvshg\&utm_source=chatgpt.com)

### **Dữ liệu phục vụ các kịch bản demo**

| Luồng demo            | Dữ liệu để thử                                                                                                              |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Lịch sử đặt vé        | `customer01@example.test` đến `customer12@example.test`, sử dụng `DEMO_CUSTOMER_PASSWORD`.                                  |
| Tra cứu vé khách      | Mã `CNMDEMO015` và email `guest1@example.test`.                                                                             |
| QR và check-in        | Mở vé `CNMDEMO007` của `customer07@example.test`, sau đó check-in bằng tài khoản Staff của TP.HCM trong `.env`.             |
| Báo cáo               | Sử dụng tài khoản Manager hoặc Admin trong `.env`. Chọn khoảng ngày từ hôm qua đến năm ngày sau thời điểm khởi tạo dataset. |
| Giữ ghế và thanh toán | Chọn suất đang mở bán, tạo booking và mô phỏng thanh toán qua giao diện. Booking mẫu có thể xem ngay; seed không gửi email. |

### **Cơ chế seed dữ liệu**

Core ghi dữ liệu trong một transaction rồi xuất payment manifest để Payment\
Service kiểm tra và ghi vào database riêng.

Nếu bước seed Payment gặp lỗi sau khi Core đã hoàn thành:

1. Xác định và sửa nguyên nhân.
2. Chạy lại lệnh `up`.
3. Sử dụng cùng Compose project và cùng file `.env`.

Các bước seed giữ lại:

- Lịch của những suất đã có booking.
- Trạng thái booking.
- Mật khẩu tài khoản.
- Kết quả check-in.

Giữ nguyên `TICKET_QR_SECRET` giữa các lần chạy để các vé đã phát hành tiếp\
tục có hiệu lực.

Lịch mở bán được tạo theo giờ Việt Nam tại thời điểm seed lần đầu. Nếu các suất\
đã hết hạn và cần lịch demo mới, sử dụng quy trình reset dataset.

### **Seed khi chạy ngoài Docker Compose**

Khi chạy ngoài Compose:

- Cấu hình Core và Payment sử dụng hai database development riêng.
- Bật `DEMO_SEED_ENABLED=true`.
- Đặt cùng một đường dẫn tuyệt đối cho `DEMO_PAYMENT_MANIFEST` trong cả hai\
  lệnh seed.

Chạy migration và seed:

```
npm run db:migrate --workspace @cinema/api

npm run db:seed:demo --workspace @cinema/api

npm run db:seed:demo --workspace @cinema/payment-service
```

### **Kiểm tra dataset demo**

Chạy:

```
npm run test:db:demo
```

Đặt `TEST_DATABASE_URL` trỏ đến PostgreSQL 17 dành riêng cho kiểm thử để xác\
minh API, inventory, payment và khả năng chạy lại seed trên các schema cách ly.

### **Reset dataset demo**

Reset project demo sẽ xóa toàn bộ dữ liệu trong các volume của project đó.

Sau khi xác nhận dữ liệu cần giữ đã được sao lưu hoặc project có thể xóa, chạy:

```bash
bash scripts/demo-compose.sh down --volumes --remove-orphans
bash scripts/demo-compose.sh
```

Giữ cùng `-p` ở cả hai lệnh nếu đang dùng tên project riêng.

## **6. Payment và Notification E2E trên Docker Compose**

Suite này sử dụng các thành phần thật:

- Core API.
- Payment Service.
- Notification Service.
- PostgreSQL.
- Mailpit.

```bash
bash scripts/create-demo-env.sh
bash scripts/integration-compose.sh
npm run test:e2e:compose-integration
bash scripts/integration-compose.sh down --remove-orphans
```

Bộ test dùng project `csc13008-w405-integration` và một IPN giả lập cục bộ.
Nếu đổi tên project bằng `-p`, đặt `W405_COMPOSE_PROJECT` cho Playwright theo
cùng tên. Khi đổi cổng trong root `.env`, truyền cùng cổng cho Playwright bằng
biến môi trường shell `W405_CORE_API_PORT`, `W405_PAYMENT_PORT` và
`W405_MAILPIT_PORT` tương ứng. Với endpoint khác, dùng `W405_API_BASE`,
`W405_PAYMENT_BASE` và `W405_MAILPIT_BASE`.

## **7. Chức năng chính**

- Tìm phim, xem suất chiếu, chọn ghế và đặt vé có hoặc không cần tài khoản.
- Thanh toán qua Payment Service.
- Tạo vé QR và gửi email qua Notification Service.
- Khách hàng xem hồ sơ và lịch sử đặt vé.
- Quản trị viên quản lý toàn hệ thống.
- Quản lý rạp và nhân viên thao tác theo phạm vi rạp được giao.
- Nhân viên xem danh sách khách và check-in vé.

## **8. Đường dẫn giao diện**

| Khu vực    | Đường dẫn chính                                                                                                                                 |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Khách hàng | `/`, `/movies`, `/showtimes`, `/cinemas`, `/booking-lookup`                                                                                     |
| Đặt vé     | `/booking/:showtimeId/seats`, `/booking/:showtimeId/combos`, `/booking/:showtimeId/checkout`, `/booking/:showtimeId/payment`                    |
| Kết quả    | `/bookings/:bookingId/success`                                                                                                                  |
| Tài khoản  | `/auth/login`, `/auth/register`, `/auth/verify-email`, `/auth/forgot-password`, `/auth/reset-password`, `/account/profile`, `/account/bookings` |
| Admin      | `/admin/cinemas`, `/admin/rooms`, `/admin/movies`, `/admin/showtimes`, `/admin/users`, `/admin/reports`                                         |
| Manager    | `/manager/showtimes`, `/manager/bookings`, `/manager/reports`                                                                                   |
| Staff      | `/staff/showtimes/:showtimeId/attendees`                                                                                                        |
| Tài liệu   | `/api-docs` (Swagger UI), `/docs/openapi.json`                                                                                                  |

## **9. Tài liệu**

- [Runbook demo W4-06](https://docs/demo-runbook.md?utm_source=chatgpt.com): dữ liệu và tài khoản demo, URL, kịch bản trình diễn và kết quả kiểm tra.
- [Hướng dẫn triển khai Vercel + Render](docs/deployment.md): kiến trúc cloud, biến môi trường, migration/seed và giới hạn gói miễn phí.
- [Hướng dẫn phát triển và kiểm thử](https://docs/development-guide.md?utm_source=chatgpt.com): chạy frontend/API riêng, database, migration và test.
- [OpenAPI Core API](https://docs/api/openapi.json?utm_source=chatgpt.com)
- [OpenAPI Payment Service](https://docs/api/payment-openapi.json?utm_source=chatgpt.com)
- [OpenAPI Notification Service](https://docs/api/notification-openapi.json?utm_source=chatgpt.com)
- [Service contract và chính sách nghiệp vụ](https://docs/service-contracts.md?utm_source=chatgpt.com)
- [Kiến trúc](https://docs/architecture.md?utm_source=chatgpt.com)
- [ERD](https://docs/database-erd.md?utm_source=chatgpt.com)
- [Quy trình nhóm](https://docs/workflow.md?utm_source=chatgpt.com)

## **10. Cấu trúc repository**

```
apps/web/                    React SPA
services/api/                Core API và PostgreSQL migrations/seeds
services/payment/            Payment Service
services/notification/       Notification Service
packages/shared/             Dữ liệu dùng chung
docs/                        API, kiến trúc, database, demo và test reports
e2e/                         Playwright E2E
```

## **11. Bảo mật**

- Không commit file `.env`.
- Không commit secret, mật khẩu hoặc thông tin xác thực thật.
- Sử dụng `.env.example` để tham khảo tên các biến cấu hình.
- Không chia sẻ `TEST_DATABASE_URL` hoặc các URL có chứa thông tin xác thực.
- Không sử dụng tài khoản và secret demo cho môi trường production.
