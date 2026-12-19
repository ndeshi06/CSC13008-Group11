# Notification Service

Private Express 5 service that deduplicates fixed notification templates, renders escaped email, generates ticket QR images, and retries SMTP failures from its own PostgreSQL queue.

## Internal endpoints

- `POST /internal/v1/notifications`
- `GET /internal/v1/notifications/{id}`
- `GET /health`

Only the fixed `booking-confirmed`, `verify-email`, and `reset-password` templates are accepted. Requests require the Core API key and a short-lived Ed25519 service JWT. See [Notification OpenAPI](../../docs/api/notification-openapi.json) and [service contracts](../../docs/service-contracts.md).

## Database and configuration

The service owns a PostgreSQL database configured with `NOTIFICATION_DATABASE_URL` or the standard `PG*` variables. Configure `NOTIFICATION_SERVICE_API_KEY`, `CORE_SERVICE_PUBLIC_KEY`, `MAIL_HOST`, `MAIL_PORT`, and `MAIL_FROM`. Docker Compose uses Mailpit; its inbox UI is at `http://localhost:8025`.

## Run and verify

```bash
npm run dev --workspace @cinema/notification-service
npm run lint --workspace @cinema/notification-service
```
