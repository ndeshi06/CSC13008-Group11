import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createDatabase } from '../src/db.js';

const catalogCounts = {
  cinemas: 1,
  rooms: 1,
  seats: 4,
  genres: 1,
  movies: 2,
  movie_genres: 1,
  showtimes: 3,
  pricing_rules: 9,
  combos: 1,
};

async function availablePort() {
  const socket = createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const { port } = socket.address();
  const closed = once(socket, 'close');
  socket.close();
  await closed;
  return port;
}

async function checkApi(t, databaseUrl) {
  const port = await availablePort();
  const child = spawn(process.execPath, [fileURLToPath(new URL('../src/server.js', import.meta.url))], {
    env: { ...process.env, DATABASE_URL: databaseUrl, HOST: '127.0.0.1', PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.on('error', (error) => { output += String(error); });
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8').on('data', (chunk) => { output += chunk; });
  }
  t.after(async () => {
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, 'exit');
      child.kill('SIGTERM');
      await stopped;
    }
  });

  const deadline = Date.now() + 30_000;
  while (!output.includes('"event":"api.listening"') && Date.now() < deadline &&
         child.pid && child.exitCode === null && child.signalCode === null) {
    await delay(100);
  }
  assert.match(output, /"event":"api.listening"/);
  const response = await fetch(`http://127.0.0.1:${port}/api/v1/health`, {
    signal: AbortSignal.timeout(5_000),
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, 'ok');
}

test('Core API PostgreSQL integration', { timeout: 90_000 }, async (t) => {
  assert.ok(process.env.TEST_DATABASE_URL, 'Set TEST_DATABASE_URL to a PostgreSQL test database.');
  const schema = `catalog_test_${randomUUID().replaceAll('-', '')}`;
  const admin = createDatabase({ DATABASE_URL: process.env.TEST_DATABASE_URL });
  const url = new URL(process.env.TEST_DATABASE_URL);
  url.searchParams.set('options', `-c search_path=${schema}`);
  const db = createDatabase({ DATABASE_URL: url.href });

  t.after(async () => {
    try {
      await db.destroy();
      await admin.raw('drop schema if exists ?? cascade', [schema]);
    } finally {
      await admin.destroy();
    }
  });
  await admin.raw('create schema ??', [schema]);
  const { rows: [connection] } = await db.raw('select 1 as ok, current_schema() as schema');
  assert.deepEqual(connection, { ok: 1, schema });

  await t.test('cancels a query that exceeds the configured statement timeout', async () => {
    const limited = createDatabase({ DATABASE_URL: url.href, DB_STATEMENT_TIMEOUT_MS: '250' });
    try {
      await limited.raw('select 1');
      await assert.rejects(async () => limited.raw('select pg_sleep(2)'), { code: '57014' });
    } finally {
      await limited.destroy();
    }
  });

  await t.test('creates the catalog and upgrades an existing movie without a poster', async () => {
    await db.migrate.up({ name: '202612060001_create_catalog.js' });
    for (const table of Object.keys(catalogCounts)) {
      assert.equal(await db.schema.hasTable(table), true, table);
    }
    await db('movies').insert({
      title: 'Legacy movie', slug: 'legacy-movie', synopsis: '',
      duration_minutes: 90, age_rating: 'P', release_date: '2026-12-01', status: 'now_showing',
    });
    await db.migrate.latest();
    const legacy = await db('movies').where({ slug: 'legacy-movie' }).first();
    assert.equal(new URL(legacy.poster_url).protocol, 'https:');
    await assert.rejects(async () => db('movies').where({ id: legacy.id }).update({ poster_url: null }), {
      code: '23502',
    });
  });

  await t.test('seeds twice without duplicating catalog rows', async () => {
    for (const attempt of [1, 2]) {
      await db.seed.run();
      for (const [table, expected] of Object.entries(catalogCounts)) {
        const { count } = await db(table).count('* as count').first();
        assert.equal(Number(count), expected, `${table}, seed run ${attempt}`);
      }
    }
    const demo = await db('movies').where({ slug: 'chuyen-tau-dem' }).first();
    assert.equal(new URL(demo.poster_url).protocol, 'https:');
  });

  await t.test('rejects duplicate seats, negative prices and duplicate active pricing', async () => {
    const seat = await db('seats').first('room_id', 'row_label', 'seat_number', 'seat_type', 'pair_id');
    await assert.rejects(async () => db('seats').insert(seat), { code: '23505' });
    const price = await db('pricing_rules').where({ is_active: true })
      .first('cinema_id', 'name', 'seat_type', 'format', 'price', 'is_active');
    await assert.rejects(async () => db('pricing_rules').insert({ ...price, price: -1, is_active: false }), {
      code: '23514',
    });
    await assert.rejects(async () => db('pricing_rules').insert(price), {
      code: '23505', constraint: 'uq_active_pricing_rule',
    });
    await db('pricing_rules').insert({ ...price, is_active: false });
  });

  await t.test('starts Core API with the configured database', (apiTest) => checkApi(apiTest, url.href));

  await t.test('rolls the catalog back', async () => {
    await db.migrate.rollback(undefined, true);
    for (const table of Object.keys(catalogCounts)) {
      assert.equal(await db.schema.hasTable(table), false, table);
    }
  });
});
