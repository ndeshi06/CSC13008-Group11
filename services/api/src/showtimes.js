import { isUuid, parsePagination } from './query-validation.js';

const timeZone = 'Asia/Ho_Chi_Minh';
const formats = new Set(['2D', '3D', 'IMAX']);
const clockPattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

function isLocalDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) {
    return false;
  }
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function isLocalTime(value) {
  return typeof value === 'string' && clockPattern.test(value);
}

export function parseShowtimeQuery({ page, pageSize, movieId, cinemaId, date, format, timeFrom, timeTo }) {
  const { pagination, details } = parsePagination({ page, pageSize });
  const options = { ...pagination, movieId, cinemaId, date, format, timeFrom, timeTo };

  for (const field of ['movieId', 'cinemaId']) {
    if (options[field] !== undefined && !isUuid(options[field])) {
      details.push({ field, message: 'Must be a UUID.' });
    }
  }
  if (date !== undefined && !isLocalDate(date)) {
    details.push({ field: 'date', message: 'Must be a valid date in YYYY-MM-DD format.' });
  }
  if (format !== undefined && !formats.has(format)) {
    details.push({ field: 'format', message: 'Must be 2D, 3D, or IMAX.' });
  }
  for (const field of ['timeFrom', 'timeTo']) {
    const time = options[field];
    if (time !== undefined && !isLocalTime(time)) {
      details.push({ field, message: 'Must be a time in HH:mm format.' });
    }
  }
  if (isLocalTime(timeFrom) && isLocalTime(timeTo) && timeFrom > timeTo) {
    details.push({ field: 'timeTo', message: 'Must be at or after timeFrom.' });
  }
  return { options, details };
}

function filterStartTime(showtimes, date, timeFrom, timeTo) {
  if (date !== undefined) {
    // Convert the bounds to timestamptz so the starts_at indexes can be used.
    showtimes
      .whereRaw('showtimes.starts_at >= ((?::date + ?::time) at time zone ?)',
        [date, timeFrom ?? '00:00', timeZone])
      .whereRaw("showtimes.starts_at < ((?::date + ?::time + interval '1 minute') at time zone ?)",
        [date, timeTo ?? '23:59', timeZone]);
    return;
  }

  const localMinute = "date_trunc('minute', showtimes.starts_at at time zone ?)::time";
  if (timeFrom !== undefined) showtimes.whereRaw(`${localMinute} >= ?::time`, [timeZone, timeFrom]);
  if (timeTo !== undefined) showtimes.whereRaw(`${localMinute} <= ?::time`, [timeZone, timeTo]);
}

function toShowtime(row) {
  return {
    id: row.id,
    movieId: row.movie_id,
    cinemaId: row.cinema_id,
    roomId: row.room_id,
    roomName: row.room_name,
    startsAt: row.starts_at.toISOString(),
    endsAt: row.ends_at.toISOString(),
    format: row.format,
    status: row.status,
    fromPrice: row.from_price,
  };
}

function buildEligibleShowtimesQuery(trx, { movieId, cinemaId, date, format, timeFrom, timeTo }) {
  const showtimes = trx('showtimes')
    .join('movies', 'movies.id', 'showtimes.movie_id')
    .join('rooms', 'rooms.id', 'showtimes.room_id')
    .join('cinemas', 'cinemas.id', 'rooms.cinema_id')
    .joinRaw(`
      join lateral (
        select price as from_price from pricing_rules
        where cinema_id = rooms.cinema_id and format = showtimes.format and is_active = true
          and exists (
            select 1 from seats
            where seats.room_id = rooms.id and seats.seat_type = pricing_rules.seat_type
              and seats.is_active = true
          )
        order by price
        limit 1
      ) as pricing on true
    `)
    .where({ 'showtimes.status': 'on_sale', 'rooms.is_active': true, 'cinemas.is_active': true })
    .where('showtimes.starts_at', '>', trx.fn.now())
    .whereNot('movies.status', 'ended')
    .whereRaw('showtimes.format = any(rooms.supported_formats)');

  if (movieId !== undefined) showtimes.where('showtimes.movie_id', movieId);
  if (cinemaId !== undefined) showtimes.where('rooms.cinema_id', cinemaId);
  if (format !== undefined) showtimes.where('showtimes.format', format);
  filterStartTime(showtimes, date, timeFrom, timeTo);
  return showtimes;
}

export function parseShowtimeMovieQuery(query) {
  const { options, details } = parseShowtimeQuery({
    cinemaId: query.cinemaId,
    date: query.date,
    format: query.format,
    timeFrom: query.timeFrom,
    timeTo: query.timeTo,
  });
  return {
    options: {
      cinemaId: options.cinemaId,
      date: options.date,
      format: options.format,
      timeFrom: options.timeFrom,
      timeTo: options.timeTo,
    },
    details,
  };
}

export function listShowtimeMovies(db, filters) {
  return db.transaction(async (trx) => {
    const rows = await buildEligibleShowtimesQuery(trx, filters)
      .distinct('movies.id', 'movies.title', 'movies.status')
      .orderBy('movies.title', 'asc')
      .orderBy('movies.id', 'asc');
    return { data: rows.map((row) => ({ id: row.id, title: row.title, status: row.status })) };
  }, { isolationLevel: 'repeatable read', readOnly: true });
}

export function listShowtimes(db, { page, pageSize, ...filters }) {
  return db.transaction(async (trx) => {
    const showtimes = buildEligibleShowtimesQuery(trx, filters);
    const { total } = await showtimes.clone().count('* as total').first();
    const pagination = { page, pageSize, total: Number(total) };
    const offset = (page - 1) * pageSize;
    if (offset >= pagination.total) return { data: [], pagination };

    const rows = await showtimes.select(
      'showtimes.id', 'showtimes.movie_id', 'cinemas.id as cinema_id',
      'rooms.id as room_id', 'rooms.name as room_name', 'showtimes.starts_at',
      'showtimes.ends_at', 'showtimes.format', 'showtimes.status', 'pricing.from_price',
    ).orderBy('showtimes.starts_at').orderBy('showtimes.id').limit(pageSize).offset(offset);

    return { data: rows.map(toShowtime), pagination };
  }, { isolationLevel: 'repeatable read', readOnly: true });
}
