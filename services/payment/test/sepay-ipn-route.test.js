
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

process.env.SEPAY_IPN_SECRET = 'test-ipn-secret';

const { default: app } = await import('../src/app.js');

let server;
let baseUrl;
let transactionCalls = 0;

before(async () => {
  app.locals.db = {
    transaction() {
      transactionCalls += 1;
      throw new Error('Should not process unauthorized IPN');
    },
  };

  server = app.listen(0, '127.0.0.1');

  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });

  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (!server) return;

  await new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
});

test('SePay IPN rejects missing secret', async () => {
  const response = await fetch(`${baseUrl}/webhooks/sepay`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ notification_type: 'ORDER_PAID' }),
  });

  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), {
    error: 'INVALID_IPN_SECRET',
  });
  assert.equal(transactionCalls, 0);
});

test('SePay IPN rejects invalid secret', async () => {
  const response = await fetch(`${baseUrl}/webhooks/sepay`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-secret-key': 'wrong-secret',
    },
    body: JSON.stringify({ notification_type: 'ORDER_PAID' }),
  });

  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), {
    error: 'INVALID_IPN_SECRET',
  });
  assert.equal(transactionCalls, 0);
});
