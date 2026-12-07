# Core API database — ERD draft

The catalog tables below are created by the initial PostgreSQL migration. The booking and account model is a draft for team review. Each service owns its database. References to payment sessions and notification events are external identifiers exchanged over REST.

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

## Booking, accounts and reporting design

```mermaid
erDiagram
    CINEMAS o|--o{ USERS : scopes
    USERS ||--o{ AUTH_SESSIONS : owns
    USERS ||--o{ USER_ACTION_TOKENS : receives
    USERS o|--o{ BOOKINGS : makes
    SHOWTIMES ||--o{ BOOKINGS : receives
    SHOWTIMES ||--o{ SHOWTIME_SEATS : allocates
    SEATS ||--o{ SHOWTIME_SEATS : appears_as
    BOOKINGS ||--o{ BOOKING_SEATS : includes
    SHOWTIME_SEATS ||--o{ BOOKING_SEATS : tracks
    BOOKINGS ||--o{ BOOKING_COMBOS : includes
    COMBOS ||--o{ BOOKING_COMBOS : appears_as
    BOOKING_SEATS ||--o| TICKETS : issues
    BOOKINGS ||--o{ PAYMENT_EVENTS : receives
    BOOKINGS ||--o{ NOTIFICATION_OUTBOX : queues
```

- **Accounts and access.** Assign staff and managers to a cinema. Scope their queries to that cinema through the owning room. Retain hashed credentials and tokens in the account model. A booking can have no user account and uses contact information plus a unique booking code for guest lookup.
- **Seat allocation.** Create a unique inventory row per `(showtime_id, seat_id)` and verify each physical seat belongs to the showtime's room. In a transaction, lock all requested rows with `SELECT … FOR UPDATE` in seat ID order. Check expiry against the database clock after acquiring the locks and reclaim expired holds in that transaction before allocating seats. Background cleanup can reclaim expired holds in advance. Payment confirmation locks the same rows in the same order and verifies that the booking still owns every seat and its hold has not expired. Keep the historical `booking_seats` rows when inventory is released.
- **Scheduling.** The showtime management ticket will add a PostgreSQL GiST exclusion constraint using `btree_gist`, room equality and overlap of the half-open range `tstzrange(starts_at, ends_at, '[)')`. Apply it to `on_sale`, `started` and `completed` showtimes to preserve historical room occupancy. Drafts can overlap until published and cancellations free the room. Use zero turnaround time in the initial rule, allowing back-to-back showtimes. Validate that the room supports the format when creating or updating the showtime.
- **Pricing and snapshots.** Resolve seat prices from the active rule for their cinema, format and seat type. Copy each price into `booking_seats.unit_price` when the hold is created. At checkout, record `booking_combos.unit_price` and `quantity`, then persist `bookings.total_amount` and `currency` before starting payment. Payment confirmation uses that total. Later price edits leave the recorded amounts intact.
- **Tickets and service events.** A confirmed seat can yield one ticket with a check-in timestamp and operator. Deduplicate verified payment events by external event ID and record notification jobs in a Core outbox. Add idempotency records for retried booking and check-in requests.
- **Reporting.** Define revenue using confirmed payments and agreed cancellation/refund rules. Derive tickets sold and occupancy from confirmed seat allocations and showtime inventory by cinema, movie and time range.
