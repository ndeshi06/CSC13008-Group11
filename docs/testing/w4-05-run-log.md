# W4-05 Integration / Regression Test Run

**Date:** 2026-12-20 to 2026-12-21 (Asia/Ho_Chi_Minh)
**Base branch:** `origin/main`

## 1. Automated test results

### Core API

```text
$ npm run test:api

PASS — Vitest: 12 files, 130 tests.
Statements: 62.56%; lines: 67.85%.
PASS — Node: 6 tests.
```

Node tests cover seat rules, Payment Service expiry webhook and Payment/Notification health checks.

### Frontend

```text
$ npm run test:web

PASS — 6 tests.
```

### PostgreSQL integration

```text
$ npm run test:db

PASS — 47 tests; 0 failed.
```

Database URL was supplied from local PostgreSQL settings without printing credentials. The temporary test schema was dropped at teardown.

### Core API + PostgreSQL Playwright integration

```text
$ npm run test:e2e:integration

PASS — 3 tests.
Real Core API + PostgreSQL; no business API mocks.
API port: 3300.
Web port: 5176.
Test schema dropped at teardown.
```

### Playwright UI regression

```text
$ E2E_PORT=5177 npm run test:e2e

PASS — 74 tests.
Browser: Chromium.
Target: main-based local frontend.
```

### Workspace lint

```text
$ npm run lint

PASS — web, payment, notification and API workspaces.
```

## 2. Issues found and resolved

- PostgreSQL test account email collided with a seeded manager. The test fixture was changed to use a separate email; the final database test run passed 47/47.
- A seat polling assertion raced once in parallel Playwright execution. It was changed to `expect.poll`; the final full regression run passed 74/74.
- Real API integration ports and allowed origins were made configurable to avoid conflicts with local services. The final Core API + PostgreSQL integration run passed 3/3.
- The real-service webhook test initially executed against the wrong Docker Compose project when multiple projects were running. The test helper was updated to explicitly target `csc13008-w405-integration`; the final real-service E2E run passed 3/3.

## 3. Manual real-service E2E — 2026-12-21

**Environment:** isolated local Docker Compose project `csc13008-w405-integration`.

The following test used real Core API, Payment Service, Notification Service, PostgreSQL and Mailpit. Payment and notification services were not mocked.

### Test flow

1. Created a booking for seat A1 through the real Core API.
2. Updated booking contact information.
3. Created a pending payment session through Core API → Payment Service.
4. Simulated a successful payment through the real Payment Service.
5. Polled Core API and observed booking status `confirmed`.
6. Retrieved the issued ticket from Core API.
7. Checked Mailpit and found one confirmation email addressed to `qa.integration@example.test`.
8. Inspected the message metadata and HTML. The QR image was embedded inline using `cid:ticket-0`; Mailpit reported an inline PNG with the matching Content-ID.

**Result: PASS — one successful real-service booking/payment/notification flow.**

### Verified flow

```text
Core API
  → Payment Service
  → Signed webhook
  → Core API booking confirmation
  → Ticket issuance
  → Notification Service
  → SMTP
  → Mailpit
```

### Limitations

- Manual test only; not an automated Playwright scenario.
- Only the successful payment path was verified in this manual run.
- Automated real-service tests separately cover failed payment and signed webhook replay behavior.
- Cross-service concurrency and service-unavailable retry were not verified end-to-end in this manual run.
- Email text encoding requires separate verification in an actual email client.
- No production database or real customer email was used.
- Sensitive guest tokens and QR payloads were intentionally excluded from this report.

## 4. Coverage limitations

- Automated real-service E2E covers successful and failed payment flows across Core API, Payment Service, Notification Service and Mailpit.
- Signed webhook handling is also covered: a valid event is accepted, replaying the same event with the same payload is handled idempotently, and reusing the event ID with a changed payload is rejected with HTTP 409 `EVENT_ID_CONFLICT`.
- These tests do not establish coverage for every possible webhook replay or duplicate-delivery condition.
- Cross-service concurrency and service-unavailable retry/timeout remain unverified end-to-end against real services.
- Existing mocked/unit tests are not claimed as full-stack verification.
- Admin/management and check-in flows still lack DB-backed full-stack E2E coverage. Some check-in behavior is covered by PostgreSQL integration tests, but this is not equivalent to full-stack E2E coverage.

## 5. Overall result

All recorded automated test suites passed in their final reported runs:

- Core API: 130/130.
- Node suites: 6/6.
- Frontend: 6/6.
- PostgreSQL integration: 47/47.
- Core API + PostgreSQL Playwright integration: 3/3.
- Playwright UI regression: 74/74.
- Payment + Notification real-service Playwright E2E: **3/3**.
- Workspace lint: PASS.

A separate manual real-service E2E flow was also verified, including booking confirmation, ticket issuance and QR email delivery to Mailpit.

The automated real-service E2E suite covers failed payment, successful payment and signed webhook idempotency/replay behavior. The results do not establish complete automated full-stack coverage. Cross-service concurrency, service-unavailable retry, management/check-in full-stack scenarios and actual email-client rendering remain documented as coverage gaps.

## 6. Automated real-service Payment + Notification E2E — 2026-12-21

**Command:**

```powershell
npm.cmd run test:e2e:compose-integration
```

The latest run in the isolated W4-05 Compose project used
`npm run test:e2e:compose-integration` and completed with **3 passed, 0 failed
(6.6s)**.

**Environment:**

- Docker Compose integration stack `csc13008-w405-integration`.
- Core API, Payment Service and Notification Service.
- PostgreSQL databases.
- Mailpit SMTP test server.
- No mocked service calls in these scenarios.
- Core API host endpoint: `http://127.0.0.1:13300`.
- Mailpit host endpoint: `http://127.0.0.1:18026`.

**Results:**

| Scenario | Result |
|---|---:|
| Failed payment keeps booking held and does not issue tickets | PASS |
| Successful payment confirms booking, issues ticket and delivers QR email | PASS |
| Signed webhook is idempotent and rejects changed-payload replay with the same event ID | PASS |
| Total | **3/3 PASS** |

**Verified assertions:**

- Failed payment updates the payment status and keeps the booking held.
- Failed payment does not issue tickets.
- Successful payment confirms the booking.
- Successful payment creates a ticket with QR payload.
- Repeated payment simulation with the same idempotency key does not create duplicate tickets.
- Notification email reaches Mailpit.
- Email HTML references the inline QR image using `cid:ticket-0`.
- Mailpit reports the matching inline PNG attachment.
- A valid signed webhook is accepted with HTTP 204.
- Replaying the same event with the same event ID and payload is accepted idempotently with HTTP 204.
- Reusing the same event ID with a changed payload is rejected with HTTP 409 `EVENT_ID_CONFLICT`.
- The booking remains confirmed and exactly one ticket exists after the webhook replay attempt.

**Limitations:**

- Cross-service concurrency is not covered by these three scenarios.
- Service-unavailable retry and timeout behavior are not covered end-to-end here.
- The webhook test verifies the specific same-event replay and changed-payload conflict cases; it does not cover every possible duplicate-delivery or replay condition.
- Email rendering and Vietnamese text encoding in an actual email client have not been independently verified.
