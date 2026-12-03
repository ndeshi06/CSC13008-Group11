# Service Contracts — Draft

## Payment service
- Caller: `services/api`
- Purpose: yêu cầu xử lý payment hoặc nhận kết quả payment demo trong project scope.
- Cần chốt trước khi implement: endpoint, auth method, request/response schema, error codes, idempotency key và timeout/retry behavior.
- Không lưu card data hoặc tích hợp real payment provider, trừ khi course scope và team cho phép rõ ràng.

## Notification service
- Caller: `services/api`
- Purpose: gửi booking confirmation hoặc account-related notification.
- Cần chốt trước khi implement: endpoint, auth method, payload, delivery status, error behavior và retry policy.

## Contract review checklist
- [ ] JSON request/response examples
- [ ] Validation rules
- [ ] Service-to-service authentication
- [ ] Timeout/retry policy
- [ ] Idempotency/duplicate handling khi phù hợp
- [ ] Logging và correlation/request ID
