# W3-03 — Test report

**Date:** 2026-12-17

**Scope:** seat-map and hold route validation, frontend seat-selection E2E, and CI test reporting.

## Implemented in this work

- Replaced the Core API route tests with Vitest and Supertest.
- Added coverage output for `services/api` in text, HTML, and LCOV formats.
- Added API coverage artifact upload and the existing frontend unit-test command to GitHub Actions.
- Kept the existing Playwright HTML report, failure trace, screenshot, and artifact upload configuration.

## Test results

| Command | Result | Scope/notes |
| --- | --- | --- |
| `npm run test:api` | Pass: 7 Vitest/Supertest tests and 2 service health tests | Route forwarding, UUID/body validation, mapped errors, request-size limit, rate limit and `Retry-After`. Booking service is injected or remains the default stub. |
| `npm run test:web` | Pass | Existing seat-booking unit test file. |
| `npm run test:e2e` | Pass: 49 tests | Includes seat-map interaction and guest hold with mocked API responses; this is not a live Core API/Compose booking test. |
| `npm run lint` | Pass | All workspaces with a lint script. |
| `npm run test:db` | Not run locally | Docker socket access is denied in this environment; no local PostgreSQL test service was available. CI has a separate PostgreSQL 17 job. |

## Coverage

Vitest reports **40.2% line coverage** for the current `services/api/src` files (38.07% statements, 22.98% branches, 41.46% functions). This is below the project target of 60%. The current route suite does not execute the existing Node-based PostgreSQL catalog suite under Vitest, and the booking implementation is still missing.

## Findings and remaining work

- `bookingService.getSeatMap` and `bookingService.createHold` still return `NOT_IMPLEMENTED` (HTTP 501).
- There is no booking/seat-inventory migration yet, so PostgreSQL tests for transaction rollback, concurrent holds, and hold expiration cannot be added against real booking behavior.
- Current Playwright seat-flow tests stub the API. A real guest E2E through Docker Compose must wait for the booking service implementation.
- One local Playwright run passed; a single run is not enough to establish that the suite is non-flaky.

## Reproduction

```bash
npm run test:api
npm run test:web
npm run test:e2e
npm run lint
```

For the PostgreSQL suite, use a dedicated test database and run `npm run test:db`; do not point `TEST_DATABASE_URL` at a development or production database.
