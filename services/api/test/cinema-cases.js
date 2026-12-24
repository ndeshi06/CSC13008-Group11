import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { issueAccessToken } from '../src/auth/security.js';
import { demoId } from '../db/seeds/001_demo_catalog.js';

export async function checkCinemas(t, db, api, secret, assertApiError) {
  const [admin] = await db('users').insert({
    full_name: 'Cinema Admin', email: 'cinema-admin@example.test', role: 'admin', email_verified_at: db.fn.now(),
  }).returning('*');
  const token = await issueAccessToken(admin, { secret });
  const send = (method, path, body) => api(path, {
    method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const read = async (path) => {
    const response = await send('GET', path);
    assert.equal(response.status, 200);
    return response.json();
  };
  const root = '/admin/cinemas';
  const input = { name: 'Test Cinema', city: 'Huế', address: '1 Test Street', phone: '+842341234567', email: 'test@cinema.example' };
  const created = await send('POST', root, { ...input, name: '  Test Cinema  ' });
  assert.equal(created.status, 201);
  const cinema = await created.json();
  const { id } = cinema;
  const path = `${root}/${id}`;
  assert.deepEqual(cinema, { ...input, id, isActive: true, roomCount: 0 });
  await assertApiError(await send('DELETE', `${root}/${randomUUID()}`), 404, 'NOT_FOUND');
  const edit = await send('PATCH', path, { name: 'Updated', phone: null });
  assert.equal(edit.status, 200);
  const edited = { ...cinema, name: 'Updated', phone: null };
  assert.deepEqual(await edit.json(), edited);
  assert.deepEqual(await read(path), edited);
  const publicList = () => read('/cinemas?city=Huế');
  assert.deepEqual((await publicList()).data, [{ id, name: 'Updated', address: input.address, city: input.city }]);

  for (let i = 0; i < 2; i++) assert.equal((await send('DELETE', path)).status, 204);
  assert.equal((await read(path)).isActive, false);
  assert.equal((await publicList()).pagination.total, 0);
  const activate = () => send('PATCH', path, { isActive: true });
  assert.deepEqual(await (await activate()).json(), edited);

  const [room] = await db('rooms').insert({ cinema_id: id, name: 'Screen A', supported_formats: ['2D'] }).returning('*');
  const [seat] = await db('seats').insert({ room_id: room.id, row_label: 'A', seat_number: 1, seat_type: 'standard' }).returning('*');
  await db('pricing_rules').insert({ cinema_id: id, name: 'Test', format: '2D', seat_type: 'standard', price: 80000 });
  await db('combos').insert({ cinema_id: id, name: 'Test', description: 'Popcorn', price: 10000 });
  const shows = '/management/showtimes';
  const schedule = {
    cinemaId: id, roomId: room.id, movieId: demoId(4), format: '2D',
    startsAt: new Date(Date.now() + 86_400_000).toISOString(),
  };
  const draft = await send('POST', shows, schedule);
  assert.equal(draft.status, 201);
  const { id: showtimeId } = await draft.json();
  const publish = () => send('PATCH', `${shows}/${showtimeId}/status`, { status: 'on_sale' });
  const deactivate = () => send('DELETE', path);
  const showtime = () => db('showtimes').where({ id: showtimeId });

  await t.test('hides inactive venues and rejects scheduling, sales and direct seat access', async () => {
    assert.equal((await read(`/combos?cinemaId=${id}`)).data.length, 1);
    assert.equal((await deactivate()).status, 204);
    const list = await read(root);
    assert.equal(list.pagination.total, list.data.length);
    assert.deepEqual(list.data.find((row) => row.id === id), { ...edited, roomCount: 1, isActive: false });
    assert.equal((await read(`/combos?cinemaId=${id}`)).pagination.total, 0);
    await assertApiError(await send('POST', shows, schedule), 409, 'CINEMA_INACTIVE');
    await assertApiError(await send('PATCH', `${shows}/${showtimeId}`, { format: '2D' }), 409, 'CINEMA_INACTIVE');
    await assertApiError(await publish(), 409, 'CINEMA_INACTIVE');

    // Simulate an inconsistent imported schedule to test each public guard independently.
    await showtime().update({ status: 'on_sale' });
    assert.equal((await read(`/showtimes?cinemaId=${id}`)).pagination.total, 0);
    assert.deepEqual((await read(`/showtimes/movies?cinemaId=${id}`)).data, []);
    await assertApiError(await api(`/showtimes/${showtimeId}/seats`), 404, 'NOT_FOUND');
    await assertApiError(await api('/bookings/holds', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() },
      body: JSON.stringify({ showtimeId, seatIds: [seat.id] }),
    }), 404, 'NOT_FOUND');
    await showtime().update({ status: 'draft' });
    assert.equal((await activate()).status, 200);
  });

  await t.test('opening sales and deactivating concurrently cannot both succeed', async () => {
    const [sale, removal] = await Promise.all([publish(), deactivate()]);
    if (sale.status === 200) {
      await assertApiError(removal, 409, 'RESOURCE_IN_USE');
    } else {
      await assertApiError(sale, 409, 'CINEMA_INACTIVE');
      assert.equal(removal.status, 204);
      assert.equal((await activate()).status, 200);
      assert.equal((await publish()).status, 200);
    }
    assert.equal((await read(`/showtimes?cinemaId=${id}`)).pagination.total, 1);
    await assertApiError(await deactivate(), 409, 'RESOURCE_IN_USE');
    await assertApiError(await send('PATCH', path, { name: 'Blocked', isActive: false }), 409, 'RESOURCE_IN_USE');
    assert.deepEqual(await read(path), { ...edited, roomCount: 1 });
    await showtime().update({ status: 'started' });
    await assertApiError(await deactivate(), 409, 'RESOURCE_IN_USE');
  });

  await t.test('protects active bookings while preserving completed tickets and rooms', async () => {
    // Isolate the booking check from the on_sale/started check.
    await showtime().update({ status: 'cancelled' });
    const bookingId = randomUUID();
    await db('bookings').insert({
      id: bookingId, showtime_id: showtimeId, booking_code: 'CNMTEST63', status: 'held',
      created_at: db.fn.now(), expires_at: db.raw("now() + interval '5 minutes'"), total_amount: 80000,
    });
    for (const status of ['held', 'pending_payment']) {
      await db('bookings').where({ id: bookingId }).update({ status });
      await assertApiError(await deactivate(), 409, 'RESOURCE_IN_USE');
    }
    await db('bookings').where({ id: bookingId }).update({
      created_at: db.raw("now() - interval '10 minutes'"), expires_at: db.raw("now() - interval '5 minutes'"),
    });
    const paused = await send('PATCH', path, { isActive: false });
    assert.equal(paused.status, 200);
    assert.equal((await paused.json()).isActive, false);
    assert.equal((await activate()).status, 200);
    await db('bookings').where({ id: bookingId }).update({ status: 'confirmed', expires_at: null });
    await assertApiError(await deactivate(), 409, 'RESOURCE_IN_USE');
    await showtime().update({
      status: 'completed', starts_at: db.raw("now() - interval '2 hours'"), ends_at: db.raw("now() - interval '15 minutes'"),
    });
    await db('showtime_seats').insert({ showtime_id: showtimeId, room_id: room.id, seat_id: seat.id, booking_id: bookingId });
    await db('booking_seats').insert({ showtime_id: showtimeId, seat_id: seat.id, booking_id: bookingId, unit_price: 80000 });
    const [ticket] = await db('tickets').insert({
      booking_id: bookingId, seat_id: seat.id, qr_payload_hash: randomBytes(32),
    }).returning('*');
    assert.equal((await deactivate()).status, 204);
    assert.deepEqual(await db('rooms').where({ id: room.id }).first(), room);
    assert.equal((await showtime().first()).status, 'completed');
    assert.equal((await db('bookings').where({ id: bookingId }).first()).status, 'confirmed');
    assert.deepEqual(await db('tickets').where({ id: ticket.id }).first(), ticket);
  });
}
