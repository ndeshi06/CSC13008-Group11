import { loadApiEnv } from '../src/config.js';
import { createDatabase } from '../src/db.js';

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
    await db.seed.run();
    console.log('Demo catalog seeded.');
  },
};

const action = process.argv[2];
let db;
try {
  if (!Object.hasOwn(actions, action)) throw new Error('Choose check, migrate, rollback or seed.');
  loadApiEnv();
  db = createDatabase();
  await actions[action](db);
} catch (error) {
  const detail = db ? (error.code ?? error.name) : error.message;
  console.error(`Database command failed (${detail}).`);
  process.exitCode = 1;
} finally {
  await db?.destroy();
}
