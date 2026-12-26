import { BookingError } from './booking-error.js';

function sellableShowtime(db, showtimeId) {
  return db('showtimes as st')
    .join('rooms as r', 'r.id', 'st.room_id')
    .join('cinemas as c', 'c.id', 'r.cinema_id')
    .join('movies as m', 'm.id', 'st.movie_id')
    .where({ 'st.id': showtimeId, 'st.status': 'on_sale', 'r.is_active': true, 'c.is_active': true })
    .whereNot('m.status', 'ended')
    .whereRaw('st.format = any(r.supported_formats)');
}

export async function getSeatMapTime(db, showtimeId) {
  const showtime = await sellableShowtime(db, showtimeId)
    .where('st.starts_at', '>', db.raw('statement_timestamp()'))
    .first('r.cinema_id', db.raw('statement_timestamp() as at'));
  if (!showtime) throw new BookingError('NOT_FOUND', 'Showtime not found.');
  return { at: showtime.at, cinemaId: showtime.cinema_id };
}

// Movie, cinema, room and time that customers need to recognise a screening.
// Uses the same shape as the showtime returned by GET /me/bookings.
export async function readShowtimeSummary(db, showtimeId) {
  const row = await db('showtimes as st')
    .join('movies as m', 'm.id', 'st.movie_id')
    .join('rooms as r', 'r.id', 'st.room_id')
    .join('cinemas as c', 'c.id', 'r.cinema_id')
    .where({ 'st.id': showtimeId })
    .first(
      'st.id', 'st.starts_at', 'st.ends_at', 'st.format',
      'm.id as movie_id', 'm.title as movie_title', 'm.poster_url', 'm.age_rating',
      'c.id as cinema_id', 'c.name as cinema_name', 'c.city',
      'r.id as room_id', 'r.name as room_name',
    );
  if (!row) return null;
  return {
    id: row.id,
    movieId: row.movie_id,
    movieTitle: row.movie_title,
    posterUrl: row.poster_url ?? null,
    ageRating: row.age_rating ?? null,
    cinemaId: row.cinema_id,
    cinemaName: row.cinema_name,
    city: row.city,
    roomId: row.room_id,
    roomName: row.room_name,
    startsAt: row.starts_at.toISOString(),
    endsAt: row.ends_at.toISOString(),
    format: row.format,
  };
}

export async function lockInventory(trx, showtimeId) {
  const showtime = await sellableShowtime(trx, showtimeId)
    .forShare()
    .first('st.room_id', 'st.starts_at');
  if (!showtime) throw new BookingError('NOT_FOUND', 'Showtime not found.');

  // Use the same order for first-time inserts and locks. Lock the entire screening:
  // adjacent selections affect gap validation and an expired hold may span several rows.
  await trx.raw(`
    insert into showtime_seats (showtime_id, seat_id, room_id)
    select ?, s.id, s.room_id from seats s
    where s.room_id = ? and not exists (
      select 1 from showtime_seats i where i.showtime_id = ? and i.seat_id = s.id
    )
    order by s.id on conflict (showtime_id, seat_id) do nothing
  `, [showtimeId, showtime.room_id, showtimeId]);
  await trx('showtime_seats').where({ showtime_id: showtimeId })
    .orderBy('seat_id').forUpdate().select('seat_id');

  // now() would use the transaction start, before any wait for another hold.
  const { rows: [{ at }] } = await trx.raw("select clock_timestamp() as at");
  if (showtime.starts_at <= at) throw new BookingError('NOT_FOUND', 'Showtime has started.');
  return at;
}

export async function releaseExpired(trx, showtimeId, at) {
  const expired = await trx('bookings')
    .where({ showtime_id: showtimeId })
    .whereIn('status', ['held', 'pending_payment'])
    .where('expires_at', '<=', at)
    .update({ status: 'expired' }, ['id']);
  if (expired.length) {
    await trx('showtime_seats').where({ showtime_id: showtimeId })
      .whereIn('booking_id', expired.map(({ id }) => id))
      .update({ booking_id: null });
  }
}

// A read must work before the first hold and project expiration without writing.
export async function getSeatInventory(db, showtimeId, at = db.raw('statement_timestamp()')) {
  const { rows } = await db.raw(`
    select s.id, s.row_label as row, s.seat_number as number, s.seat_type as type,
           s.pair_id as "pairId", p.price,
           case
             when b.status = 'confirmed' then 'booked'
             when b.status in ('held', 'pending_payment') and b.expires_at > ? then 'held'
             when not s.is_active or p.price is null then 'unavailable'
             else 'available'
           end as status
    from showtimes st
    join rooms r on r.id = st.room_id
    join seats s on s.room_id = r.id
    left join pricing_rules p on p.cinema_id = r.cinema_id and p.format = st.format
      and p.seat_type = s.seat_type and p.is_active
    left join showtime_seats i on i.showtime_id = st.id and i.seat_id = s.id
    left join bookings b on b.id = i.booking_id
    where st.id = ?
    order by s.row_label, s.seat_number
  `, [at, showtimeId]);
  return rows;
}

export async function saveHold(trx, booking, seats) {
  const { id, showtime_id } = booking;
  await trx('bookings').insert(booking);
  const count = await trx('showtime_seats').where({ showtime_id }).whereNull('booking_id')
    .whereIn('seat_id', seats.map((seat) => seat.id)).update({ booking_id: id });
  if (count !== seats.length) throw new BookingError('SEAT_UNAVAILABLE', 'Seat no longer available.');
  await trx('booking_seats').insert(seats.map((seat) => ({
    booking_id: id, showtime_id, seat_id: seat.id, unit_price: seat.price,
  })));
}

export async function readHold(trx, bookingId, guestTokenHash = null) {
  const booking = await trx('bookings').where({ id: bookingId })
    .first('*', trx.raw('expires_at <= clock_timestamp() as expired'));
  if (booking.expired || booking.status === 'expired') {
    throw new BookingError('HOLD_EXPIRED', 'Hold has expired.');
  }
  if (!booking.user_id && (!guestTokenHash || !booking.guest_token_hash?.equals(guestTokenHash))) {
    throw new BookingError('SERVICE_UNAVAILABLE', 'Guest token cannot be recovered.');
  }
  const seatIds = await trx('booking_seats').where({ booking_id: bookingId })
    .orderBy('seat_id').pluck('seat_id');
  return {
    id: booking.id,
    bookingCode: booking.booking_code,
    showtimeId: booking.showtime_id,
    status: booking.status,
    seatIds,
    combos: [],
    total: Number(booking.total_amount),
    currency: booking.currency,
    expiresAt: booking.expires_at.toISOString(),
    canCancel: true,
    createdAt: booking.created_at.toISOString(),
  };
}
