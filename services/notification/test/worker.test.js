
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNotificationWorker } from '../src/worker.js';

function createMockDb(notification) {
  const updates = [];
  let selected = false;

  const query = {
    whereIn() { return this; },
    where() { return this; },
    orderBy() { return this; },
    forUpdate() { return this; },
    skipLocked() { return this; },

    async first() {
      if (selected) return null;
      selected = true;
      return notification;
    },

    update(values) {
      updates.push(values);
      return Promise.resolve(1);
    },
  };

  const db = (table) => {
    assert.equal(table, 'notification_messages');
    return query;
  };

  db.transaction = async (callback) => callback((table) => {
    assert.equal(table, 'notification_messages');
    return query;
  });

  return { db, updates };
}

test('booking-cancelled sends cancellation email without QR attachments', async () => {
  const notification = {
    id: 'notification-cancelled-001',
    template: 'booking-cancelled',
    recipient_email: 'customer@example.com',
    data: {
      bookingCode: 'BK20261220001',
    },
    attempt_count: 0,
  };

  const { db, updates } = createMockDb(notification);
  const sentMessages = [];

  const worker = createNotificationWorker({
    db,
    transport: {
      async sendMail(message) {
        sentMessages.push(message);
        return { messageId: 'test-message' };
      },
    },
  });

  const result = await worker();

  assert.equal(result, true);
  assert.equal(sentMessages.length, 1);

  const message = sentMessages[0];

  assert.equal(message.to, 'customer@example.com');
  assert.match(message.subject, /BK20261220001/);
  assert.match(message.text, /cancelled/i);
  assert.match(message.html, /BK20261220001/);
  assert.deepEqual(message.attachments, []);

  assert.equal(updates.at(-1).status, 'sent');
  assert.ok(updates.at(-1).sent_at instanceof Date);
});

test('booking-confirmed sends email with QR attachment', async () => {
  const notification = {
    id: 'notification-confirmed-001',
    template: 'booking-confirmed',
    recipient_email: 'customer@example.com',
    data: {
      bookingCode: 'BK20261220002',
      tickets: [
        {
          qrPayload: 'ticket-qr-payload',
          seat: 'A1',
        },
      ],
    },
    attempt_count: 0,
  };

  const { db, updates } = createMockDb(notification);
  const sentMessages = [];

  const worker = createNotificationWorker({
    db,
    transport: {
      async sendMail(message) {
        sentMessages.push(message);
        return { messageId: 'test-message' };
      },
    },
  });

  const result = await worker();

  assert.equal(result, true);
  assert.equal(sentMessages.length, 1);

  const message = sentMessages[0];

  assert.equal(message.to, 'customer@example.com');
  assert.match(message.subject, /BK20261220002/);
  assert.equal(message.attachments.length, 1);
  assert.equal(message.attachments[0].contentType, 'image/png');
  assert.equal(message.attachments[0].cid, 'ticket-0');

  assert.equal(updates.at(-1).status, 'sent');
});

test('notification worker records delivery failure', async () => {
  const notification = {
    id: 'notification-failed-001',
    template: 'booking-cancelled',
    recipient_email: 'customer@example.com',
    data: {
      bookingCode: 'BK20261220003',
    },
    attempt_count: 0,
  };

  const { db, updates } = createMockDb(notification);

  const worker = createNotificationWorker({
    db,
    transport: {
      async sendMail() {
        const error = new Error('SMTP unavailable');
        error.code = 'ECONNECTION';
        throw error;
      },
    },
  });

  const result = await worker();

  assert.equal(result, true);
  assert.equal(updates.at(-1).last_error_code, 'ECONNECTION');
});
