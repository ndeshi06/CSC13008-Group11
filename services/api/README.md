# Core API

Express 5 service for catalog, accounts, booking, checkout, payment confirmation and cinema operations. Core API is the only public business API.

## Main endpoints

- Public catalog and seats: `/api/v1/movies`, `/cinemas`, `/showtimes`, `/combos`, `/showtimes/{id}/seats`.
- Auth and account: `/auth/*`, `/me`, `/me/bookings`.
- Booking: `/bookings/holds`, `/bookings/{id}`, payment sessions, tickets, lookup and cancellation. SePay cancelled-return redirects use the signed `/bookings/{bookingId}/payment-sessions/{paymentSessionId}/cancel-return` route to reconcile the exact session across browser origins.
- Operations: `/admin/*`, `/management/rooms`, `/management/showtimes`, `/management/bookings`, `/management/bookings/{bookingId}`, `/management/bookings/{bookingId}/cancel`, `/staff/*`, `/reports/summary`.
- Payment callback: `/api/v1/internal/v1/payments/webhook`, HMAC signed by Payment Service.

Showtimes opened for sale automatically move from `on_sale` to `started` at `starts_at`, then to `completed` at `ends_at`. The Core API checks due transitions every five seconds and once at startup; managers do not need to start or finish showtimes manually.

Staff check-in is available from 30 minutes before `starts_at` through 15 minutes after it. Tickets must be confirmed and the showtime must be `on_sale` or `started`; cancelled, completed, or draft showtimes are rejected.

Full request/response schemas are in [Core OpenAPI](../../docs/api/openapi.json). Database tables and constraints are in [ERD](../../docs/database-erd.md).

## Database and configuration

Core uses PostgreSQL 17 and Knex migrations. Configure `DATABASE_URL` or `PGHOST`/`PGUSER`/`PGDATABASE`, `JWT_SECRET`, `GUEST_TOKEN_SECRET`, `TICKET_QR_SECRET`, `PAYMENT_WEBHOOK_SECRET`, the service API keys, and the Ed25519 service private key. Secrets must be unique per environment and at least 32 bytes where required. Auth and checkout behavior is described in [service contracts](../../docs/service-contracts.md).

`TRUST_PROXY_HOPS` is empty by default for local development. Set it to the number of trusted reverse-proxy hops when Core API runs behind proxies (for example, `4` for the current Vercel rewrite to Render deployment) so `express-rate-limit` keys clients by forwarded client IP instead of the shared proxy address. Do not enable it locally without matching proxy topology.

## Run and verify

From the repository root:

```bash
npm run db:migrate --workspace @cinema/api
npm run db:seed --workspace @cinema/api
npm run dev:api
npm run lint --workspace @cinema/api
npm run test:api --workspace @cinema/api
```

`npm run test:db` needs a separate disposable PostgreSQL database through `TEST_DATABASE_URL`.
