export async function up(db) {
  await db.raw('alter table users alter column password_hash drop not null');
  await db.raw(`
    update users
    set password_hash = null, full_name = 'Pending Account'
    where email_verified_at is null;
  `);
  await db.raw(`
    alter table users
      add constraint users_password_requires_verified_email
      check (password_hash is null or email_verified_at is not null);
  `);

  await db.raw(`
    do $migration$
    declare old_constraint record;
    begin
      for old_constraint in
        select conname
        from pg_constraint
        where conrelid = 'auth_action_tokens'::regclass
          and contype = 'c'
          and pg_get_constraintdef(oid) like '%verify_email%'
      loop
        execute format('alter table auth_action_tokens drop constraint %I', old_constraint.conname);
      end loop;
    end;
    $migration$;
  `);
  await db.raw(`
    alter table auth_action_tokens
      add constraint auth_action_tokens_purpose_check
      check (purpose in ('verify_email', 'set_password', 'reset_password'));
  `);
}

export async function down(db) {
  await db.raw("delete from auth_action_tokens where purpose = 'set_password'");
  await db.raw(`
    alter table auth_action_tokens drop constraint if exists auth_action_tokens_purpose_check;
  `);
  await db.raw(`
    do $migration$
    declare old_constraint record;
    begin
      for old_constraint in
        select conname
        from pg_constraint
        where conrelid = 'auth_action_tokens'::regclass
          and contype = 'c'
          and pg_get_constraintdef(oid) like '%set_password%'
      loop
        execute format('alter table auth_action_tokens drop constraint %I', old_constraint.conname);
      end loop;
    end;
    $migration$;
  `);
  await db.raw(`
    alter table auth_action_tokens
      add constraint auth_action_tokens_purpose_check
      check (purpose in ('verify_email', 'reset_password'));
  `);
  await db.raw('alter table users drop constraint if exists users_password_requires_verified_email');
  // The original pending hash was intentionally erased in up(). Give any
  // still-passwordless rows an unusable per-user bcrypt hash for rollback.
  await db.raw(`
    update users
    set password_hash = '$2b$12$' || substr(md5(random()::text || id::text), 1, 22)
      || substr(md5(clock_timestamp()::text || id::text), 1, 31)
    where password_hash is null;
  `);
  await db.raw('alter table users alter column password_hash set not null');
}
