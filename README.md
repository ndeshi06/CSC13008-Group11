# Cinema Ticket Booking System

Ứng dụng đặt vé xem phim của Nhóm 11, gồm React SPA, Core API, Payment Service,
Notification Service và PostgreSQL. Các service được triển khai và quản lý bằng
Docker Compose.

## 1. Bắt đầu nhanh

### Yêu cầu môi trường

- Docker Compose v2.
- Bash.
- OpenSSL.
- Node.js và npm (nếu muốn chạy frontend riêng để phát triển).

Chạy các lệnh sau từ thư mục gốc repository:

```bash
# Tạo các file cấu hình môi trường còn thiếu
bash scripts/create-demo-env.sh

# Khởi chạy hệ thống
docker compose up -d --build

# Kiểm tra trạng thái các container
docker compose ps -a
````

Chờ các container chạy lâu dài chuyển sang trạng thái `healthy`.

`core-db-init` là job khởi tạo database nên trạng thái đúng là `Exited (0)`.

Compose mặc định sử dụng bộ seed nhỏ phục vụ phát triển và kiểm thử. Nếu cần\
dataset đầy đủ cho buổi demo, xem mục Dataset demo mở rộng.

### **Địa chỉ truy cập**

| Thành phần        | Địa chỉ                                                                                                   |
| ----------------- | --------------------------------------------------------------------------------------------------------- |
| Ứng dụng          | [http://localhost:8080](http://localhost:8080?utm_source=chatgpt.com)                                     |
| Kiểm tra Core API | [http://localhost:8080/api/v1/health](http://localhost:8080/api/v1/health?utm_source=chatgpt.com)         |
| Tài liệu Core API | [http://localhost:8080/docs/openapi.json](http://localhost:8080/docs/openapi.json?utm_source=chatgpt.com) |
| Mailpit           | [http://localhost:8025](http://localhost:8025?utm_source=chatgpt.com)                                     |

### **Cấu hình môi trường**

Các cổng trên máy có thể được thay đổi thông qua các biến:

- `WEB_PORT`
- `CORE_API_PORT`
- `CORE_DB_PORT`
- `PAYMENT_PORT`
- `MAILPIT_PORT`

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

Khi kiểm thử thanh toán qua SePay trong Docker Compose, cần khai báo các biến\
sau trực tiếp trong file `.env` ở thư mục gốc:

```
SEPAY_ENV=
SEPAY_MERCHANT_ID=
SEPAY_SECRET_KEY=
SEPAY_IPN_SECRET=
```

Không chỉ khai báo các biến này trong `services/payment/.env`, vì cấu hình\
Compose cần truyền chúng vào Payment Service.

Nếu secret chứa ký tự `$`, hãy bọc giá trị trong dấu nháy đơn `'...'` để tránh\
Docker Compose nội suy biến ngoài ý muốn.

Sau khi thay đổi `.env`, chạy lại:

```
docker compose up -d --build
```

để áp dụng cấu hình mới.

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
với tên riêng như `cinema-dataset` hoặc `csc13008-w405-integration` cần được\
dừng bằng đúng project name và cấu hình Compose tương ứng.

## **2. Phát triển trên máy**

Có thể chạy frontend riêng bằng Vite để hỗ trợ hot reload trong quá trình phát\
triển. Backend vẫn được khởi chạy bằng Docker Compose.

### **Khởi chạy backend**

Từ thư mục gốc repository:

```
bash scripts/create-demo-env.sh

docker compose up -d --build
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
CORE_DB_PORT=15432 docker compose -p csc13008-w405-integration up -d core-db
```

Tạo database kiểm thử:

```
CORE_DB_PORT=15432 docker compose -p csc13008-w405-integration \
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

Khi cần dataset đầy đủ cho buổi demo, sử dụng cấu hình mở rộng với một\
Docker Compose project riêng.

### **Chuẩn bị môi trường**

Nếu chưa có file `.env`, tạo bằng:

```
bash scripts/create-demo-env.sh
```

Với `.env` cũ, cần bổ sung `DEMO_CUSTOMER_PASSWORD` bằng giá trị được tạo từ:

```
openssl rand -hex 32
```

Đồng thời giữ nguyên các mật khẩu admin, manager, staff và `TICKET_QR_SECRET`\
đang được sử dụng.

### **Khởi chạy dataset demo**

```
DEMO_SEED_ENABLED=true docker compose \
  -p cinema-dataset \
  -f compose.yaml \
  -f compose.demo.yaml \
  up -d --build --wait
```

Kiểm tra log của các bước khởi tạo:

```
docker compose \
  -p cinema-dataset \
  -f compose.yaml \
  -f compose.demo.yaml \
  logs core-db-init payment-demo-init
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
| Rạp                           | 2        |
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

Reset project demo sẽ xóa toàn bộ dữ liệu trong các volume thuộc Compose project\
`cinema-dataset`.

Chỉ thực hiện khi chắc chắn project này có thể bị xóa.

Không sử dụng lệnh reset trên project đang chứa dữ liệu cần giữ lại.

## **6. Payment và Notification E2E trên Docker Compose**

Suite này sử dụng các thành phần thật:

- Core API.
- Payment Service.
- Notification Service.
- PostgreSQL.
- Mailpit.

Khởi động stack riêng với đúng project name và host port mà test mặc định sử\
dụng.

Đảm bảo các cổng `13300` và `18026` đang trống:

```
CORE_DB_PORT=15432 CORE_API_PORT=13300 MAILPIT_PORT=18026 \
PAYMENT_PORT=3001 BOOKING_HOLD_RATE_LIMIT=100 \
docker compose -p csc13008-w405-integration up -d --build \
  core-api payment-service notification-service mailpit
```

Sau đó chạy:

```
npm run test:e2e:compose-integration
```

Docker Compose tự khởi động PostgreSQL và các migration/seed dependency của\
những service liên quan.

Test gửi webhook trực tiếp vào Payment Service trong project:

```
csc13008-w405-integration
```

Không thay đổi project name nếu chưa cập nhật cấu hình test tương ứng.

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

## **9. Tài liệu**

- [Runbook demo W4-06](https://docs/demo-runbook.md?utm_source=chatgpt.com): dữ liệu và tài khoản demo, URL, kịch bản trình diễn và kết quả kiểm tra.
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