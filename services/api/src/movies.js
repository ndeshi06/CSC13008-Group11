import { parsePagination } from './query-validation.js';

const statuses = new Set(['coming_soon', 'now_showing', 'ended']);
const sortOrders = new Map([
  ['releaseDate', ['movies.release_date', 'desc']],
  ['title', ['movies.title', 'asc']],
]);

export function parseMovieQuery({ page, pageSize, q = '', status, genre = '', sort = 'releaseDate' }) {
  const { pagination, details } = parsePagination({ page, pageSize });
  const normalizedGenre = typeof genre === 'string' ? genre.trim() : genre;
  const options = { ...pagination, q, status, genre: normalizedGenre, sort };
  if (typeof q !== 'string' || [...q].length > 100) {
    details.push({ field: 'q', message: 'Must be a string of at most 100 characters.' });
  }
  if (typeof normalizedGenre !== 'string' || [...normalizedGenre].length > 100) {
    details.push({ field: 'genre', message: 'Must be a string of at most 100 characters.' });
  }
  if (status !== undefined && !statuses.has(status)) {
    details.push({ field: 'status', message: 'Must be coming_soon, now_showing, or ended.' });
  }
  if (!sortOrders.has(sort)) {
    details.push({ field: 'sort', message: 'Must be releaseDate or title.' });
  }
  return { options, details };
}

function movieColumns(db) {
  return [
    'movies.id', 'movies.title', 'movies.slug', 'movies.synopsis',
    'movies.duration_minutes', 'movies.age_rating', 'movies.poster_url', 'movies.trailer_url', 'movies.status',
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
    trailerUrl: row.trailer_url ?? null,
    releaseDate: row.release_date,
    status: row.status,
  };
}

export function listMovies(db, { page, pageSize, q, status, genre, sort }) {
  return db.transaction(async (trx) => {
    const movies = trx('movies');
    if (status !== undefined) movies.where('movies.status', status);
    if (genre) {
      if (genre.includes('\0')) {
        movies.whereRaw('false');
      } else {
        movies.whereExists(function filterGenre() {
          this.select(trx.raw('1'))
            .from('movie_genres')
            .join('genres', 'genres.id', 'movie_genres.genre_id')
            .whereRaw('movie_genres.movie_id = movies.id')
            .andWhereRaw('lower(genres.name) = lower(?)', [genre]);
        });
      }
    }
    if (q.includes('\0')) {
      // PostgreSQL text cannot contain a NUL, so this substring cannot match.
      movies.whereRaw('false');
    } else if (q) {
      // Compare without Vietnamese diacritics so "tau dem" finds "Tàu đêm".
      const substring = q.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
        .replace(/[\\%_]/g, '\\$&');
      movies.whereRaw(
        "translate(regexp_replace(normalize(movies.title, NFD), ?, '', 'g'), 'đĐ', 'dD') ilike ?",
        ['[\\u0300-\\u036f]', `%${substring}%`],
      );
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
