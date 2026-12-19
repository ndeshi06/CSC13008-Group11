import { describe, expect, it } from 'vitest';
import { createTicketQrPayload, ticketQrKey, verifyTicketQrPayload } from '../src/management/ticket-security.js';

const ticketId = '7ea820de-4ddd-4b9a-b276-9114b202ee01';
const secret = 'ticket-qr-test-secret-with-32-bytes';

describe('signed ticket QR payloads', () => {
  it('requires a QR signing secret with at least 32 bytes', () => {
    expect(() => ticketQrKey('short')).toThrow(/32 bytes/);
  });

  it('signs a ticket UUID without embedding customer data', () => {
    const payload = createTicketQrPayload(ticketId, secret);
    expect(payload).toMatch(new RegExp(`^${ticketId}\\.[A-Za-z0-9_-]{43}$`));
    expect(payload).not.toContain('@');
  });

  it('verifies a signed QR payload and returns only its lookup data', () => {
    const payload = createTicketQrPayload(ticketId, secret);
    expect(verifyTicketQrPayload(payload, secret)).toMatchObject({ ticketId, hash: expect.any(Buffer) });
  });

  it('rejects a payload signed with another key', () => {
    const payload = createTicketQrPayload(ticketId, secret);
    expect(verifyTicketQrPayload(payload, `${secret}-different`)).toBeNull();
  });

  it('rejects a modified ticket ID', () => {
    const payload = createTicketQrPayload(ticketId, secret);
    expect(verifyTicketQrPayload(payload.replace(ticketId, '00000000-0000-4000-8000-000000000001'), secret)).toBeNull();
  });

  it('rejects malformed payloads and excessive length', () => {
    expect(verifyTicketQrPayload('not-a-ticket', secret)).toBeNull();
    expect(verifyTicketQrPayload('x'.repeat(300), secret)).toBeNull();
  });

  it('hashes the exact QR value for database lookup', () => {
    const payload = createTicketQrPayload(ticketId, secret);
    expect(verifyTicketQrPayload(payload, secret).hash).toHaveLength(32);
  });

  it('normalizes UUIDs to lower case before signing', () => {
    const payload = createTicketQrPayload(ticketId.toUpperCase(), secret);
    expect(payload.startsWith(ticketId)).toBe(true);
  });
});
