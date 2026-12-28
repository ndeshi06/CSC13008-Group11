
import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

test('notification worker delivers through MAIL_SMTP_SOCKET when configured', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'cinema-notification-'));
  const socketPath = join(directory, 'smtp.sock');
  const commands = [];
  const messages = [];

  const server = net.createServer((socket) => {
    socket.write('220 localhost ESMTP\r\n');
    let buffer = '';
    let inData = false;

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');

      while (buffer.length > 0) {
        if (inData) {
          const end = buffer.indexOf('\r\n.\r\n');
          if (end === -1) return;
          messages.push(buffer.slice(0, end));
          buffer = buffer.slice(end + 5);
          inData = false;
          socket.write('250 2.0.0 Ok\r\n');
          continue;
        }

        const index = buffer.indexOf('\r\n');
        if (index === -1) return;
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        commands.push(line);

        const verb = line.split(' ')[0].toUpperCase();
        if (verb === 'EHLO' || verb === 'HELO') {
          socket.write('250-localhost\r\n250 SMTPUTF8\r\n');
        } else if (verb === 'DATA') {
          inData = true;
          socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
        } else if (verb === 'QUIT') {
          socket.write('221 2.0.0 Bye\r\n');
          socket.end();
        } else {
          socket.write('250 2.0.0 Ok\r\n');
        }
      }
    });
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(socketPath, resolve);
  });
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  });

  const notification = {
    id: 'notification-unix-socket-001',
    template: 'booking-cancelled',
    recipient_email: 'customer@example.com',
    data: {
      bookingCode: 'BK20261220004',
    },
    attempt_count: 0,
  };
  const { db, updates } = createMockDb(notification);
  const worker = createNotificationWorker({
    db,
    env: {
      MAIL_SMTP_SOCKET: socketPath,
      MAIL_FROM: 'Cinema Demo <cinema@localhost>',
    },
  });

  const result = await worker();

  assert.equal(result, true);
  assert.equal(messages.length, 1);
  assert.ok(commands.some((line) => line.startsWith('MAIL FROM:<cinema@localhost>')));
  assert.ok(commands.some((line) => line.startsWith('RCPT TO:<customer@example.com>')));
  assert.match(messages[0], /Subject: Cinema - Booking BK20261220004 cancelled/);
  assert.equal(updates.at(-1).status, 'sent');
});
