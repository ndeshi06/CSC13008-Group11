export async function up(db) {
  await db.raw(`
    -- The shared room_id makes cross-room inventory impossible even for direct SQL writes.
    alter table showtimes add constraint uq_showtimes_room unique (id, room_id);
    alter table seats add constraint uq_seats_room unique (id, room_id);

    create table bookings (
      id uuid primary key,
      booking_code text not null unique,
      showtime_id uuid not null references showtimes(id),
      status text not null check (status in ('held', 'pending_payment', 'confirmed', 'cancelled', 'expired')),
      created_at timestamptz not null,
      expires_at timestamptz,
      guest_token_hash bytea not null check (octet_length(guest_token_hash) = 32),
      total_amount bigint not null check (total_amount >= 0),
      currency text not null default 'VND' check (currency = 'VND'),
      unique (id, showtime_id),
      check (expires_at > created_at),
      check (status not in ('held', 'pending_payment') or expires_at is not null)
    );
    create index bookings_showtime_expiry on bookings (showtime_id, status, expires_at);

    create table showtime_seats (
      showtime_id uuid not null,
      seat_id uuid not null,
      room_id uuid not null,
      booking_id uuid,
      primary key (showtime_id, seat_id),
      foreign key (showtime_id, room_id) references showtimes(id, room_id),
      foreign key (seat_id, room_id) references seats(id, room_id),
      foreign key (booking_id, showtime_id) references bookings(id, showtime_id)
    );
    create index showtime_seats_owner on showtime_seats (booking_id) where booking_id is not null;
    create index showtime_seats_physical on showtime_seats (seat_id);

    create table booking_seats (
      booking_id uuid not null,
      showtime_id uuid not null,
      seat_id uuid not null,
      unit_price integer not null check (unit_price >= 0),
      primary key (booking_id, seat_id),
      foreign key (booking_id, showtime_id) references bookings(id, showtime_id),
      foreign key (showtime_id, seat_id) references showtime_seats(showtime_id, seat_id)
    );
    create index booking_seats_inventory on booking_seats (showtime_id, seat_id);

    create table hold_idempotency_keys (
      key_hash bytea primary key check (octet_length(key_hash) = 32),
      request_hash bytea not null check (octet_length(request_hash) = 32),
      -- Claim a key before locking inventory. A failed hold rolls back the claim.
      booking_id uuid not null unique references bookings(id) deferrable initially deferred,
      created_at timestamptz not null default statement_timestamp(),
      expires_at timestamptz not null default (statement_timestamp() + interval '24 hours'),
      check (expires_at >= created_at + interval '24 hours')
    );
    create index hold_keys_expiry on hold_idempotency_keys (expires_at);
  `);
}

export async function down(db) {
  await db.raw(`
    drop table hold_idempotency_keys, booking_seats, showtime_seats, bookings;
    alter table seats drop constraint uq_seats_room;
    alter table showtimes drop constraint uq_showtimes_room;
  `);
}
