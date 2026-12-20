import { demoId } from '../seeds/001_demo_catalog.js';
import { nowShowingIds } from './catalog.js';
import { roomIds } from './venues.js';

const dayMs = 86_400_000;
const utcOffset = 7 * 60 * 60_000;
const firstExtraId = demoId(600);

export const extraShowtimeIds = Array.from({ length: 44 }, (_, index) => demoId(600 + index));
const legacyIds = [20, 21, 22, 23].map(demoId);

export async function demoCalendar(trx, now) {
  // The first generated session is scheduled for yesterday at 10:00 in Vietnam.
  // Derive the original calendar from that date when filling a missing fixture.
  const firstShowtime = await trx('showtimes').where({ id: firstExtraId }).first('starts_at');
  const anchor = firstShowtime ? firstShowtime.starts_at.getTime() + dayMs : now.getTime();
  const localMidnight = Math.floor((anchor + utcOffset) / dayMs) * dayMs - utcOffset;
  return (day, hour, minute = 0) => new Date(localMidnight + day * dayMs + (hour * 60 + minute) * 60_000);
}

export async function seedShowtimes(trx, atLocalDay) {
  const rooms = await trx('rooms').whereIn('id', roomIds);
  const movies = await trx('movies').whereIn('id', [...nowShowingIds, demoId(6)]);
  const existing = new Set(await trx('showtimes').whereIn('id', [...legacyIds, ...extraShowtimeIds]).pluck('id'));
  const legacy = [
    [roomIds[0], demoId(4), '2D', atLocalDay(1, 19)],
    [roomIds[0], demoId(4), '3D', atLocalDay(2, 19)],
    [roomIds[0], demoId(4), 'IMAX', atLocalDay(3, 19)],
    [roomIds[1], demoId(6), '3D', atLocalDay(1, 15, 30)],
  ];
  const generated = extraShowtimeIds.map((_, index) => {
    const room = rooms.find(({ id }) => id === roomIds[index % roomIds.length]);
    const movieId = nowShowingIds[index % nowShowingIds.length];
    const format = room.supported_formats[Math.floor(index / roomIds.length) % room.supported_formats.length];
    const start = index < 6 ? atLocalDay(-1, 10) : atLocalDay(1 + (index - 6) % 5, index < 36 ? 10 : 12, index < 36 ? 0 : 30);
    return [room.id, movieId, format, start];
  });

  const showtimeIds = [...legacyIds, ...extraShowtimeIds];
  // Older Minimal volumes can have the same screening under a different ID.
  for (const [index, [roomId, movieId, format, startsAt]] of legacy.entries()) {
    if (existing.has(legacyIds[index])) continue;
    const previous = await trx('showtimes').where({
      room_id: roomId, movie_id: movieId, format, starts_at: startsAt, status: 'on_sale',
    }).first('id');
    if (!previous) continue;
    showtimeIds[index] = previous.id;
    existing.add(previous.id);
  }
  const rows = [...legacy, ...generated].flatMap(([roomId, movieId, format, startsAt], index) => {
    const id = showtimeIds[index];
    if (existing.has(id)) return [];
    const movie = movies.find(({ id: candidateId }) => candidateId === movieId);
    const room = rooms.find(({ id: candidateId }) => candidateId === roomId);
    if (!room.is_active || !room.supported_formats.includes(format) || movie.status === 'ended') {
      throw new Error('Demo showtime conflicts with an existing room or movie.');
    }
    return [{
      id, room_id: roomId, movie_id: movieId, starts_at: startsAt,
      ends_at: new Date(startsAt.getTime() + movie.duration_minutes * 60_000),
      format, status: index >= 4 && index < 10 ? 'completed' : 'on_sale',
    }];
  });

  if (rows.length) {
    // The PostgreSQL exclusion constraint also detects overlaps with edited and user-created schedules.
    await trx('showtimes').insert(rows);
  }
  await trx.raw(`
    insert into showtime_seats (showtime_id, seat_id, room_id)
    select st.id, s.id, s.room_id
    from showtimes st join seats s on s.room_id = st.room_id
    where st.id = any(?::uuid[])
    order by st.id, s.id
    on conflict (showtime_id, seat_id) do nothing
  `, [showtimeIds]);
}
