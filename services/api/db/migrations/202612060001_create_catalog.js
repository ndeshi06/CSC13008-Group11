function addId(table, db) {
  table.uuid('id').primary().defaultTo(db.raw('gen_random_uuid()'));
}

export async function up(db) {
  await db.schema.createTable('cinemas', (table) => {
    addId(table, db);
    table.text('name').notNullable();
    table.text('address').notNullable();
    table.text('city').notNullable().index();
  });

  await db.schema.createTable('rooms', (table) => {
    addId(table, db);
    table.uuid('cinema_id').notNullable().references('cinemas.id');
    table.text('name').notNullable();
    table.specificType('supported_formats', 'text[]').notNullable();
    table.boolean('is_active').notNullable().defaultTo(true);
    table.unique(['cinema_id', 'name']);
    table.check("cardinality(supported_formats) > 0 and array_position(supported_formats, null) is null and supported_formats <@ array['2D', '3D', 'IMAX']");
  });

  await db.schema.createTable('seats', (table) => {
    addId(table, db);
    table.uuid('room_id').notNullable().references('rooms.id');
    table.string('row_label', 5).notNullable();
    table.integer('seat_number').notNullable();
    table.text('seat_type').notNullable();
    table.uuid('pair_id');
    table.boolean('is_active').notNullable().defaultTo(true);
    table.unique(['room_id', 'row_label', 'seat_number']);
    table.check("length(row_label) > 0 and seat_number > 0");
    table.check("seat_type in ('standard', 'vip', 'couple')");
    table.check("(seat_type = 'couple') = (pair_id is not null)");
    table.index(['room_id', 'pair_id']);
  });

  await db.schema.createTable('genres', (table) => {
    addId(table, db);
    table.text('name').notNullable().unique();
  });

  await db.schema.createTable('movies', (table) => {
    addId(table, db);
    table.text('title').notNullable();
    table.text('slug').notNullable().unique();
    table.text('synopsis').notNullable();
    table.integer('duration_minutes').notNullable();
    table.text('age_rating').notNullable();
    table.text('poster_url');
    table.date('release_date').notNullable();
    table.text('status').notNullable().index();
    table.check('duration_minutes > 0');
    table.check("age_rating in ('P', 'K', 'T13', 'T16', 'T18', 'C')");
    table.check("status in ('coming_soon', 'now_showing', 'ended')");
  });

  await db.schema.createTable('movie_genres', (table) => {
    table.uuid('movie_id').notNullable().references('movies.id').onDelete('CASCADE');
    table.uuid('genre_id').notNullable().references('genres.id');
    table.primary(['movie_id', 'genre_id']);
    table.index(['genre_id']);
  });

  await db.schema.createTable('showtimes', (table) => {
    addId(table, db);
    table.uuid('room_id').notNullable().references('rooms.id');
    table.uuid('movie_id').notNullable().references('movies.id');
    table.timestamp('starts_at', { useTz: true }).notNullable();
    table.timestamp('ends_at', { useTz: true }).notNullable();
    table.text('format').notNullable();
    table.text('status').notNullable().defaultTo('draft');
    table.check('ends_at > starts_at');
    table.check("format in ('2D', '3D', 'IMAX')");
    table.check("status in ('draft', 'on_sale', 'started', 'completed', 'cancelled')");
    table.index(['room_id', 'starts_at']);
    table.index(['movie_id', 'starts_at']);
    table.index(['format', 'starts_at']);
    table.index(['starts_at']);
  });

  await db.schema.createTable('pricing_rules', (table) => {
    addId(table, db);
    table.uuid('cinema_id').notNullable().references('cinemas.id');
    table.text('name').notNullable();
    table.text('seat_type').notNullable();
    table.text('format').notNullable();
    table.integer('price').notNullable();
    table.boolean('is_active').notNullable().defaultTo(true);
    table.check("seat_type in ('standard', 'vip', 'couple')");
    table.check("format in ('2D', '3D', 'IMAX')");
    table.check('price >= 0');
    table.index(['cinema_id', 'format', 'seat_type']);
  });

  await db.schema.createTable('combos', (table) => {
    addId(table, db);
    table.uuid('cinema_id').notNullable().references('cinemas.id').index();
    table.text('name').notNullable();
    table.text('description').notNullable();
    table.integer('price').notNullable();
    table.text('image_url');
    table.boolean('is_active').notNullable().defaultTo(true);
    table.check('price >= 0');
  });
}

export async function down(db) {
  await db.schema
    .dropTable('combos')
    .dropTable('pricing_rules')
    .dropTable('showtimes')
    .dropTable('movie_genres')
    .dropTable('movies')
    .dropTable('genres')
    .dropTable('seats')
    .dropTable('rooms')
    .dropTable('cinemas');
}
