# Quan hệ dữ liệu trong luồng đặt vé của Core API

```mermaid
erDiagram
  cinemas {
    uuid id PK
    text name
    text city
    boolean is_active
  }
  rooms {
    uuid id PK
    uuid cinema_id FK
    text name
    boolean is_active
  }
  seats {
    uuid id PK
    uuid room_id FK
    varchar(5) row_label
    integer seat_number
  }
  movies {
    uuid id PK
    text slug UK
    text title
    text status
  }
  showtimes {
    uuid id PK
    uuid movie_id FK
    uuid room_id FK
    timestamptz starts_at
  }
  showtime_seats {
    uuid showtime_id PK, FK
    uuid seat_id PK, FK
    uuid room_id FK
    uuid booking_id FK
  }
  users {
    uuid id PK
    text email UK
    text full_name
    text role
  }
  bookings {
    uuid id PK
    uuid showtime_id FK
    uuid user_id FK
    text booking_code UK
  }
  booking_seats {
    uuid booking_id PK, FK
    uuid seat_id PK, FK
    uuid showtime_id FK
    integer unit_price
  }
  core_payment_sessions {
    uuid id PK
    uuid booking_id FK
    bigint amount
    text status
  }
  notification_outbox {
    uuid event_id PK
    uuid booking_id FK
    text event_type
    text status
  }
  tickets {
    uuid id PK
    uuid booking_id FK
    uuid seat_id FK
    bytea qr_payload_hash UK
  }
  cinemas ||--o{ rooms : "chứa"
  rooms ||--o{ seats : "bố trí"
  rooms ||--o{ showtimes : "tổ chức"
  movies ||--o{ showtimes : "được chiếu"
  seats ||--o{ showtime_seats : "phân bổ"
  showtimes ||--o{ showtime_seats : "bao gồm"
  showtimes ||--o{ bookings : "nhận đơn"
  users |o--o{ bookings : "đặt vé"
  bookings |o--o{ showtime_seats : "đang giữ"
  bookings ||--|{ booking_seats : "ghi nhận"
  showtime_seats ||--o{ booking_seats : "lưu lịch sử"
  bookings ||--o{ core_payment_sessions : "thanh toán"
  bookings ||--o{ notification_outbox : "tạo thông báo"
  booking_seats ||--o| tickets : "phát hành"
```
