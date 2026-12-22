
export async function up(db) {
  await db.raw(`
    alter table notification_outbox
      drop constraint notification_outbox_event_type_check;

    alter table notification_outbox
      add constraint notification_outbox_event_type_check
      check (event_type in ('booking-confirmed', 'booking-cancelled'));
  `);
}

export async function down(db) {
  await db.raw(`
    delete from notification_outbox
    where event_type = 'booking-cancelled';

    alter table notification_outbox
      drop constraint notification_outbox_event_type_check;

    alter table notification_outbox
      add constraint notification_outbox_event_type_check
      check (event_type in ('booking-confirmed'));
  `);
}
