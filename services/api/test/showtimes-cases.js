import assert from 'node:assert/strict';

const id = (number) => `a29687c6-ee5c-4b46-869b-${String(number).padStart(12, '0')}`;
const movieId = id(1);
const comingSoonId = id(2);
const endedId = id(3);
const startedOnlyId = id(4);
const cinemaId = id(11);
const secondCinemaId = id(12);
const unpricedCinemaId = id(13);
const roomId = id(21);
const secondRoomId = id(22);
const inactiveRoomId = id(23);
const unpricedRoomId = id(24);
const emptyRoomId = id(25);
const tieRoomId = id(26);
const minute = 60_000;

async function seedShowtimes(db) {
  // The enclosing suite creates its own schema. Replace the demo schedule with fixed local times.
  await db('showtimes').del();
  await db('movies').insert([
    [movieId, 'now_showing'], [comingSoonId, 'coming_soon'], [endedId, 'ended'],
    [startedOnlyId, 'now_showing'],
  ].map(([id, status]) => ({
    id, title: `Showtime test ${status}`, slug: `showtime-test-${id}`, synopsis: '',
    duration_minutes: 90, age_rating: 'P', poster_url: 'https://example.com/poster.png',
    release_date: '2026-12-01', status,
  })));
  await db('cinemas').insert([cinemaId, secondCinemaId, unpricedCinemaId].map((id) => ({
    id, name: `Cinema ${id}`, city: 'Hà Nội', address: '1 Test Street',
  })));
  await db('rooms').insert([
    { id: roomId, cinema_id: cinemaId, name: 'Screen A', supported_formats: ['2D', '3D'] },
    { id: secondRoomId, cinema_id: secondCinemaId, name: 'Screen B', supported_formats: ['IMAX'] },
    { id: inactiveRoomId, cinema_id: cinemaId, name: 'Closed', supported_formats: ['2D'], is_active: false },
    { id: unpricedRoomId, cinema_id: unpricedCinemaId, name: 'Unpriced', supported_formats: ['2D'] },
    { id: emptyRoomId, cinema_id: cinemaId, name: 'Empty', supported_formats: ['2D'] },
    { id: tieRoomId, cinema_id: cinemaId, name: 'Screen C', supported_formats: ['2D'] },
  ]);
  await db('seats').insert([
    { room_id: roomId, row_label: 'A', seat_number: 1, seat_type: 'standard' },
    { room_id: roomId, row_label: 'A', seat_number: 2, seat_type: 'vip' },
    { room_id: roomId, row_label: 'A', seat_number: 3, seat_type: 'couple', pair_id: id(31), is_active: false },
    { room_id: secondRoomId, row_label: 'A', seat_number: 1, seat_type: 'standard' },
    { room_id: inactiveRoomId, row_label: 'A', seat_number: 1, seat_type: 'standard' },
    { room_id: unpricedRoomId, row_label: 'A', seat_number: 1, seat_type: 'standard' },
    { room_id: tieRoomId, row_label: 'A', seat_number: 1, seat_type: 'standard' },
  ]);
  await db('pricing_rules').insert([
    [cinemaId, '2D', 'standard', 90_000, true],
    [cinemaId, '2D', 'vip', 85_000, true],
    [cinemaId, '2D', 'standard', 1, false],
    [cinemaId, '2D', 'couple', 2, true],
    [cinemaId, '3D', 'standard', 110_000, true],
    [secondCinemaId, 'IMAX', 'standard', 0, true],
    [secondCinemaId, '2D', 'standard', 120_000, true],
    [unpricedCinemaId, '2D', 'standard', 1, false],
  ].map(([cinema_id, format, seat_type, price, is_active]) => ({
    cinema_id, format, seat_type, price, is_active, name: `${format} ${seat_type}`,
  })));

  // Keep the relative dates far from the sales cutoff while exercising real UTC offsets.
  const { rows: [{ date }] } = await db.raw(`
    select to_char((now() at time zone 'Asia/Ho_Chi_Minh')::date + 30, 'YYYY-MM-DD') as date
  `);
  const midnight = Date.parse(`${date}T00:00:00+07:00`);
  const showtime = (number, offset, overrides) => ({
    id: id(number), movie_id: movieId, room_id: roomId, format: '2D', status: 'on_sale',
    starts_at: new Date(midnight + offset), ends_at: new Date(midnight + offset + 90 * minute),
    ...overrides,
  });
  const previous = showtime(101, -1, { ends_at: new Date(midnight) });
  const first = showtime(102, 0);
  const tiedLow = showtime(103, 600 * minute, { ends_at: new Date(midnight + 631 * minute - 1) });
  const tiedHigh = showtime(104, 600 * minute, { movie_id: comingSoonId, room_id: tieRoomId });
  const upperMinute = showtime(105, 631 * minute - 1, { ends_at: new Date(midnight + 631 * minute) });
  const afterUpper = showtime(106, 631 * minute, { format: '3D' });
  const last = showtime(107, 1440 * minute - 1);
  const next = showtime(108, 1440 * minute, { movie_id: comingSoonId, room_id: secondRoomId, format: 'IMAX' });
  const eligible = [previous, first, tiedLow, tiedHigh, upperMinute, afterUpper, last, next];

  const excluded = [
    ...['draft', 'started', 'completed', 'cancelled'].map((status, index) => showtime(201 + index, 0, {
      status,
      ...(status === 'started' ? { room_id: secondRoomId } : {}),
      ...(status === 'completed' ? { room_id: unpricedRoomId } : {}),
    })),
    showtime(205, 0, { starts_at: db.raw("now() - interval '1 minute'"), ends_at: db.raw("now() + interval '1 hour'") }),
    showtime(206, 300 * minute, { movie_id: endedId }),
    showtime(207, 0, { room_id: inactiveRoomId }),
    showtime(208, 300 * minute, { room_id: secondRoomId }),
    showtime(209, 300 * minute, { room_id: unpricedRoomId }),
    showtime(210, 0, { room_id: emptyRoomId }),
    showtime(211, 0, {
      movie_id: startedOnlyId,
      room_id: secondRoomId,
      format: 'IMAX',
      starts_at: db.raw("now() - interval '1 minute'"),
      ends_at: db.raw("now() + interval '1 hour'"),
    }),
  ];
  // Insert the tied rows in reverse ID order to exercise the tie-breaker.
  await db('showtimes').insert([...eligible.toReversed(), ...excluded]);

  return { date, eligible, excluded };
}

export async function checkShowtimes(t, db, get, assertApiError) {
  const { date, eligible, excluded } = await seedShowtimes(db);
  const [previous, first, tiedLow, tiedHigh, upperMinute, afterUpper, last, next] = eligible;
  const nextDate = new Date(Date.parse(date) + 1440 * minute).toISOString().slice(0, 10);

  async function list(options = {}) {
    const response = await get(`/showtimes?${new URLSearchParams(options)}`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^application\/json\b/);
    return response.json();
  }

  async function assertList(options, expected, total = expected.length) {
    const { data, pagination } = await list(options);
    assert.deepEqual(data.map((row) => row.id), expected.map((row) => row.id));
    assert.deepEqual(pagination, { page: options.page ?? 1, pageSize: options.pageSize ?? 20, total });
  }

  async function listMovies(options = {}) {
    const response = await get(`/showtimes/movies?${new URLSearchParams(options)}`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^application\/json\b/);
    return (await response.json()).data;
  }

  await t.test('returns the exact ShowtimeList DTO and UTC timestamps without filters', async () => {
    const prices = { '2D': 85_000, '3D': 110_000, IMAX: 0 };
    assert.deepEqual(await list(), {
      data: eligible.map((row) => ({
        id: row.id, movieId: row.movie_id,
        cinemaId: row === next ? secondCinemaId : cinemaId,
        roomId: row.room_id,
        roomName: row === next ? 'Screen B' : row === tiedHigh ? 'Screen C' : 'Screen A',
        startsAt: row.starts_at.toISOString(), endsAt: row.ends_at.toISOString(),
        format: row.format, status: 'on_sale', fromPrice: row === tiedHigh ? 90_000 : prices[row.format],
      })),
      pagination: { page: 1, pageSize: 20, total: eligible.length },
    });
  });

  await t.test('filters by movie, cinema through its room, and format independently', async () => {
    await assertList({ movieId: comingSoonId.toUpperCase() }, [tiedHigh, next]);
    await assertList({ cinemaId: secondCinemaId }, [next]);
    await assertList({ movieId, cinemaId: secondCinemaId }, []);
    await assertList({ format: '3D' }, [afterUpper]);
  });

  await t.test('lists only movies with eligible showtimes under the active filters', async () => {
    assert.deepEqual(await listMovies(), [
      { id: comingSoonId, title: `Showtime test coming_soon`, status: 'coming_soon' },
      { id: movieId, title: `Showtime test now_showing`, status: 'now_showing' },
    ]);
    assert.deepEqual(await listMovies({ date }), [
      { id: comingSoonId, title: `Showtime test coming_soon`, status: 'coming_soon' },
      { id: movieId, title: `Showtime test now_showing`, status: 'now_showing' },
    ]);
    assert.deepEqual(await listMovies({ cinemaId: secondCinemaId }), [
      { id: comingSoonId, title: `Showtime test coming_soon`, status: 'coming_soon' },
    ]);
    assert.deepEqual(await listMovies({ date, cinemaId: secondCinemaId }), []);
    assert.deepEqual(await listMovies({ date: nextDate }), [
      { id: comingSoonId, title: `Showtime test coming_soon`, status: 'coming_soon' },
    ]);
    assert.deepEqual(await listMovies({ date, format: '3D' }), [
      { id: movieId, title: `Showtime test now_showing`, status: 'now_showing' },
    ]);
    assert.deepEqual(await listMovies({ date, timeFrom: '10:00', timeTo: '10:30' }), [
      { id: comingSoonId, title: `Showtime test coming_soon`, status: 'coming_soon' },
      { id: movieId, title: `Showtime test now_showing`, status: 'now_showing' },
    ]);
    assert.deepEqual(await listMovies({ date: '2028-02-29' }), []);
    assert.ok(
      !(await listMovies()).some((movie) => movie.id === startedOnlyId),
      'a movie whose only showtime has already started must not be listed',
    );
    assert.deepEqual(await listMovies({ cinemaId: unpricedCinemaId }), []);
  });

  await t.test('validates showtime movie filters with field-specific errors', async () => {
    for (const [query, field] of [
      ['cinemaId=invalid', 'cinemaId'],
      ['date=2026-02-29', 'date'],
      ['format=4D', 'format'],
      ['timeFrom=9%3A00', 'timeFrom'],
      ['timeFrom=23%3A00&timeTo=01%3A00', 'timeTo'],
      [`cinemaId=${cinemaId}&cinemaId=${cinemaId}`, 'cinemaId'],
    ]) {
      const error = await assertApiError(await get(`/showtimes/movies?${query}`), 400, 'BAD_REQUEST');
      assert.deepEqual(error.details.map((detail) => detail.field), [field]);
    }
  });

  await t.test('filters the half-open Vietnam day at midnight and includes the last minute', async () => {
    await assertList({ date }, [first, tiedLow, tiedHigh, upperMinute, afterUpper, last]);
    await assertList({ date: nextDate }, [next]);
    await assertList({ date, timeFrom: '23:59', timeTo: '23:59' }, [last]);
    await assertList({ date, timeTo: '00:00' }, [first]);
    await assertList({ date, timeFrom: '23:59' }, [last]);
  });

  await t.test('filters local time over every day when date is omitted', async () => {
    await assertList({ timeFrom: '23:59' }, [previous, last]);
    await assertList({ timeTo: '00:00' }, [first, next]);
    await assertList({ timeFrom: '10:00', timeTo: '10:30' }, [tiedLow, tiedHigh, upperMinute]);
    await assertList({ timeFrom: '00:00', timeTo: '23:59' }, eligible);
  });

  await t.test('combines all filters with a stable sort and filtered totals across pages', async () => {
    const options = { movieId, cinemaId, date, format: '2D', timeFrom: '10:00', timeTo: '10:30', pageSize: 1 };
    await assertList(options, [tiedLow], 2);
    await assertList({ ...options, page: 2 }, [upperMinute], 2);
    await assertList({ ...options, page: 3 }, [], 2);
    await assertList({ page: 3, pageSize: 1 }, [tiedLow], eligible.length);
    await assertList({ page: 4, pageSize: 1 }, [tiedHigh], eligible.length);
    await assertList({ page: Number.MAX_SAFE_INTEGER, pageSize: 100 }, [], eligible.length);
  });

  await t.test('returns an empty list for a valid unmatched filter and accepts a leap day', async () => {
    await assertList({ date: '2028-02-29', movieId: id(999) }, []);
  });

  await t.test('excludes showtimes outside the sales rules from the rows and total', async () => {
    const result = await list({ pageSize: 100 });
    const ids = result.data.map((row) => row.id);
    for (const row of excluded) assert.ok(!ids.includes(row.id), row.id);
    assert.equal(result.pagination.total, eligible.length);
    await assertList({ movieId: endedId }, []);
    await assertList({ cinemaId: unpricedCinemaId }, []);
  });

  await t.test('rejects invalid query values with field-specific JSON errors', async () => {
    for (const [field, values] of Object.entries({
      movieId: ['', 'incorrect', cinemaId.replaceAll('-', '')],
      cinemaId: ['incorrect'],
      date: ['2026-2-03', '2026-02-29', '2026-04-31', '2026-00-01', '0000-01-01', '2026-12-15T00:00:00Z'],
      format: ['imax', '4D'],
      timeFrom: ['9:00', '00:60', '09:00:00'],
      timeTo: ['24:00', '10:30\n'],
      page: ['0', '-1', '1.5', '1e3', '9007199254740992'],
      pageSize: ['0', '101', '1.5'],
    })) {
      for (const value of values) {
        const query = new URLSearchParams({ [field]: value });
        const error = await assertApiError(await get(`/showtimes?${query}`), 400, 'BAD_REQUEST');
        assert.deepEqual(error.details.map((detail) => detail.field), [field]);
      }
    }
    for (const [query, field] of [
      ['timeFrom=23:00&timeTo=01:00', 'timeTo'],
      [`date=${date}&timeFrom=13:00&timeTo=12:59`, 'timeTo'],
      ['page=1&page=2', 'page'],
      [`movieId=${movieId}&movieId=${movieId}`, 'movieId'],
    ]) {
      const error = await assertApiError(await get(`/showtimes?${query}`), 400, 'BAD_REQUEST');
      assert.deepEqual(error.details.map((detail) => detail.field), [field]);
    }
  });

  await t.test('limits the default page to 20 results and returns the remainder', async () => {
    const additional = Array.from({ length: 13 }, (_, index) => {
      const offset = (index + 1) * 91 * minute;
      return {
        ...next,
        id: id(301 + index),
        starts_at: new Date(next.starts_at.getTime() + offset),
        ends_at: new Date(next.ends_at.getTime() + offset),
      };
    });
    await db('showtimes').insert(additional);
    const all = [...eligible, ...additional];
    await assertList({}, all.slice(0, 20), all.length);
    await assertList({ page: 2 }, all.slice(20), all.length);
  });
}
