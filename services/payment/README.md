# Payment Service

Private Express 5 service that persists demo payment sessions, accepts idempotent simulation requests, expires pending sessions, and retries signed callbacks to Core API from its own webhook outbox.

## Internal endpoints

- `POST /internal/v1/payment-sessions`
- `GET /internal/v1/payment-sessions/{paymentSessionId}`
- `POST /internal/v1/payment-sessions/{paymentSessionId}/simulate`
- `GET /health`

Requests require `X-API-Key` with constant-time comparison and a short-lived Ed25519 service JWT. See [Payment OpenAPI](../../docs/api/payment-openapi.json) and [service contracts](../../docs/service-contracts.md).

## Database and configuration

The service owns a PostgreSQL database configured with `PAYMENT_DATABASE_URL` or `PGHOST`, `PGUSER`, `PGDATABASE`, and `PGPASSWORD`. Configure `PAYMENT_SERVICE_API_KEY`, `CORE_SERVICE_PUBLIC_KEY`, `PAYMENT_WEBHOOK_SECRET`, and `CORE_API_INTERNAL_URL`. The webhook outbox retries transient Core failures with exponential backoff. Docker Compose supplies the local database and internal URL.

## Run and verify

```bash
npm run dev --workspace @cinema/payment-service
npm run lint --workspace @cinema/payment-service
```
