# W3-03 — Test report

**Date:** 2026-12-17

**Scope:** seat-map and hold route validation, frontend seat-selection E2E, and CI test reporting.

## Status

**Partial.** W3-02's seat-selection UI is implemented in the current feature branch. Route-level checks, CI reporting, and mocked frontend E2E are in place. PostgreSQL booking behavior and a live Compose booking flow still depend on W3-01's Core API/database implementation.

## Implemented in this work

- Replaced the Core API route tests with Vitest and Supertest.
- Reused the completed W3-02 seat-selection UI and its existing mocked Playwright coverage.
- Added coverage output for `services/api` in text, HTML, and LCOV formats.
- Added API coverage artifact upload and the existing frontend unit-test command to GitHub Actions.
- Kept the existing Playwright HTML report, failure trace, screenshot, and artifact upload configuration.
- Configured authenticated Docker Hub pulls for the PostgreSQL service and Docker Compose job.

## GitHub Actions setup

Create these repository Actions secrets before running the Docker-backed jobs:

- `DOCKERHUB_USERNAME`: Docker Hub username.
- `DOCKERHUB_TOKEN`: a Docker Hub access token with permission to pull public images.

The PostgreSQL service is pulled before workflow steps start, so it uses the service's `credentials` configuration. The Compose job logs in before pulling PostgreSQL and the Node base images. Do not commit or paste the token into the repository.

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

- The W3-01 backend dependency is not present in this checkout: `bookingService.getSeatMap` and `bookingService.createHold` still return `NOT_IMPLEMENTED` (HTTP 501).
- There is no booking/seat-inventory migration yet, so PostgreSQL tests for transaction rollback, concurrent holds, and hold expiration cannot be added against real booking behavior.
- Current Playwright seat-flow tests stub the API. A real guest E2E through Docker Compose must wait for W3-01's booking implementation.
- One local Playwright run passed; a single run is not enough to establish that the suite is non-flaky.

## Remaining project work outside W3-03

These gaps were visible in the current checkout during the project review; they are not part of this test-only task:

- Complete the booking lifecycle after seat hold: combo selection, checkout, payment session, confirmed booking, QR ticket, guest lookup/cancel, and customer booking history.
- Implement registration/login, refresh-token rotation, account ownership checks, role authorization, and cinema scoping.
- Implement admin setup and management workflows, manager showtime operations, staff attendee/check-in workflows, and reports.
- Implement payment and notification service behavior, including verified service-to-service requests, webhook handling, email, and QR delivery.
- Extend Docker Compose to run the full demo system; provide deployment URLs and browsable API documentation.
- Complete the PDF report, contribution spreadsheet, member videos, YouTube playlist, self-evaluation, and submission form. These deliverables were not found in this checkout and may be managed externally.
- Raise API coverage to at least 60% and produce the required security and performance evidence, including Lighthouse and autocannon results.

## Reproduction

```bash
npm run test:api
npm run test:web
npm run test:e2e
npm run lint
```

For the PostgreSQL suite, use a dedicated test database and run `npm run test:db`; do not point `TEST_DATABASE_URL` at a development or production database.
