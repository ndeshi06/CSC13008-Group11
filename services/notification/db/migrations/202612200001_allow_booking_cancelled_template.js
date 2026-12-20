
export async function up(db) {
  await db.raw(`
    alter table notification_messages
      drop constraint notification_messages_template_check;

    alter table notification_messages
      add constraint notification_messages_template_check
      check (template in (
        'booking-confirmed',
        'booking-cancelled',
        'verify-email',
        'reset-password'
      ));
  `);
}

export async function down(db) {
  await db.raw(`
    delete from notification_messages
    where template = 'booking-cancelled';

    alter table notification_messages
      drop constraint notification_messages_template_check;

    alter table notification_messages
      add constraint notification_messages_template_check
      check (template in (
        'booking-confirmed',
        'verify-email',
        'reset-password'
      ));
  `);
}
