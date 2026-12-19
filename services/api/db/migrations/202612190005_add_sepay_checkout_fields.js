export async function up(db) {
  await db.schema.alterTable('core_payment_sessions', (table) => {
    table.text('checkout_url').nullable();
    table.jsonb('checkout_fields').nullable();
  });
}

export async function down(db) {
  await db.schema.alterTable('core_payment_sessions', (table) => {
    table.dropColumn('checkout_fields');
    table.dropColumn('checkout_url');
  });
}