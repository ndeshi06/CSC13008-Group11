export async function up(db) {
  await db.schema.alterTable('core_payment_sessions', (table) => {
    table.text('checkout_url').nullable();
    table.jsonb('checkout_fields').nullable();
  });
}

export async function down(db) {
  if (!(await db.schema.hasTable('core_payment_sessions'))) {
    return;
  }

  const hasCheckoutUrl = await db.schema.hasColumn(
    'core_payment_sessions',
    'checkout_url',
  );

  const hasCheckoutFields = await db.schema.hasColumn(
    'core_payment_sessions',
    'checkout_fields',
  );

  if (!hasCheckoutUrl && !hasCheckoutFields) {
    return;
  }

  await db.schema.alterTable('core_payment_sessions', (table) => {
    if (hasCheckoutUrl) table.dropColumn('checkout_url');
    if (hasCheckoutFields) table.dropColumn('checkout_fields');
  });
}