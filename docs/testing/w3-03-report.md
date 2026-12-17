# W3-03 — Test report

**Date:** 2026-12-17

**Scope:** Seat-map and hold route validation, frontend seat-selection E2E, and CI test reporting.

## Status

**Partial — QA tests implemented; live booking integration remains blocked.**

The W3-03 branch contains API route tests, API coverage reporting, CI artifact configuration, and Playwright E2E coverage. The frontend seat-selection tests currently use mocked API responses.

The live Core API booking flow is not yet testable because the exported booking service is still connected to placeholder implementations. The existing lower-level hold module is not yet wired into the API service.

## Implemented in this work

- Added and maintained Vitest/Supertest API route tests.
- Reused the W3-02 seat-selection UI and its existing mocked Playwright coverage.
- Added coverage output for `services/api` in text, HTML, and LCOV formats.
- Added API coverage artifact upload and frontend unit-test execution to GitHub Actions.
- Kept Playwright HTML report, failure trace, screenshot, and artifact upload configuration.
- Configured authenticated Docker Hub pulls for the PostgreSQL service and Docker Compose job.
- Expanded API test discovery so the root `test:api` command also runs the Node-based seat-rules and service health suites.

## GitHub Actions setup

The repository requires these Actions secrets for authenticated Docker Hub pulls:

- `DOCKERHUB_USERNAME`: Docker Hub username.
- `DOCKERHUB_TOKEN`: Docker Hub access token with permission to pull images.

The PostgreSQL service is pulled before workflow steps start, so it uses the service's `credentials` configuration. The Compose job logs in before pulling PostgreSQL and Node base images.

Do not commit or paste the token into the repository.

## Test results

| Command / test | Result | Scope / notes |
| --- | --- | --- |
| `npm.cmd run test:api` | **Pass: 12 tests** | 7 Vitest/Supertest route tests, 3 Node seat-rules tests, and 2 service health tests. |
| `npx.cmd playwright test e2e/booking-seats.spec.js` | **Pass: 8/8** | Seat-map interaction, mocked guest hold, conflict handling, retry behavior, polling, keyboard interaction, and responsive layout. |
| `npx.cmd playwright test e2e/routes.spec.js` | **Pass: 41/41** | Route navigation, reload/deep links, movie search/filter behavior, error states, and responsive layout. |
| `npx.cmd playwright test` | **Pass: 49/49** | Entire Playwright E2E suite passed in one combined run. API responses are mocked; this is not a live booking integration test. |
| `npm.cmd run test:web` | Not re-verified after rebase | Requires a fresh run before reporting a passing result. |
| `npm.cmd run lint` | Not re-verified after rebase | Requires a fresh run before reporting a passing result. |
| `npm.cmd run test:db` | Not re-verified after rebase | Requires `TEST_DATABASE_URL` pointing to a dedicated PostgreSQL test database. |

## Coverage

The latest recorded Vitest run reports **25.77% statement coverage** for the current `services/api/src` files.

The booking repository, guest-token, hold-service, idempotency, and seat-rules modules are not adequately covered by the Vitest route suite. The Node-based seat-rules tests run separately and are not included in Vitest's coverage calculation.

Coverage remains below the project's 60% target.

## Findings and remaining work

### Backend integration blocker

- `bookingService.getSeatMap` and `bookingService.createHold` are still mapped to placeholder implementations in `services/api/src/booking-service.js`.
- The API routes call these service methods, so the live booking endpoints cannot currently exercise the actual booking flow and may return HTTP 501.
- A lower-level `createHold` implementation exists in `services/api/src/booking/hold-service.js`, but it is not yet connected to the exported booking service.
- The backend owner should complete and verify the service integration before live API and database-backed booking tests can be completed.

### Test limitations

### Test limitations

- All 49 Playwright tests use mocked API responses. They verify frontend behavior, not the complete live HTTP booking flow.
- PostgreSQL integration tests successfully verify the lower-level guest hold implementation, including concurrency, rollback, idempotency and expiration.
- The exported booking service still maps `getSeatMap` and `createHold` to placeholder implementations. The live HTTP booking routes therefore remain blocked.
- Docker Compose E2E has not been verified locally because Docker is unavailable in the Windows environment.
- Repeated CI runs are still needed to assess test stability and flakiness.

## Remaining project work outside W3-03

These gaps are outside the scope of this test-only task:

- Complete the booking lifecycle after seat hold: combo selection, checkout, payment session, confirmed booking, QR ticket, guest lookup/cancel, and customer booking history.
- Implement registration/login, refresh-token rotation, account ownership checks, role authorization, and cinema scoping.
- Implement admin setup and management workflows, manager showtime operations, staff attendee/check-in workflows, and reports.
- Implement payment and notification service behavior, including verified service-to-service requests, webhook handling, email, and QR delivery.
- Extend Docker Compose to run the full demo system; provide deployment URLs and browsable API documentation.
- Complete the PDF report, contribution spreadsheet, member videos, YouTube playlist, self-evaluation, and submission form.
- Raise API coverage to at least 60% and produce the required security and performance evidence, including Lighthouse and autocannon results.

## Reproduction

Run from the repository root:

```bash
npm run test:api
npm run test:web
npm run test:e2e
npm run lint
```

For the PostgreSQL suite, configure `TEST_DATABASE_URL` to point to a dedicated test database before running:

```bash
npm run test:db
```

Do not point `TEST_DATABASE_URL` at a development or production database.

On Windows PowerShell, use `npm.cmd` and `npx.cmd` if the `npm` or `npx` commands are blocked by the execution policy.