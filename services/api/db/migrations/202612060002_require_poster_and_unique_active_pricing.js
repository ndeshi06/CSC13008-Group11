export async function up(db) {
  await db('movies')
    .whereNull('poster_url')
    .update({ poster_url: 'https://placehold.co/600x900/png?text=Cinema' });
  await db.raw('alter table movies alter column poster_url set not null');

  await db.raw(`
    create unique index uq_active_pricing_rule
    on pricing_rules (cinema_id, format, seat_type)
    where is_active = true
  `);
}

export async function down(db) {
  await db.raw('drop index uq_active_pricing_rule');
  await db.raw('alter table movies alter column poster_url drop not null');
}
