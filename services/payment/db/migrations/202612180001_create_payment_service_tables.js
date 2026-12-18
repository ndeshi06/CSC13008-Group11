export async function up(db) {
  await db.schema.createTable('payment_sessions', (table) => {
    table.uuid('id').primary();
    table.uuid('booking_id').notNullable();
    table.text('status').notNullable();
    table.bigInteger('amount').notNullable();
    table.text('currency').notNullable();
    table.timestamp('expires_at', { useTz: true }).notNullable();
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.check("status in ('pending', 'succeeded', 'failed', 'expired')");
    table.check('amount >= 0 and currency = \'VND\'');
    table.index(['status', 'expires_at']);
  });
  await db.schema.createTable('payment_idempotency_keys', (table) => {
    table.binary('key_hash').primary();
    table.binary('request_hash').notNullable();
    table.uuid('payment_session_id').notNullable().references('payment_sessions.id').onDelete('CASCADE');
    table.text('operation').notNullable();
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.timestamp('expires_at', { useTz: true }).notNullable();
    table.check('octet_length(key_hash) = 32 and octet_length(request_hash) = 32');
    table.check("operation in ('create', 'simulate')");
    table.index('expires_at');
  });
  await db.schema.createTable('payment_webhook_outbox', (table) => {
    table.uuid('event_id').primary();
    table.uuid('payment_session_id').notNullable().references('payment_sessions.id').onDelete('CASCADE');
    table.jsonb('payload').notNullable();
    table.text('status').notNullable().defaultTo('queued');
    table.integer('attempt_count').notNullable().defaultTo(0);
    table.timestamp('available_at', { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.timestamp('sent_at', { useTz: true });
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.check("status in ('queued', 'sent', 'failed')");
    table.index(['status', 'available_at']);
  });
}

export async function down(db) {
  await db.schema.dropTable('payment_webhook_outbox');
  await db.schema.dropTable('payment_idempotency_keys');
  await db.schema.dropTable('payment_sessions');
}
