export async function up(db) {
  await db.raw('create extension if not exists btree_gist');
  await db.raw(`
    alter table showtimes
      add constraint showtimes_no_overlapping_active_times
      exclude using gist (
        room_id with =,
        tstzrange(starts_at, ends_at, '[)') with &&
      ) where (status in ('on_sale', 'started', 'completed'));
  `);
}

export async function down(db) {
  await db.raw('alter table showtimes drop constraint if exists showtimes_no_overlapping_active_times');
}
