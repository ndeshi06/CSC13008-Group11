import { loadApiEnv } from '../src/config.js';
import { createDatabase } from '../src/db.js';
import { assertDemoSeedAllowed, paymentManifestPath } from '../../../packages/shared/demo/config.js';
import { writeDemoPaymentManifest } from './demo/index.js';

const actions = {
  async check(db) {
    await db.raw('select 1');
    const { rows: [settings] } = await db.raw('show statement_timeout');
    console.log(`PostgreSQL connection OK (statement_timeout=${settings.statement_timeout}).`);
  },
  async migrate(db) {
    const [batch, files] = await db.migrate.latest();
    console.log(files.length ? `Applied migration batch ${batch}: ${files.join(', ')}` : 'Schema is up to date.');
  },
  async rollback(db) {
    const [batch, files] = await db.migrate.rollback();
    console.log(files.length ? `Rolled back migration batch ${batch}: ${files.join(', ')}` : 'No migrations to roll back.');
  },
  async seed(db) {
    if (process.env.NODE_ENV === 'production') throw new Error('Catalog seed is disabled in production.');
    await db.seed.run();
    console.log('Demo catalog seeded.');
  },
  async 'seed:demo'(db) {
    await writeDemoPaymentManifest(db);
    console.log('Core demo dataset seeded. Run the Payment demo seed with the same manifest.');
  },
  async init(db) {
    const profile = process.env.SEED_PROFILE ?? 'minimal';
    if (!['none', 'minimal', 'demo'].includes(profile)) {
      throw new Error('SEED_PROFILE must be none, minimal or demo.');
    }
    if (profile !== 'none' && process.env.NODE_ENV === 'production') {
      throw new Error('Set SEED_PROFILE=none in production.');
    }
    if (profile === 'demo') {
      assertDemoSeedAllowed(process.env);
      paymentManifestPath(process.env);
    }
    await actions.migrate(db);
    if (profile === 'minimal') await actions.seed(db);
    if (profile === 'demo') await actions['seed:demo'](db);
  },
};

const action = process.argv[2];
let db;
try {
  if (!Object.hasOwn(actions, action)) throw new Error('Choose check, migrate, rollback, seed, seed:demo or init.');
  loadApiEnv();
  db = createDatabase();
  await actions[action](db);
} catch (error) {
  const detail = error.code === '23P01' && ['init', 'seed:demo'].includes(action)
    ? '23P01: a demo showtime overlaps an existing schedule' : error.code ?? error.message;
  console.error(`Database command failed (${detail}).`);
  process.exitCode = 1;
} finally {
  await db?.destroy();
}
