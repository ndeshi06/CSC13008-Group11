const statuses = new Set(['coming_soon', 'now_showing', 'ended']);
const sortOrders = new Map([
  ['releaseDate', ['movies.release_date', 'desc']],
  ['title', ['movies.title', 'asc']],
]);

function parsePositiveInteger(value, fallback, maximum = Number.MAX_SAFE_INTEGER) {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return undefined;
  const number = Number(value);
  if (number >= 1 && number <= maximum) return number;
}

export function parseMovieQuery({ page, pageSize, q = '', status, sort = 'releaseDate' }) {
  const options = {
    page: parsePositiveInteger(page, 1),
    pageSize: parsePositiveInteger(pageSize, 20, 100),
    q,
    status,
    sort,
  };
  const details = [];
  if (options.page === undefined) {
    details.push({ field: 'page', message: 'Must be a positive safe integer.' });
  }
  if (options.pageSize === undefined) {
    details.push({ field: 'pageSize', message: 'Must be an integer between 1 and 100.' });
  }
  if (typeof q !== 'string' || [...q].length > 100) {
    details.push({ field: 'q', message: 'Must be a string of at most 100 characters.' });
  }
  if (status !== undefined && !statuses.has(status)) {
    details.push({ field: 'status', message: 'Must be coming_soon, now_showing, or ended.' });
  }
  if (!sortOrders.has(sort)) {
    details.push({ field: 'sort', message: 'Must be releaseDate or title.' });
  }
  return { options, details };
}

export function isMovieId(value) {
  return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}

function movieColumns(db) {
  return [
    'movies.id', 'movies.title', 'movies.slug', 'movies.synopsis',
    'movies.duration_minutes', 'movies.age_rating', 'movies.poster_url', 'movies.status',
    db.raw("to_char(movies.release_date::timestamp, 'YYYY-MM-DD') as release_date"),
    db.raw(`
      array(
        select genres.name
        from movie_genres
        join genres on genres.id = movie_genres.genre_id
        where movie_genres.movie_id = movies.id
        order by genres.name
      ) as genres
    `),
  ];
}

function toMovie(row) {
  return {
    id: row.id,
    title: row.title,
    slug: row.slug,
    synopsis: row.synopsis,
    durationMinutes: row.duration_minutes,
    ageRating: row.age_rating,
    genres: row.genres,
    posterUrl: row.poster_url,
    releaseDate: row.release_date,
    status: row.status,
  };
}

export function listMovies(db, { page, pageSize, q, status, sort }) {
  return db.transaction(async (trx) => {
    const movies = trx('movies');
    if (status !== undefined) movies.where('movies.status', status);
    if (q.includes('\0')) {
      // PostgreSQL text cannot contain a NUL, so this substring cannot match.
      movies.whereRaw('false');
    } else if (q) {
      const substring = q.replace(/[\\%_]/g, '\\$&');
      movies.whereILike('movies.title', `%${substring}%`);
    }

    const { total } = await movies.clone().count('* as total').first();
    const pagination = { page, pageSize, total: Number(total) };
    const offset = (page - 1) * pageSize;
    if (offset >= pagination.total) return { data: [], pagination };

    const rows = await movies.select(movieColumns(trx))
      .orderBy(...sortOrders.get(sort))
      .orderBy('movies.id', 'asc')
      .limit(pageSize).offset(offset);
    return { data: rows.map(toMovie), pagination };
  }, { isolationLevel: 'repeatable read', readOnly: true });
}

export async function getMovie(db, id) {
  const row = await db('movies').where('movies.id', id).first(movieColumns(db));
  return row && toMovie(row);
}
