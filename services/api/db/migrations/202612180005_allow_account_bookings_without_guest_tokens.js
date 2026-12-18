export async function up(db) {
  await db.raw('alter table bookings alter column guest_token_hash drop not null');
}

export async function down(db) {
  await db.raw(`
    update bookings
    set guest_token_hash = decode(md5('guest:' || id::text) || md5('booking:' || id::text), 'hex')
    where guest_token_hash is null;
  `);
  await db.raw('alter table bookings alter column guest_token_hash set not null');
}
