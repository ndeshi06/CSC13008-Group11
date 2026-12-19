export async function up(db) {
  await db.raw(`
    create table core_payment_sessions (
      id uuid primary key,
      booking_id uuid not null references bookings(id) on delete restrict,
      status text not null check (status in ('pending', 'succeeded', 'failed', 'expired')),
      amount bigint not null check (amount >= 0),
      currency text not null check (currency = 'VND'),
      expires_at timestamptz not null,
      created_at timestamptz not null default statement_timestamp(),
      updated_at timestamptz not null default statement_timestamp()
    );
    create unique index core_payment_one_pending_per_booking
      on core_payment_sessions (booking_id) where status = 'pending';
    create index core_payment_booking_status on core_payment_sessions (booking_id, status, created_at desc);

    create table payment_webhook_events (
      event_id text primary key,
      payment_session_id uuid not null references core_payment_sessions(id) on delete restrict,
      payload_hash bytea not null check (octet_length(payload_hash) = 32),
      received_at timestamptz not null default statement_timestamp()
    );

    create table tickets (
      id uuid primary key default gen_random_uuid(),
      booking_id uuid not null,
      seat_id uuid not null,
      qr_payload_hash bytea not null unique check (octet_length(qr_payload_hash) = 32),
      checked_in_at timestamptz,
      checked_in_by uuid references users(id) on delete set null,
      created_at timestamptz not null default statement_timestamp(),
      unique (booking_id, seat_id),
      foreign key (booking_id, seat_id) references booking_seats(booking_id, seat_id) on delete restrict
    );
    create index tickets_checked_in on tickets (checked_in_at) where checked_in_at is not null;

    create table checkin_idempotency_keys (
      key_hash bytea primary key check (octet_length(key_hash) = 32),
      request_hash bytea not null check (octet_length(request_hash) = 32),
      ticket_id uuid not null references tickets(id) on delete restrict,
      created_at timestamptz not null default statement_timestamp(),
      expires_at timestamptz not null default (statement_timestamp() + interval '24 hours'),
      check (expires_at >= created_at + interval '24 hours')
    );
    create index checkin_idempotency_expiry on checkin_idempotency_keys (expires_at);

    create table notification_outbox (
      event_id uuid primary key,
      booking_id uuid not null references bookings(id) on delete restrict,
      event_type text not null check (event_type in ('booking-confirmed')),
      status text not null default 'queued' check (status in ('queued', 'sent', 'failed')),
      attempt_count integer not null default 0 check (attempt_count >= 0),
      available_at timestamptz not null default statement_timestamp(),
      last_attempt_at timestamptz,
      sent_at timestamptz,
      created_at timestamptz not null default statement_timestamp(),
      unique (booking_id, event_type)
    );
    create index notification_outbox_retry on notification_outbox (available_at, created_at)
      where status = 'queued';
  `);
}

export async function down(db) {
  await db.raw(`
    drop table notification_outbox, checkin_idempotency_keys, tickets,
      payment_webhook_events, core_payment_sessions;
  `);
}
