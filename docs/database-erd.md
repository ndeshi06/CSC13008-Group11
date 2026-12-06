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
| `movies`, `genres`, `movie_genres` | Unique movie slug, unique genre name and a many-to-many link with a composite primary key. Movie status and the genre side of the link are indexed. |
| `showtimes` | References one movie and one room, with cinema derived through the room. Start and end use `timestamptz` and end must follow start. Indexes cover date and time ranges, plus room, movie and format paired with start time. |
| `pricing_rules` | Candidate price for a cinema, format and seat type. Indexed by that combination. Prices are nonnegative integer VND. |
| `combos` | Per-cinema concessions with nonnegative integer VND prices. Cinema foreign key is indexed. |

Catalog entities use UUID primary keys. For date filters, translate the requested Asia/Ho_Chi_Minh date to a half-open timestamp range before querying `starts_at`. This supports the time indexes and gives the intended local date.

## Booking, accounts and reporting to review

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
- **Seat allocation.** Use one inventory row per showtime and physical seat. A transaction locks those rows when holding or selling seats. Expiry or cancellation releases inventory while retaining booking history. Verify that every seat belongs to the showtime's room, and review how seats are released after hold expiry and how concurrent holds interact.
- **Scheduling and pricing.** Review a PostgreSQL exclusion constraint or transactional locking to prevent overlapping active showtimes in one room. Validate room format and pricing precedence. Snapshot unit prices and quantities when booking so price edits preserve transaction history.
- **Tickets and service events.** A confirmed seat can yield one ticket with a check-in timestamp and operator. Deduplicate verified payment events by external event ID and record notification jobs in a Core outbox. Add idempotency records for retried booking and check-in requests.
- **Reporting.** Define revenue using confirmed payments and agreed cancellation/refund rules. Derive tickets sold and occupancy from confirmed seat allocations and showtime inventory by cinema, movie and time range.
