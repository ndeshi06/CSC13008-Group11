# W4-05 Integration / Regression Test Run

**Report date:** 2026-12-22 (Asia/Ho_Chi_Minh)
**Base branch:** `origin/main`

## 1. Automated test results

### 1.1 Core API

**Latest verified run — 2026-12-22**

```text
npm.cmd run test:api

PASS — Vitest: 13 files, 141 tests.
Statements: 63.44%.
Branches: 52.06%.
Functions: 69.47%.
Lines: 68.49%.

PASS — Node service/API tests: 19 tests.
```

### 1.2 Frontend

```text
npm run test:web

PASS — 6 tests.
```

### 1.3 PostgreSQL integration

```text
npm run test:db

PASS — 47 tests; 0 failed.
```

Database URL was supplied from local PostgreSQL settings without printing credentials. The temporary test schema was dropped at teardown.

### 1.4 Integration E2E — Admin/Manager, booking and Staff

**Latest verified aggregate run — 2026-12-22**

```text
npm.cmd run test:e2e:integration

Running 18 tests using 1 worker

18 passed.
```

The aggregate suite covers Admin/Manager management, booking and Staff check-in scenarios using the real API and PostgreSQL.

The 18/18 result represents the entire execution of this command. The 12 Admin/Manager tests and 6 booking/Staff tests described in Sections 1.7 and 1.8 are breakdowns of the integration coverage, not additional tests to be added to the aggregate total.

### 1.5 Playwright UI regression

```text
E2E_PORT=5177 npm run test:e2e

PASS — 74 tests.
Browser: Chromium.
Target: main-based local frontend.
```

### 1.6 Workspace lint

```text
npm run lint

PASS — web, payment, notification and API workspaces.
```

### 1.7 Admin / Manager real API + PostgreSQL E2E

**Command:**

```powershell
npx.cmd playwright test e2e/integration/admin-manager-real-api.spec.js --config=playwright.integration.config.js
```

**Verified run:** 12/12 passed.

Coverage includes:

- Admin creates and updates cinema records through the UI.
- Admin creates and updates movie records through the UI.
- Admin creates and updates rooms through the UI.
- Admin creates and updates showtimes through the UI.
- Changes are verified against PostgreSQL and subsequent API requests.
- Manager access to permitted showtime management functions.
- Manager is denied access to Admin-only management functions.
- Manager cannot manage showtimes outside the assigned cinema.
- Unauthenticated and invalid-token requests are rejected.
- Admin, Manager and Staff authorization boundaries are tested.

### 1.8 Staff check-in and booking real API + PostgreSQL E2E

**Command:**

```powershell
npx.cmd playwright test e2e/integration/booking-real-api.spec.js --config=playwright.integration.config.js
```

**Verified run:** 6/6 passed.

Coverage includes:

- Staff checks in a valid ticket through the UI.
- A successfully checked-in ticket cannot be reused.
- Invalid QR payload is rejected.
- Ticket associated with an expired booking is rejected.
- Database check-in state is verified, including `checked_in_at` and `checked_in_by`.
- Rejected check-ins do not incorrectly update the ticket state.

### 1.9 Payment + Notification real-service Compose E2E

**Latest verified command:**

```powershell
npx.cmd playwright test e2e/compose-integration/payment-notification-real-services.spec.js --config=playwright.compose.integration.config.js
```

**Latest result:**

```text
Running 9 tests using 1 worker

9 passed (28.7s)
```

The suite uses real Core API, Payment Service, Notification Service, PostgreSQL and Mailpit.

| Scenario | Result |
|---|---:|
| Failed payment does not issue tickets | PASS |
| Successful payment is idempotent and delivers QR email | PASS |
| Signed webhook idempotency and changed-payload replay rejection | PASS |
| Payment Service recovery without duplicate payment or tickets | PASS |
| Notification Service recovery without duplicate tickets | PASS |
| Invalid webhook signature rejection | PASS |
| Expired webhook timestamp rejection | PASS |
| Conflicting event after payment state changes | PASS |
| Webhook retry after initial Core API processing failure | PASS |
| **Total** | **9/9 PASS** |

**Additional verified assertions:**

- Invalid signatures are rejected with HTTP 401.
- Expired webhook timestamps are rejected with HTTP 401.
- Reusing an event ID with changed contents is rejected with HTTP 409 `EVENT_ID_CONFLICT`.
- A new conflicting event after a terminal payment state is rejected.
- A failed initial webhook processing attempt is retried successfully.
- Successful processing creates the expected payment event and does not issue duplicate tickets.
- Payment and notification recovery scenarios do not create duplicate tickets.
- Notification delivery is checked through Mailpit.

## 2. Issues found and resolved

- PostgreSQL test account email collided with a seeded manager. The test fixture was changed to use a separate email; the final database test run passed 47/47.
- A seat polling assertion raced once in parallel Playwright execution. It was changed to `expect.poll`; the final full regression run passed 74/74.
- Real API integration ports and allowed origins were made configurable to avoid conflicts with local services.
- The real-service webhook test initially executed against the wrong Docker Compose project when multiple projects were running. The test helper was updated to explicitly target `csc13008-w405-integration`.
- Full real-service E2E execution initially encountered HTTP 429 because the booking hold rate limit was fixed at 10 requests per minute. The Core API now supports `BOOKING_HOLD_RATE_LIMIT`; the application and Compose default remain 10, while the documented Compose integration command explicitly sets `BOOKING_HOLD_RATE_LIMIT=100`.
- Assertions for unconfirmed booking ticket requests were corrected to expect HTTP 409 `BOOKING_NOT_CONFIRMED`.
- Ticket-list assertions were corrected to inspect the response's `data` array rather than the response object.

## 3. Manual verification

### 3.1 Manual real-service payment and notification flow — 2026-12-21

**Environment:** isolated local Docker Compose project `csc13008-w405-integration`.

The following flow was manually verified using real Core API, Payment Service, Notification Service, PostgreSQL and Mailpit.

1. Created a booking for seat A1 through the real Core API.
2. Updated booking contact information.
3. Created a pending payment session through Core API → Payment Service.
4. Simulated a successful payment through the real Payment Service.
5. Observed booking status `confirmed`.
6. Retrieved the issued ticket from Core API.
7. Checked Mailpit and found one confirmation email.
8. Inspected message metadata and HTML. The QR image was embedded inline using `cid:ticket-0`, with a matching inline PNG attachment.

**Result: PASS — one successful real-service booking/payment/notification flow.**

This manual flow is supplementary evidence. It is not counted as an automated Playwright test.

### 3.2 Automated versus manual verification

| Verification | Type | Result |
|---|---|---:|
| Admin/Manager management flows | Automated Playwright + real API + PostgreSQL | 12/12 PASS |
| Booking and Staff check-in flows | Automated Playwright + real API + PostgreSQL | 6/6 PASS |
| Full Integration E2E suite | `npm.cmd run test:e2e:integration` | 18/18 PASS |
| Payment/Notification/webhook flows | Automated Playwright + real Compose services | 9/9 PASS |
| Successful booking/payment/email flow on 2026-12-21 | Manual real-service verification | PASS |
| Core API, DB, frontend and UI regression | Automated test commands | See Section 1 |

The 18/18 aggregate result includes the Admin/Manager 12-test group and the booking/Staff 6-test group. These breakdowns must not be added again to the aggregate total.

Manual verification is not added to automated test totals.

## 4. Coverage limitations

- The latest recorded Core API Vitest run reports 63.44% statement coverage, 52.06% branch coverage, 69.47% function coverage and 68.49% line coverage.
- These percentages apply to the reported Core API test run only. They are not full-project or full-stack coverage percentages.
- Playwright test counts represent executed test cases, not code coverage percentages.
- Admin/Manager and Staff flows now have real API and PostgreSQL-backed E2E coverage for the scenarios listed above. This does not establish coverage of every management or check-in edge case.
- Payment and Notification E2E tests cover the listed recovery, retry, webhook signature, timestamp, replay and duplicate-ticket scenarios. They do not prove every possible concurrency or delivery-failure condition.
- Email rendering and Vietnamese text encoding in an actual end-user email client have not been independently verified.
- No production database or real customer email was used.
- Sensitive guest tokens and QR payloads were intentionally excluded from this report.

## 5. Overall result

### Recorded automated results

| Suite | Recorded result |
|---|---:|
| Core API — Vitest | 141/141 |
| Node service/API tests | 19/19 |
| Frontend | 6/6 |
| PostgreSQL integration | 47/47 |
| Playwright UI regression | 74/74 |
| Admin/Manager real API + PostgreSQL E2E | 12/12 |
| Booking and Staff check-in real API + PostgreSQL E2E | 6/6 |
| Full Integration E2E aggregate (`npm.cmd run test:e2e:integration`) | 18/18 |
| Payment + Notification real-service Compose E2E | 9/9 |
| Workspace lint | PASS |

**Important:** The 18/18 Integration E2E result is the aggregate result of one execution of `npm.cmd run test:e2e:integration`. The 12/12 Admin/Manager and 6/6 booking/Staff results describe the coverage breakdown and must not be counted again as additional tests.

These results come from their respective recorded runs and should not be presented as one single full-suite execution.

A separate manual real-service flow was also verified, including booking confirmation, ticket issuance and QR email delivery to Mailpit. It is reported separately and is not included in automated test totals.

## 6. CI and execution evidence

**Pull request:** https://github.com/ndeshi06/CSC13008-Group11/pull/49

**GitHub Actions workflow:** Cinema Booking CI

**Latest recorded CI run:** [Run #172](https://github.com/ndeshi06/CSC13008-Group11/actions/runs/51108552260)

- Event: `pull_request`
- Branch: `feat/33-w4-05-integration-testing-main`
- Commit: `95a60b191a928d43eccaabe1863f5360c7c68b5c`
- Overall result: **SUCCESS**
- Jobs: **4/4 passed**

The successful CI run includes:

- Install, lint, API tests, frontend tests, contract validation, build and standard Playwright E2E.
- PostgreSQL integration tests, including `test:db`, `test:db:demo` and Real Core API + PostgreSQL integration E2E.
- Docker Compose demo smoke test using `compose.yaml`.
- Docker Compose demo smoke test using `compose.yaml` with `compose.demo.yaml`.

**CI scope limitation:** The successful CI run confirms the jobs and steps executed by Run #172. The separately recorded Admin/Manager 12-test suite, booking/Staff 6-test suite and Payment/Notification 9-test Compose suite should only be described as CI-verified if their corresponding test commands are explicitly included in the workflow run. Otherwise, retain their local execution results as separate evidence.

For reproducibility, retain:

- The CI run link and final job status.
- Playwright terminal output for Admin/Manager tests.
- Playwright terminal output for Staff/booking tests.
- Playwright terminal output showing 9/9 Payment/Notification Compose tests.
- HTML Playwright reports and failure traces where relevant.
- No coverage beyond the explicitly recorded Core API metrics is claimed in this report.
