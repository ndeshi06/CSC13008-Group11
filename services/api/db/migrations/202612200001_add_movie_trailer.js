export async function up(db) {
  await db.schema.alterTable('movies', (table) => {
    table.text('trailer_url');
  });
}

export async function down(db) {
  await db.schema.alterTable('movies', (table) => {
    table.dropColumn('trailer_url');
  });
}
