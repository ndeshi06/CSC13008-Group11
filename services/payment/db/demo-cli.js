import { readFile } from 'node:fs/promises';
import { assertDemoSeedAllowed, paymentManifestPath } from '../../../packages/shared/demo/config.js';
import { createDatabase } from '../src/db.js';
import { seedDemoPayments } from './demo/index.js';

let db;
try {
  assertDemoSeedAllowed(process.env);
  const payments = JSON.parse(await readFile(paymentManifestPath(process.env), 'utf8'));
  db = createDatabase();
  await db.migrate.latest();
  await seedDemoPayments(db, payments);
  console.log(`Seeded or verified ${payments.length} demo payment sessions.`);
} catch (error) {
  console.error(`Payment demo seed failed (${error.code ?? error.message}).`);
  process.exitCode = 1;
} finally {
  await db?.destroy();
}
