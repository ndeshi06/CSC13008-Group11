import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createDatabase } from '../src/db.js';
import { checkShowtimes } from './showtimes-cases.js';
import { checkBookings } from './booking-cases.js';

const catalogCounts = {
  cinemas: 2,
  rooms: 2,
  seats: 13,
  genres: 2,
  movies: 4,
  movie_genres: 3,
  showtimes: 4,
  pricing_rules: 10,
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

async function assertApiError(response, status, code) {
  assert.equal(response.status, status);
  assert.match(response.headers.get('content-type'), /^application\/json\b/);
  const { error, requestId } = await response.json();
  assert.equal(error.code, code);
  assert.ok(error.message);
  assert.ok(requestId);
  assert.equal(requestId, response.headers.get('x-request-id'));
  return error;
}

async function startApi(t, databaseUrl, timezone, guestTokenSecret = '') {
  const port = await availablePort();
  const child = spawn(process.execPath, [fileURLToPath(new URL('../src/server.js', import.meta.url))], {
    env: {
      ...process.env, DATABASE_URL: databaseUrl, HOST: '127.0.0.1', PORT: String(port),
      TZ: timezone, GUEST_TOKEN_SECRET: guestTokenSecret,
    },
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
  return (path, options) => fetch(`http://127.0.0.1:${port}/api/v1${path}`, {
    ...options,
    signal: AbortSignal.timeout(5_000),
  });
}

async function checkBookingApi(t, db, databaseUrl) {
  const api = await startApi(t, databaseUrl, 'Asia/Ho_Chi_Minh', randomBytes(32).toString('hex'));
  t.after(() => db.raw('truncate table bookings, showtime_seats, booking_seats, hold_idempotency_keys'));
  const showtimeId = '5db5b71b-e7bd-4708-a970-000000000020';
  const seatA1 = '5db5b71b-e7bd-4708-a970-000000000010';
  const seatA2 = '5db5b71b-e7bd-4708-a970-000000000011';
  const missingId = '00000000-0000-4000-8000-000000000001';
  const path = `/showtimes/${showtimeId}/seats`;
  const hold = (seatIds, key = randomUUID(), screening = showtimeId) => api('/bookings/holds', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
    body: JSON.stringify({ showtimeId: screening, seatIds }),
  });

  async function readMap() {
    const response = await api(path);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const map = await response.json();
    assert.equal(map.showtimeId, showtimeId);
    assert.ok(Number.isSafeInteger(map.version) && map.version > 0);
    assert.equal(map.version, Date.parse(map.updatedAt));
    return map.seats;
  }

  const seats = await readMap();
  assert.equal(seats.length, 12);
  assert.deepEqual(seats[0], {
    id: seatA1, row: 'A', number: 1, type: 'standard', pairId: null, price: 80_000, status: 'available',
  });
  assert.equal((await db('showtime_seats').first('seat_id')), undefined);
  await assertApiError(await api(`/showtimes/${missingId}/seats`), 404, 'NOT_FOUND');
  await assertApiError(await hold([seatA1], randomUUID(), missingId), 404, 'NOT_FOUND');
  await assertApiError(await hold([missingId]), 422, 'INVALID_SEAT_SELECTION');

  const keys = [randomUUID(), randomUUID()];
  const responses = await Promise.all(keys.map((key) => hold([seatA1], key)));
  assert.deepEqual(responses.map(({ status }) => status).toSorted(), [201, 409]);
  const winner = responses.findIndex(({ status }) => status === 201);
  const key = keys[winner];
  const created = responses[winner];
  await assertApiError(responses[1 - winner], 409, 'SEAT_UNAVAILABLE');
  assert.equal(created.headers.get('cache-control'), 'no-store');
  const result = await created.json();
  assert.deepEqual(result.booking.seatIds, [seatA1]);
  assert.equal(result.booking.total, 80_000);
  assert.equal(Date.parse(result.booking.expiresAt) - Date.parse(result.booking.createdAt), 300_000);
  assert.match(result.guestToken, /^[A-Za-z0-9_-]{43}$/);

  const replay = await hold([seatA1], key);
  assert.equal(replay.status, 201);
  assert.deepEqual(await replay.json(), result);
  await assertApiError(await hold([seatA2], key), 409, 'IDEMPOTENCY_CONFLICT');
  await assertApiError(await hold([seatA1, seatA2]), 409, 'SEAT_UNAVAILABLE');
  assert.equal((await db('bookings').count('* as count').first()).count, '1');
  assert.equal((await db('hold_idempotency_keys').count('* as count').first()).count, '1');
  assert.deepEqual((await readMap()).slice(0, 2).map(({ status }) => status), ['held', 'available']);

  await db('bookings').where({ id: result.booking.id }).update({
    created_at: db.raw("clock_timestamp() - interval '6 minutes'"),
    expires_at: db.raw("clock_timestamp() - interval '1 minute'"),
  });
  assert.equal((await readMap())[0].status, 'available');
  assert.equal((await db('bookings').where({ id: result.booking.id }).first('status')).status, 'held');
  await assertApiError(await hold([seatA1], key), 409, 'HOLD_EXPIRED');
  const reclaimed = await hold([seatA1]);
  assert.equal(reclaimed.status, 201);
  const { booking } = await reclaimed.json();
  assert.notEqual(booking.id, result.booking.id);
  assert.equal((await db('bookings').where({ id: result.booking.id }).first('status')).status, 'expired');

  const vipPrice = db('pricing_rules').where({ format: '2D', seat_type: 'vip', is_active: true });
  const { id: priceId } = await vipPrice.first('id');
  t.after(() => db('pricing_rules').where({ id: priceId }).update({ is_active: true }));
  await db('pricing_rules').where({ id: priceId }).update({ is_active: false });
  await db('bookings').where({ id: booking.id }).update({ status: 'confirmed' });
  const [booked, unpriced] = await readMap();
  assert.equal(booked.status, 'booked');
  assert.equal(unpriced.status, 'unavailable');
  assert.equal(unpriced.price, 0);
}

async function checkApi(t, databaseUrl) {
  const get = await startApi(t, databaseUrl, 'Asia/Ho_Chi_Minh');
  const response = await get('/health');
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, 'ok');

  const demoMovie = {
    id: '5db5b71b-e7bd-4708-a970-000000000004',
    title: 'Chuyến tàu đêm',
    slug: 'chuyen-tau-dem',
    synopsis: 'Một chuyến đi bất ngờ qua những ga tàu ven biển.',
    durationMinutes: 105,
    ageRating: 'P',
    genres: ['Phiêu lưu'],
    posterUrl: 'https://placehold.co/600x900/png?text=Chuyen+tau+dem',
    releaseDate: '2026-12-01',
    status: 'now_showing',
  };

  await t.test('lists the catalog using the default order and movie DTO', async () => {
    const response = await get('/movies');
    assert.equal(response.status, 200);
    const { data, pagination } = await response.json();
    assert.deepEqual(pagination, { page: 1, pageSize: 20, total: 4 });
    assert.deepEqual(data.map((movie) => movie.releaseDate), [
      '2026-12-20', '2026-12-01', '2026-12-01', '2026-11-15',
    ]);
    const tiedIds = data.slice(1, 3).map((movie) => movie.id);
    assert.deepEqual(tiedIds, tiedIds.toSorted());
    assert.deepEqual(data.find((movie) => movie.id === demoMovie.id), demoMovie);
    assert.deepEqual(data[0].genres, ['Phiêu lưu', 'Tâm lý']);
    assert.deepEqual(data.at(-1).genres, []);
  });

  await t.test('combines case-insensitive title search and status filtering', async () => {
    const params = new URLSearchParams({ q: 'TÀU ĐÊM', status: 'now_showing', pageSize: '1' });
    const response = await get(`/movies?${params}`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      data: [demoMovie],
      pagination: { page: 1, pageSize: 1, total: 1 },
    });

    params.set('status', 'ended');
    const unmatched = await get(`/movies?${params}`);
    assert.equal(unmatched.status, 200);
    assert.deepEqual(await unmatched.json(), {
      data: [], pagination: { page: 1, pageSize: 1, total: 0 },
    });
  });

  await t.test('sorts by title and paginates with the unpaged total', async () => {
    const titles = [];
    for (const page of [1, 2, 3]) {
      const response = await get(`/movies?sort=title&page=${page}&pageSize=2`);
      assert.equal(response.status, 200);
      const { data, pagination } = await response.json();
      assert.deepEqual(pagination, { page, pageSize: 2, total: 4 });
      assert.equal(data.length, page < 3 ? 2 : 0);
      titles.push(...data.map((movie) => movie.title));
    }
    assert.deepEqual(titles, [demoMovie.title, 'Ga cuối mùa đông', 'Legacy movie', 'Trạm ký ức']);
  });

  await t.test('returns an empty page when literal title search has no match', async () => {
    for (const q of ['%', '_', '\\', '\0', '🎬'.repeat(100)]) {
      const response = await get(`/movies?${new URLSearchParams({ q })}`);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), {
        data: [], pagination: { page: 1, pageSize: 20, total: 0 },
      });
    }
  });

  await t.test('rejects invalid list parameters with field details', async () => {
    const invalidQueries = [
      ['page=0', 'page'],
      ['page=1.5', 'page'],
      ['page=9007199254740992', 'page'],
      ['pageSize=101', 'pageSize'],
      ['status=draft', 'status'],
      ['sort=slug', 'sort'],
      ['q=one&q=two', 'q'],
      [`q=${'x'.repeat(101)}`, 'q'],
    ];
    for (const [query, field] of invalidQueries) {
      const error = await assertApiError(await get(`/movies?${query}`), 400, 'BAD_REQUEST');
      assert.deepEqual(error.details.map((detail) => detail.field), [field]);
    }
  });

  await t.test('gets the exact movie DTO by UUID', async () => {
    const response = await get(`/movies/${demoMovie.id.toUpperCase()}`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), demoMovie);
  });

  await t.test('returns JSON errors for an invalid or missing movie UUID', async () => {
    await assertApiError(await get('/movies/invalid-uuid'), 400, 'BAD_REQUEST');
    await assertApiError(await get('/movies/%ZZ'), 400, 'BAD_REQUEST');
    await assertApiError(
      await get('/movies/00000000-0000-4000-8000-000000000001'), 404, 'NOT_FOUND',
    );
  });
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

  await t.test('refreshes an expired demo showtime and keeps the future schedules', async () => {
    const before = await db('showtimes').orderBy('id');
    await db('showtimes').where('id', before[0].id).update({
      starts_at: db.raw("now() - interval '2 days'"),
      ends_at: db.raw("now() - interval '2 days' + interval '105 minutes'"),
    });
    await db.seed.run();
    const showtimes = await db('showtimes').orderBy('id');
    assert.equal(showtimes[0].id, before[0].id);
    assert.equal((await db('showtimes').where('starts_at', '>', db.fn.now()).count('* as count').first()).count, '4');
    assert.deepEqual(showtimes.slice(1), before.slice(1));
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

  await t.test('serves Core API requests using the configured database', (apiTest) => checkApi(apiTest, url.href));

  await t.test('guest seat holds', (bookingTest) => checkBookings(bookingTest, db));

  await t.test('rolls back and reapplies the booking migration without losing the catalog', async () => {
    await db.migrate.down({ name: '202612170001_create_booking_inventory.js' });
    for (const table of ['bookings', 'booking_seats', 'showtime_seats', 'hold_idempotency_keys']) {
      assert.equal(await db.schema.hasTable(table), false, table);
    }
    assert.equal((await db('showtimes')).length, catalogCounts.showtimes);
    await db.migrate.latest();
    assert.equal(await db.schema.hasTable('bookings'), true);
  });

  await t.test('serves seat maps, atomic holds and replays over HTTP', (apiTest) =>
    checkBookingApi(apiTest, db, url.href));

  await t.test('serves the public showtime list', async (apiTest) => {
    const showtimeUrl = new URL(url);
    showtimeUrl.searchParams.set('options', `${url.searchParams.get('options')} -c TimeZone=Pacific/Auckland`);
    const get = await startApi(apiTest, showtimeUrl.href, 'America/Los_Angeles');
    await checkShowtimes(apiTest, db, get, assertApiError);
  });

  await t.test('rolls the catalog back', async () => {
    await db.migrate.rollback(undefined, true);
    for (const table of Object.keys(catalogCounts)) {
      assert.equal(await db.schema.hasTable(table), false, table);
    }
  });
});
