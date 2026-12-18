export async function up(db) {
  await db.schema.createTable('notification_messages', (table) => {
    table.uuid('id').primary().defaultTo(db.raw('gen_random_uuid()'));
    table.uuid('event_id').notNullable().unique();
    table.binary('payload_hash').notNullable();
    table.text('template').notNullable();
    table.text('recipient_email').notNullable();
    table.jsonb('data').notNullable();
    table.text('status').notNullable().defaultTo('queued');
    table.integer('attempt_count').notNullable().defaultTo(0);
    table.timestamp('available_at', { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.timestamp('sent_at', { useTz: true });
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(db.fn.now());
    table.text('last_error_code');
    table.check("template in ('booking-confirmed', 'verify-email', 'reset-password')");
    table.check("status in ('queued', 'sent', 'failed')");
    table.check('octet_length(payload_hash) = 32');
    table.index(['status', 'available_at']);
  });
}
export async function down(db) { await db.schema.dropTable('notification_messages'); }
