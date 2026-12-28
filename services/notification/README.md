# Notification Service

Private Express 5 service that deduplicates fixed notification templates, renders escaped email, generates ticket QR images, and retries SMTP failures from its own PostgreSQL queue.

## Internal endpoints

- `POST /internal/v1/notifications`
- `GET /internal/v1/notifications/{id}`
- `GET /health`

Only the fixed `booking-confirmed`, `verify-email`, and `reset-password` templates are accepted. Requests require the Core API key and a short-lived Ed25519 service JWT. See [Notification OpenAPI](../../docs/api/notification-openapi.json) and [service contracts](../../docs/service-contracts.md).

## Database and configuration

The service owns a PostgreSQL database configured with `NOTIFICATION_DATABASE_URL` or the standard `PG*` variables. Configure `NOTIFICATION_SERVICE_API_KEY`, `CORE_SERVICE_PUBLIC_KEY`, `MAIL_HOST`, `MAIL_PORT`, and `MAIL_FROM`. Docker Compose uses Mailpit; its inbox UI is at `http://localhost:8025`.

### Embedded Mailpit for cloud demos

For single-container cloud deployments such as Render free, the Docker image includes Mailpit and can run it alongside the service when `EMBEDDED_MAILPIT=true`. The entrypoint starts Mailpit on `127.0.0.1:1025` (SMTP) and `127.0.0.1:8025` (UI), waits for readiness, then starts the service. Mailpit writes its logs to `/dev/null` because Render's local probes send HTTP `HEAD` requests to every listening port, which the SMTP listener would otherwise log as errors every second. In this mode:

- Set `MAIL_HOST=127.0.0.1`, `MAIL_PORT=1025`, `MAILPIT_UI_USER`, and `MAILPIT_UI_PASSWORD` (at least 12 characters).
- The Mailpit UI and API are served from the service root behind HTTP Basic Auth; successful auth sets an `HttpOnly; Secure; SameSite=Strict` session cookie so the WebSocket at `/api/events` works. `/health` and `/internal/*` remain unprotected service endpoints.
- Mailpit keeps messages only in memory inside the container. The inbox is lost on restart, redeploy, or free-tier sleep, and the service cannot send real email outside the container.
- Leave `EMBEDDED_MAILPIT` unset for local development and Docker Compose, which use the separate `mailpit` container.

## Run and verify

```bash
npm run dev --workspace @cinema/notification-service
npm run lint --workspace @cinema/notification-service
```
