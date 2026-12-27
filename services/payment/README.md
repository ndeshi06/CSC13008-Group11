# Payment Service

Private Express 5 service responsible for creating and managing payment sessions, integrating with SePay Sandbox, processing verified SePay IPN notifications, and delivering signed payment-status callbacks to Core API through its webhook outbox.

## Internal endpoints

- `POST /internal/v1/payment-sessions`
- `GET /internal/v1/payment-sessions/{paymentSessionId}`
- `POST /internal/v1/payment-sessions/{paymentSessionId}/cancel`
- `GET /health`

Payment results are confirmed through verified SePay IPN notifications. Browser redirects are not considered proof of payment. SePay sends no IPN for a cancelled checkout, so a session is marked `failed` only after the SePay Order API confirms the order is cancelled. Mock Payment simulation endpoints have been removed.

Requests require `X-API-Key` and a short-lived Ed25519 service JWT. See [Payment OpenAPI](../../docs/api/payment-openapi.json) and [service contracts](../../docs/service-contracts.md).

## SePay configuration

The service supports SePay Sandbox and Production through the `sepay-pg-node` SDK.

**Why use the SePay SDK?**

The SePay SDK is used to initialize checkout fields and handle the
parameter structure and signing format expected by SePay. Generating
these fields manually could introduce inconsistencies in parameter
ordering, signing, or compatibility with SePay's checkout API.
Using the SDK reduces implementation errors and makes future
integration changes easier to maintain.

Copy `services/payment/.env.example` to `services/payment/.env` and configure these variables:

| Variable | Description |
|---|---|
| `SEPAY_ENV` | SePay environment: `sandbox` or `production`. Use `sandbox` for development. |
| `SEPAY_MERCHANT_ID` | Merchant ID provided by SePay. |
| `SEPAY_SECRET_KEY` | Merchant Secret Key used by the SDK to initialize and sign checkout data. |
| `SEPAY_IPN_SECRET` | IPN Secret Key used to authenticate incoming IPN requests through the `X-Secret-Key` header. |
| `PUBLIC_APP_URL` | The frontend URL used by Core API for CORS. Compose defaults to `http://localhost:${WEB_PORT}`, with `WEB_PORT=8080` by default. |
| `SEPAY_SUCCESS_URL` | Optional browser redirect after checkout. Defaults to the root of `PUBLIC_APP_URL`, or `http://localhost:5173/` when running directly without a configured frontend URL. |

Set `PUBLIC_APP_URL` (or `SEPAY_SUCCESS_URL`) to the exact browser origin
serving the React app. For Vite on port 5173, set
`PUBLIC_APP_URL=http://127.0.0.1:5173` before starting Compose; the Compose
default points to its built frontend on port 8080. SePay return URLs carry the
payment session ID and a short-lived HMAC capability. A cancelled return uses
that capability to ask Core API to reconcile the exact session, so cancellation
does not depend on `BroadcastChannel` sharing an origin with the booking tab.

**Important:** `SEPAY_SECRET_KEY` and `SEPAY_IPN_SECRET` are two different credentials. Do not use one in place of the other.

For local standalone development (`npm run dev --workspace @cinema/payment-service`), configure these variables in `services/payment/.env`. When running the stack with **Docker Compose**, define `SEPAY_ENV`, `SEPAY_MERCHANT_ID`, `SEPAY_SECRET_KEY`, and `SEPAY_IPN_SECRET` in the repository root `.env` instead, and wrap any secret containing `$` in single quotes (`'...'`) so Docker Compose does not expand `$...` as a variable.

For local development, use the Sandbox Merchant ID and Merchant Secret Key from the SePay Sandbox dashboard. Configure an IPN Secret Key in the dashboard and set the same value in `SEPAY_IPN_SECRET`.

Never commit `.env` files or share credential values.

## Public IPN endpoint

SePay must be able to reach the IPN endpoint over a public HTTPS URL. A localhost address such as `http://127.0.0.1:3001` cannot be used directly in the SePay dashboard.

The public cloud demo deploys Payment Service on Render. Its health endpoint is `https://cinema-payment-service-rssu.onrender.com/health` and its IPN endpoint is:

```text
POST https://cinema-payment-service-rssu.onrender.com/webhooks/sepay
```

Configure the SePay dashboard to use this URL and the same `SEPAY_IPN_SECRET` configured in the Render Payment Service environment. See [the deployment guide](../../docs/deployment.md) for the complete cloud configuration and free-tier caveats.

For local standalone development, expose port `3001` through your own public HTTPS reverse proxy or tunnel and append `/webhooks/sepay`. Keep the endpoint stable while testing; if its URL changes, update the IPN URL in the SePay dashboard.

## Configure IPN in SePay Dashboard

In the SePay Sandbox dashboard:

1. Open the Payment Gateway configuration.
2. Open the IPN configuration section.
3. Set the IPN URL to the Payment Service public HTTPS URL ending in `/webhooks/sepay` (`https://cinema-payment-service-rssu.onrender.com/webhooks/sepay` for the Render deployment, or your own HTTPS proxy/tunnel URL for local development).
4. Set the authentication method to `SECRET_KEY`.
5. Configure the IPN Secret Key and use the exact same value for `SEPAY_IPN_SECRET` in the Payment Service environment.
6. Save the configuration and ensure IPN notifications are active.

SePay sends the IPN request with the `X-Secret-Key` header when `SECRET_KEY` authentication is configured. The Payment Service rejects requests with a missing or incorrect secret.

## Run and verify Sandbox payment

1. Configure the Sandbox credentials in `services/payment/.env` and set `PUBLIC_APP_URL` to the frontend URL, including its port.
2. Start the required PostgreSQL database and Core API services.
3. Start the Payment Service:

   ```bash
   npm run dev --workspace @cinema/payment-service
   ```

4. Configure the public Payment Service IPN URL in the SePay Sandbox dashboard (`https://cinema-payment-service-rssu.onrender.com/webhooks/sepay` for the Render deployment, or your own HTTPS proxy/tunnel URL for local development).
5. Start the web application and create a booking that proceeds to payment.
6. Select the SePay checkout option and complete the payment using the Sandbox flow and test instructions provided by SePay.
7. Verify that SePay sends an IPN notification to the configured public URL.
8. Verify that the payment session is updated only after a valid IPN notification is received and that the corresponding payment-status callback is delivered to Core API.

The IPN handler processes `ORDER_PAID` notifications and validates the order status (`CAPTURED`), transaction status (`APPROVED`), transaction type (`PAYMENT`), currency (`VND`), invoice number, and matching order and transaction amounts.

A browser redirect to `SEPAY_SUCCESS_URL` does not prove that payment succeeded. The payment status must be confirmed by the verified IPN notification.

## Database and other service configuration

The service owns a PostgreSQL database configured with `PAYMENT_DATABASE_URL` or `PGHOST`, `PGUSER`, `PGDATABASE`, and `PGPASSWORD`.

Other required service settings include:

- `PAYMENT_SERVICE_API_KEY`
- `CORE_SERVICE_PUBLIC_KEY`
- `PAYMENT_WEBHOOK_SECRET`
- `CORE_API_INTERNAL_URL`

`PAYMENT_WEBHOOK_SECRET` is shared with Core API and signs the browser return
capability as well as payment webhook events. Keep it at least 32 bytes and
unique per environment.

The webhook outbox retries transient Core API failures with exponential backoff. Docker Compose supplies the local database and internal service URL.

## Development checks

```bash
npm run dev --workspace @cinema/payment-service
npm run lint --workspace @cinema/payment-service
```

**Note:** Sandbox integration is supported. Production integration has not yet been verified. In the Render free-tier deployment, outbound SMTP is blocked; SePay IPN processing and ticket issuance still work, while Notification Service email delivery fails with `ESOCKET` and retries. SePay dashboard IPN callback registration must point to the Render endpoint above before relying on hosted-checkout callbacks.
