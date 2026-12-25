export async function up(db) {
  await db.schema.alterTable('cinemas', (table) => {
    table.string('phone', 20);
    table.string('email', 254);
    table.boolean('is_active').notNullable().defaultTo(true);
  });
}

export async function down(db) {
  await db.schema.alterTable('cinemas', (table) => {
    table.dropColumns('phone', 'email', 'is_active');
  });
}
