W4-05 Integration / Regression test run
Date: 2026-12-20 (Asia/Ho_Chi_Minh)

$ npm run test:api
PASS — Vitest: 12 files, 130 tests. Statements 62.56%; lines 67.85%.
PASS — Node: 6 tests (seat rules, payment expiry webhook, Payment/Notification health).

$ npm run test:web
PASS — 6 tests.

$ npm run test:db
PASS — PostgreSQL integration: 47 tests; 0 failed.
Database URL was supplied from local Compose settings without printing credentials. Test schema dropped at teardown.

$ npm run test:e2e:integration
PASS — 3 tests, real Core API + PostgreSQL, no business API mocks.
Ports: API 3300, web 5176. Test schema dropped at teardown.

$ E2E_PORT=5177 npm run test:e2e
PASS — 74 tests, Chromium, against the main-based local frontend.

$ npm run lint
PASS — web, payment, notification, and API workspaces.

Final observed issues:
- PostgreSQL test account email collided with a seeded manager; test fixture changed, rerun passed.
- Seat polling assertion raced once in parallel Playwright; changed to expect.poll, final full run passed.
- Real API integration ports/origin were made configurable; final real API + PostgreSQL run passed.

Coverage limit:
The repository has no automated real-service E2E for Payment Service -> Core webhook -> Notification Service/Mailpit.
Payment/webhook and notification retry cases passed at mocked/unit boundaries only; they are not claimed as full-stack verified.
