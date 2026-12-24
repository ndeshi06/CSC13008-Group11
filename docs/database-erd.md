# Core API database — ERD

Core migrations implement the catalog, holds, accounts, checkout, tickets and operational data. Payment and Notification own separate PostgreSQL databases; identifiers cross services only through REST contracts.

## Catalog implemented in issue #3

```mermaid
erDiagram
    CINEMAS ||--o{ ROOMS : contains
    ROOMS ||--o{ SEATS : contains
    ROOMS ||--o{ SHOWTIMES : hosts
    MOVIES ||--o{ SHOWTIMES : screens
    MOVIES ||--o{ MOVIE_GENRES : classified_by
    GENRES ||--o{ MOVIE_GENRES : classifies
    CINEMAS ||--o{ PRICING_RULES : defines
    CINEMAS ||--o{ COMBOS : sells
    CINEMAS {
        uuid id PK
        text name
        text address
        text city
        varchar phone "nullable, 20 characters"
        varchar email "nullable, 254 characters"
        boolean is_active "default true"
    }
```

| Table | Purpose and constraints |
| --- | --- |
| `cinemas` | Name, address, indexed city, optional phone and email. The non-null `is_active` flag defaults to true for existing and new rows. The admin API counts all rooms by `rooms.cinema_id`. |
| `rooms` | Screen belongs to one cinema. Names are unique per cinema. Supported formats are 2D, 3D and IMAX. |
| `seats` | Physical seats have a unique room/row/number and type standard, VIP or couple. Adjacent couple seats share a `pair_id` within a room. The schema requires a pair ID for couple seats. Layout validation will enforce pair size and adjacency. |
| `movies`, `genres`, `movie_genres` | Unique movie slug, required poster URL, unique genre name and a many-to-many link with a composite primary key. Movie status and the genre side of the link are indexed. |
| `showtimes` | References one movie and one room, with cinema derived through the room. Start and end use `timestamptz` and end must follow start. Indexes cover date and time ranges, plus room, movie and format paired with start time. |
| `pricing_rules` | One active rule per cinema, format and seat type, enforced by a partial unique index. Inactive rules can coexist. Prices are nonnegative integer VND. |
| `combos` | Per-cinema concessions with nonnegative integer VND prices. Cinema foreign key is indexed. |

Catalog entities use UUID primary keys. For date filters, translate the requested Asia/Ho_Chi_Minh date to a half-open timestamp range before querying `starts_at`. This supports the time indexes and gives the intended local date.

### Cinema deactivation (issue #63)

The [migration](../services/api/db/migrations/202612240001_extend_cinemas.js) keeps all foreign keys intact. Rolling it back drops the contact fields and activation flag. Deactivation only changes `cinemas.is_active`. Rooms, assignments, historical tickets and reports retain their references.

The admin transaction locks the cinema row with `FOR UPDATE` before checking showtimes and bookings in a separate statement. Creating or editing a draft, opening sales and acquiring a new hold all take a shared lock on the same row and require an active cinema. The lock lasts until the transaction ends.

## Guest seat holds implemented in issue #22

[Migration](../services/api/db/migrations/202612170001_create_booking_inventory.js) · [Hold transaction](../services/api/src/booking/hold-service.js) · [Booking policy](service-contracts.md#sơ-đồ-ghế-và-giữ-ghế-w3-03)

```mermaid
erDiagram
    SHOWTIMES ||--o{ BOOKINGS : receives
    SHOWTIMES ||--o{ SHOWTIME_SEATS : allocates
    SEATS ||--o{ SHOWTIME_SEATS : appears_as
    BOOKINGS o|--o{ SHOWTIME_SEATS : currently_owns
    BOOKINGS ||--|{ BOOKING_SEATS : records
    SHOWTIME_SEATS ||--o{ BOOKING_SEATS : tracks
    BOOKINGS ||--o| HOLD_IDEMPOTENCY_KEYS : replays
    BOOKINGS {
        uuid id PK
        uuid showtime_id FK
        text booking_code UK
        text status
        timestamptz created_at
        timestamptz expires_at
        bytea guest_token_hash
        bigint total_amount
        text currency
    }
    SHOWTIME_SEATS {
        uuid showtime_id PK,FK
        uuid seat_id PK,FK
        uuid room_id FK
        uuid booking_id FK "nullable"
    }
    BOOKING_SEATS {
        uuid booking_id PK,FK
        uuid seat_id PK,FK
        uuid showtime_id FK
        integer unit_price
    }
    HOLD_IDEMPOTENCY_KEYS {
        bytea key_hash PK
        bytea request_hash
        uuid booking_id FK,UK
        timestamptz created_at
        timestamptz expires_at
    }
```

**Ownership.** Each `(showtime_id, seat_id)` has one inventory row with at most one owner.
The two room foreign keys share `room_id`, so the physical seat must belong to the screening room.
Both inventory and historical seat lines reference the booking by `(booking_id, showtime_id)`.
Releasing inventory preserves `booking_seats` and its original VND prices.

**Transaction order.**

1. Claim the SHA-256 digest of the key. A deferred foreign key allows the booking to be inserted later in the same transaction. A concurrent retry waits for commit or rollback. The key is retained for 24 hours. Matching requests replay an unexpired hold without extending it. Changing the showtime or the set of seat IDs causes a conflict. A key can be reused after the retention period.
2. Check the sale and initialize missing inventory. Insert and lock inventory in ascending seat ID order with `FOR UPDATE`. Holds for a screening serialize so adjacent selections cannot create an isolated seat and expired bookings spanning multiple rows can be released together. Other screenings have separate inventory.
3. Sample `clock_timestamp()` after waiting. Release expired held or pending-payment bookings for the screening. Reads project expiration immediately, even before another write. An expired retry returns `HOLD_EXPIRED`.
4. Check availability, pairs and single-seat gaps. Record the five-minute hold, transfer all selected seats and snapshot the active prices. A failed write rolls back all changes including the key claim.

The Core API process needs a stable `GUEST_TOKEN_SECRET` of at least 32 bytes for guest holds.
The service derives the token from the booking ID using HMAC-SHA256, encodes it with base64url and stores only the token's SHA-256 digest. Keep the secret stable across instances and retries.

**Verification.** Run `npm run test:api` and [the PostgreSQL integration suite](../README.md#kiểm-thử-postgresql).
The [booking cases](../services/api/test/booking-cases.js) use independent connections and observe lock waits with `pg_blocking_pids()`. The migration rollback drops all four booking tables and removes the two composite unique constraints from the catalog.

## Accounts implemented in W4-03

```mermaid
erDiagram
    CINEMAS o|--o{ USERS : assigns
    USERS ||--o{ REFRESH_SESSIONS : owns
    USERS ||--o{ AUTH_ACTION_TOKENS : receives
    USERS o|--o{ BOOKINGS : places
    BOOKINGS ||--|{ BOOKING_SEATS : includes
    USERS {
        uuid id PK
        text email UK
        text password_hash
        text role
        uuid cinema_id FK
        timestamptz email_verified_at
        boolean is_active
    }
    REFRESH_SESSIONS {
        uuid id PK
        uuid family_id
        uuid user_id FK
        bytea token_hash UK
        timestamptz expires_at
        timestamptz consumed_at
        timestamptz revoked_at
    }
    AUTH_ACTION_TOKENS {
        bytea token_hash PK
        uuid user_id FK
        text purpose
        timestamptz expires_at
        timestamptz consumed_at
    }
```

`users.role` is constrained to `customer`, `staff`, `manager` or `admin`. Staff/manager rows require a cinema assignment; customer/admin rows must have none. Password hashes use bcrypt. Access JWTs are not stored; refresh and single-use action tokens are stored as SHA-256 hashes. Reusing a consumed refresh token revokes all non-revoked rows in its family. The schema adds nullable `bookings.user_id` and contact fields so guest bookings remain valid.

The sample environment uses a 30-day refresh lifetime, 60-minute email verification links and 30-minute password reset links. These durations are configurable; they are implementation defaults because the draft contract does not specify expiration periods.

## Checkout, tickets and operations implemented in W4-03

```mermaid
erDiagram
    BOOKINGS ||--o{ BOOKING_COMBOS : includes
    COMBOS ||--o{ BOOKING_COMBOS : appears_as
    BOOKINGS ||--o{ CORE_PAYMENT_SESSIONS : receives
    CORE_PAYMENT_SESSIONS ||--o{ PAYMENT_WEBHOOK_EVENTS : deduplicates
    BOOKING_SEATS ||--o| TICKETS : issues
    BOOKINGS ||--o{ NOTIFICATION_OUTBOX : queues
    BOOKINGS ||--o{ BOOKING_COMBOS : includes
    COMBOS ||--o{ BOOKING_COMBOS : appears_as
    BOOKINGS ||--o{ BOOKING_LOOKUP_TOKENS : authorizes_lookup
    BOOKINGS ||--o{ BOOKING_CANCEL_IDEMPOTENCY : deduplicates_cancel
```

- `bookings` adds optional `user_id`, `customer_name`, `customer_email` and `customer_phone`; customer contact remains available for guest checkout.
- `booking_combos` snapshots quantity and unit price at checkout. Booking total is recomputed by Core from seat snapshots and active combo prices.
- `core_payment_sessions` belongs to a Core booking. `payment_webhook_events.event_id` is unique and stores a payload digest for replay detection. Payment Service has its own `payment_sessions`, idempotency keys and webhook outbox.
- `tickets` has a unique `(booking_id, seat_id)` and a SHA-256 hash of its signed QR payload. Check-in timestamp/operator and `checkin_idempotency_keys` prevent ticket reuse and duplicate writes.
- `notification_outbox` is committed with booking confirmation. Notification Service stores its own deduplicated queue and retries SMTP failures; its database never writes to Core.
- `payment_creation_keys`, `booking_cancel_idempotency`, `booking_lookup_tokens` and `hold_idempotency_keys` store only SHA-256 token/key digests, with at least 24-hour idempotency retention and a 10-minute lookup-token expiry.
- Showtime overlap is enforced by a PostgreSQL GiST exclusion constraint using `btree_gist`, room equality and half-open `tstzrange(starts_at, ends_at, '[)')` for `on_sale`, `started`, and `completed`. Drafts may overlap; back-to-back showtimes are allowed.
- Reporting counts only confirmed bookings. Occupancy is confirmed seats divided by active physical seats across eligible showtimes in the inclusive local date range.
