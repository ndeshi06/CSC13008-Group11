# Core API database — ERD

PostgreSQL migrations implement the catalog and guest seat holds. The last section describes planned extensions. Each service owns its database. References to payment sessions and notification events are external identifiers exchanged over REST.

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
```

| Table | Purpose and constraints |
| --- | --- |
| `cinemas` | Cinema name, address and city. City index supports location filtering. |
| `rooms` | Screen belongs to one cinema. Names are unique per cinema. Supported formats are 2D, 3D and IMAX. |
| `seats` | Physical seats have a unique room/row/number and type standard, VIP or couple. Adjacent couple seats share a `pair_id` within a room. The schema requires a pair ID for couple seats. Layout validation will enforce pair size and adjacency. |
| `movies`, `genres`, `movie_genres` | Unique movie slug, required poster URL, unique genre name and a many-to-many link with a composite primary key. Movie status and the genre side of the link are indexed. |
| `showtimes` | References one movie and one room, with cinema derived through the room. Start and end use `timestamptz` and end must follow start. Indexes cover date and time ranges, plus room, movie and format paired with start time. |
| `pricing_rules` | One active rule per cinema, format and seat type, enforced by a partial unique index. Inactive rules can coexist. Prices are nonnegative integer VND. |
| `combos` | Per-cinema concessions with nonnegative integer VND prices. Cinema foreign key is indexed. |

Catalog entities use UUID primary keys. For date filters, translate the requested Asia/Ho_Chi_Minh date to a half-open timestamp range before querying `starts_at`. This supports the time indexes and gives the intended local date.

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

## Planned accounts, checkout and reporting

```mermaid
erDiagram
    CINEMAS o|--o{ USERS : scopes
    USERS ||--o{ AUTH_SESSIONS : owns
    USERS ||--o{ USER_ACTION_TOKENS : receives
    USERS o|--o{ BOOKINGS : makes
    BOOKINGS ||--|{ BOOKING_SEATS : includes
    BOOKINGS ||--o{ BOOKING_COMBOS : includes
    COMBOS ||--o{ BOOKING_COMBOS : appears_as
    BOOKING_SEATS ||--o| TICKETS : issues
    BOOKINGS ||--o{ PAYMENT_EVENTS : receives
    BOOKINGS ||--o{ NOTIFICATION_OUTBOX : queues
```

- **Accounts and access.** Assign staff and managers to a cinema. Scope their queries to that cinema through the owning room. Retain hashed credentials and tokens in the account model. A booking can have no user account and uses contact information plus a unique booking code for guest lookup.
- **Payment confirmation.** Lock inventory in the same order as the hold transaction, then verify that the booking still owns every seat and its hold has not expired.
- **Scheduling.** The showtime management ticket will add a PostgreSQL GiST exclusion constraint using `btree_gist`, room equality and overlap of the half-open range `tstzrange(starts_at, ends_at, '[)')`. Apply it to `on_sale`, `started` and `completed` showtimes to preserve historical room occupancy. Drafts can overlap until published and cancellations free the room. Use zero turnaround time in the initial rule, allowing back-to-back showtimes. Validate that the room supports the format when creating or updating the showtime.
- **Pricing and snapshots.** Resolve seat prices from the active rule for their cinema, format and seat type. Copy each price into `booking_seats.unit_price` when the hold is created. At checkout, record `booking_combos.unit_price` and `quantity`, then persist `bookings.total_amount` and `currency` before starting payment. Payment confirmation uses that total. Later price edits leave the recorded amounts intact.
- **Tickets and service events.** A confirmed seat can yield one ticket with a check-in timestamp and operator. Deduplicate verified payment events by external event ID and record notification jobs in a Core outbox. Add idempotency records for retried booking and check-in requests.
- **Reporting.** Define revenue using confirmed payments and agreed cancellation/refund rules. Derive tickets sold and occupancy from confirmed seat allocations and showtime inventory by cinema, movie and time range.
