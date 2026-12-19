export async function up(db) {
  await db.schema.alterTable('bookings', (table) => {
    table.text('customer_phone');
  });
  await db.schema.createTable('booking_combos', (table) => {
    table.uuid('booking_id').notNullable().references('bookings.id').onDelete('CASCADE');
    table.uuid('combo_id').notNullable().references('combos.id').onDelete('RESTRICT');
    table.integer('quantity').notNullable();
    table.integer('unit_price').notNullable();
    table.primary(['booking_id', 'combo_id']);
    table.check('quantity between 1 and 20');
    table.check('unit_price >= 0');
  });
  await db.schema.createTable('payment_creation_keys', (table) => {
    table.binary('key_hash').primary();
    table.binary('request_hash').notNullable();
    table.uuid('booking_id').notNullable().references('bookings.id').onDelete('CASCADE');
    table.uuid('payment_session_id').notNullable().references('core_payment_sessions.id').onDelete('CASCADE');
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.timestamp('expires_at', { useTz: true }).notNullable();
    table.check('octet_length(key_hash) = 32 and octet_length(request_hash) = 32');
    table.check('expires_at > created_at');
  });
  await db.schema.createTable('booking_lookup_tokens', (table) => {
    table.binary('token_hash').primary();
    table.uuid('booking_id').notNullable().references('bookings.id').onDelete('CASCADE');
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.timestamp('expires_at', { useTz: true }).notNullable();
    table.check('octet_length(token_hash) = 32');
    table.check('expires_at > created_at');
    table.index(['booking_id', 'expires_at']);
  });
  await db.schema.createTable('booking_cancel_idempotency', (table) => {
    table.binary('key_hash').primary();
    table.binary('request_hash').notNullable();
    table.uuid('booking_id').notNullable().references('bookings.id').onDelete('CASCADE');
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.timestamp('expires_at', { useTz: true }).notNullable();
    table.check('octet_length(key_hash) = 32 and octet_length(request_hash) = 32');
    table.check('expires_at > created_at');
  });
  await db.raw(`
    create index notification_outbox_failed on notification_outbox (available_at, created_at)
      where status = 'failed';
  `);
}

export async function down(db) {
  await db.raw('drop index if exists notification_outbox_failed');
  await db.schema.dropTable('payment_creation_keys');
  await db.schema.dropTable('booking_cancel_idempotency');
  await db.schema.dropTable('booking_lookup_tokens');
  await db.schema.dropTable('booking_combos');
  await db.schema.alterTable('bookings', (table) => table.dropColumn('customer_phone'));
}
