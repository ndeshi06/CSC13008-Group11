function addId(table, db) {
  table.uuid('id').primary().defaultTo(db.raw('gen_random_uuid()'));
}

export async function up(db) {
  await db.schema.createTable('users', (table) => {
    addId(table, db);
    table.text('full_name').notNullable();
    table.text('email').notNullable().unique();
    table.text('password_hash').notNullable();
    table.text('role').notNullable().defaultTo('customer');
    table.uuid('cinema_id').references('cinemas.id').onDelete('RESTRICT');
    table.timestamp('email_verified_at', { useTz: true });
    table.boolean('is_active').notNullable().defaultTo(true);
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.check("role in ('customer', 'staff', 'manager', 'admin')");
    table.check("(role in ('staff', 'manager') and cinema_id is not null) or (role in ('customer', 'admin') and cinema_id is null)");
    table.check('length(full_name) between 2 and 100');
    table.check('length(email) between 3 and 254');
  });
  await db.raw('create index users_cinema_role on users (cinema_id, role) where cinema_id is not null');

  await db.schema.createTable('auth_action_tokens', (table) => {
    table.binary('token_hash').primary();
    table.uuid('user_id').notNullable().references('users.id').onDelete('CASCADE');
    table.text('purpose').notNullable();
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.timestamp('expires_at', { useTz: true }).notNullable();
    table.timestamp('consumed_at', { useTz: true });
    table.check("purpose in ('verify_email', 'reset_password')");
    table.check('octet_length(token_hash) = 32');
    table.check('expires_at > created_at');
    table.index(['user_id', 'purpose', 'expires_at']);
  });

  await db.schema.createTable('refresh_sessions', (table) => {
    addId(table, db);
    table.uuid('family_id').notNullable();
    table.uuid('user_id').notNullable().references('users.id').onDelete('CASCADE');
    table.binary('token_hash').notNullable().unique();
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.timestamp('expires_at', { useTz: true }).notNullable();
    table.timestamp('consumed_at', { useTz: true });
    table.timestamp('revoked_at', { useTz: true });
    table.uuid('replaced_by').references('refresh_sessions.id').onDelete('SET NULL');
    table.check('octet_length(token_hash) = 32');
    table.check('expires_at > created_at');
    table.index(['family_id', 'revoked_at']);
    table.index(['user_id', 'expires_at']);
  });

  await db.schema.alterTable('bookings', (table) => {
    table.uuid('user_id').references('users.id').onDelete('SET NULL');
    table.text('customer_name');
    table.text('customer_email');
    table.index(['user_id', 'created_at']);
  });

  await db.raw(`
    alter table bookings
      add constraint bookings_customer_contact_pair
      check ((customer_name is null) = (customer_email is null));
  `);
}

export async function down(db) {
  await db.raw('alter table bookings drop constraint bookings_customer_contact_pair');
  await db.schema.alterTable('bookings', (table) => {
    table.dropIndex(['user_id', 'created_at']);
    table.dropColumn('customer_email');
    table.dropColumn('customer_name');
    table.dropColumn('user_id');
  });
  await db.schema.dropTable('refresh_sessions');
  await db.schema.dropTable('auth_action_tokens');
  await db.raw('drop index if exists users_cinema_role');
  await db.schema.dropTable('users');
}
