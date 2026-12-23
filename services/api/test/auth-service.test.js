import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { AuthServiceError, createAuthService, userDto } from '../src/auth/auth-service.js';
import { hashOpaqueToken, verifyAccessToken } from '../src/auth/security.js';

const user = {
  id: '7ea820de-4ddd-4b9a-b276-9114b202ee01',
  full_name: 'Demo User',
  email: 'demo@example.com',
  role: 'manager',
  cinema_id: '4a75c616-cc97-460a-a80d-cf503c4e629c',
  email_verified_at: new Date('2026-12-17T10:00:00Z'),
  is_active: true,
  password_hash: 'must-not-leak',
};

function memoryDatabase(seed = {}) {
  const tables = Object.fromEntries(['users', 'auth_action_tokens', 'refresh_sessions'].map((table) => [
    table, [...(seed[table] ?? [])],
  ]));
  const project = (row, fields) => {
    if (!row || !fields) return row && { ...row };
    const names = Array.isArray(fields) ? fields : [fields];
    return Object.fromEntries(names.map((field) => [field, row[field]]));
  };
  const equal = (left, right) => Buffer.isBuffer(left) && Buffer.isBuffer(right) ? left.equals(right) : left === right;

  function query(table) {
    const filters = [];
    const nullFilters = [];
    let inserted = [];
    let firstFields;
    let wantsFirst = false;
    const builder = {
      where(condition) {
        if (typeof condition === 'object') filters.push(condition);
        return builder;
      },
      whereNull(column) { nullFilters.push([column, true]); return builder; },
      whereNotNull(column) { nullFilters.push([column, false]); return builder; },
      forUpdate() { return builder; },
      matches(row) {
        return filters.every((filter) => Object.entries(filter).every(([key, value]) => equal(row[key], value))) &&
          nullFilters.every(([key, isNull]) => isNull ? row[key] == null : row[key] != null);
      },
      first(fields) {
        firstFields = fields;
        wantsFirst = true;
        return builder;
      },
      insert(values) {
        inserted = (Array.isArray(values) ? values : [values]).map((row) => ({
          ...(table === 'users' ? { id: randomUUID() } : {}), ...row,
        }));
        tables[table].push(...inserted);
        return builder;
      },
      returning(fields) { return Promise.resolve(inserted.map((row) => project(row, fields))); },
      update(values, fields) {
        const changed = tables[table].filter((row) => builder.matches(row));
        changed.forEach((row) => Object.assign(row, values));
        return Promise.resolve(fields ? changed.map((row) => project(row, fields)) : changed.length);
      },
      delete() {
        const removed = tables[table].filter((row) => builder.matches(row));
        tables[table] = tables[table].filter((row) => !builder.matches(row));
        return Promise.resolve(removed.length);
      },
      then(resolve, reject) {
        const result = wantsFirst
          ? project(tables[table].find((row) => builder.matches(row)), firstFields)
          : inserted;
        return Promise.resolve(result).then(resolve, reject);
      },
    };
    return builder;
  }

  const db = (table) => query(table);
  db.tables = tables;
  db.transaction = (callback) => callback(db);
  return db;
}

const fixedNow = Date.parse('2026-12-18T10:00:00Z');
const jwtSecret = 'auth-service-test-signing-secret-at-least-32-bytes';
const passwordHasher = {
  hash: vi.fn(async (password) => `hash:${password}`),
  compare: vi.fn(async (password, hash) => hash === `hash:${password}`),
};

describe('account service contract', () => {
  it('maps only public user fields into the DTO', () => {
    expect(userDto(user)).toEqual({
      id: user.id,
      fullName: 'Demo User',
      email: 'demo@example.com',
      role: 'manager',
      emailVerified: true,
      cinemaId: user.cinema_id,
      isActive: true,
    });
  });

  it('uses null cinema scope for customers and administrators', () => {
    expect(userDto({ ...user, role: 'customer', cinema_id: null }).cinemaId).toBeNull();
    expect(userDto({ ...user, role: 'admin', cinema_id: null }).cinemaId).toBeNull();
  });

  it('rejects refresh token durations below one second', () => {
    expect(() => createAuthService({ refreshTtlMs: 999 })).toThrow(/REFRESH_TOKEN_TTL_SECONDS/);
  });

  it('rejects invalid email token durations', () => {
    expect(() => createAuthService({ verifyEmailTtlMs: Number.NaN })).toThrow(/VERIFY_EMAIL_TOKEN_TTL_SECONDS/);
    expect(() => createAuthService({ passwordSetupTtlMs: 0 })).toThrow(/PASSWORD_SETUP_TOKEN_TTL_SECONDS/);
    expect(() => createAuthService({ resetPasswordTtlMs: 0 })).toThrow(/RESET_PASSWORD_TOKEN_TTL_SECONDS/);
  });

  it('enforces the bcrypt UTF-8 byte limit when a password is set', async () => {
    const auth = createAuthService();
    await expect(auth.setPassword({}, 'setup-token', {
      fullName: 'Demo User', password: 'é'.repeat(37),
    })).rejects.toMatchObject({
      status: 422,
      code: 'VALIDATION_ERROR',
      details: [{ field: 'password' }],
    });
  });

  it('requires a database before account operations', async () => {
    const auth = createAuthService();
    await expect(auth.login(undefined, { email: 'demo@example.com', password: 'a' }))
      .rejects.toBeInstanceOf(AuthServiceError);
  });

  it('registers only the normalized email and stores a hashed verification token', async () => {
    const db = memoryDatabase();
    const auth = createAuthService({ now: () => fixedNow, passwordHasher, jwtSecret, verifyEmailTtlMs: 60_000 });

    passwordHasher.hash.mockClear();
    const result = await auth.register(db, { email: '  DEMO@Example.com ' });

    expect(result.action.template).toBe('verify-email');
    expect(result.action.user.email).toBe('demo@example.com');
    expect(db.tables.users[0]).toMatchObject({
      full_name: 'Pending Account', email: 'demo@example.com', password_hash: null, role: 'customer',
    });
    expect(passwordHasher.hash).not.toHaveBeenCalled();
    expect(db.tables.auth_action_tokens[0].token_hash).toEqual(hashOpaqueToken(result.action.token));
    expect(db.tables.auth_action_tokens[0].token_hash.toString()).not.toBe(result.action.token);
    expect(result.action.expiresAt.getTime()).toBe(fixedNow + 60_000);
  });

  it('lets the email owner choose credentials after repeated registrations replace verification links', async () => {
    const db = memoryDatabase();
    const auth = createAuthService({ now: () => fixedNow, passwordHasher, jwtSecret, passwordSetupTtlMs: 30_000 });
    passwordHasher.hash.mockClear();
    const firstA = await auth.register(db, { email: 'owner@example.test' });
    const registrationB = await auth.register(db, { email: 'OWNER@example.test' });
    const secondA = await auth.register(db, { email: 'owner@example.test' });

    expect(db.tables.users[0]).toMatchObject({ full_name: 'Pending Account', password_hash: null });
    expect(passwordHasher.hash).not.toHaveBeenCalled();
    expect(db.tables.auth_action_tokens).toHaveLength(1);
    await expect(auth.verifyEmail(db, firstA.action.token))
      .rejects.toMatchObject({ status: 401, code: 'INVALID_ACTION_TOKEN' });
    await expect(auth.verifyEmail(db, registrationB.action.token))
      .rejects.toMatchObject({ status: 401, code: 'INVALID_ACTION_TOKEN' });

    const verified = await auth.verifyEmail(db, secondA.action.token);
    expect(verified.setupToken).toBeTruthy();
    expect(verified.expiresAt.getTime()).toBe(fixedNow + 30_000);
    expect(db.tables.users[0].email_verified_at).toEqual(new Date(fixedNow));
    expect(db.tables.users[0].password_hash).toBeNull();
    expect(passwordHasher.hash).not.toHaveBeenCalled();

    await auth.setPassword(db, verified.setupToken, {
      fullName: 'Email Owner B', password: 'owner-b-long-password',
    });
    expect(db.tables.users[0]).toMatchObject({
      full_name: 'Email Owner B', password_hash: 'hash:owner-b-long-password',
    });
    expect(passwordHasher.hash).toHaveBeenCalledOnce();
    await expect(auth.login(db, { email: 'owner@example.test', password: 'attacker-a-password' }))
      .rejects.toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
    await expect(auth.login(db, { email: 'owner@example.test', password: 'owner-b-long-password' }))
      .resolves.toMatchObject({ session: { user: { fullName: 'Email Owner B' } } });
    await expect(auth.setPassword(db, verified.setupToken, {
      fullName: 'Attacker A', password: 'attacker-a-password',
    })).rejects.toMatchObject({ status: 401, code: 'INVALID_ACTION_TOKEN' });
  });

  it('verifies an email action once and rejects an expired verification token', async () => {
    const db = memoryDatabase();
    const auth = createAuthService({ now: () => fixedNow, passwordHasher, jwtSecret });
    const { action } = await auth.register(db, { email: 'demo@example.com' });

    const result = await auth.verifyEmail(db, action.token);
    expect(result.setupToken).toBeTruthy();
    expect(db.tables.users[0].email_verified_at).toEqual(new Date(fixedNow));
    expect(db.tables.users[0].password_hash).toBeNull();
    await expect(auth.verifyEmail(db, action.token)).rejects.toMatchObject({ status: 401, code: 'INVALID_ACTION_TOKEN' });

    db.tables.auth_action_tokens.push({
      token_hash: hashOpaqueToken('expired-token'), user_id: db.tables.users[0].id,
      purpose: 'verify_email', expires_at: new Date(fixedNow - 1), consumed_at: null,
    });
    await expect(auth.verifyEmail(db, 'expired-token')).rejects.toMatchObject({ status: 401, code: 'INVALID_ACTION_TOKEN' });
  });

  it('rejects an expired one-time password setup token', async () => {
    let currentTime = fixedNow;
    const db = memoryDatabase();
    const auth = createAuthService({ now: () => currentTime, passwordHasher, jwtSecret, passwordSetupTtlMs: 30_000 });
    const registration = await auth.register(db, { email: 'owner@example.test' });
    const verification = await auth.verifyEmail(db, registration.action.token);
    currentTime += 30_001;

    await expect(auth.setPassword(db, verification.setupToken, {
      fullName: 'Email Owner', password: 'owner-b-long-password',
    })).rejects.toMatchObject({ status: 401, code: 'INVALID_ACTION_TOKEN' });
    expect(db.tables.users[0].password_hash).toBeNull();
  });

  it('rejects bad credentials and unverified accounts before creating a session', async () => {
    const active = { ...user, password_hash: 'hash:correct-password' };
    const db = memoryDatabase({ users: [active] });
    const auth = createAuthService({ now: () => fixedNow, passwordHasher, jwtSecret });

    await expect(auth.login(db, { email: user.email, password: 'wrong-password' }))
      .rejects.toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
    await expect(auth.login(db, { email: 'missing@example.test', password: 'wrong-password' }))
      .rejects.toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
    db.tables.users[0].email_verified_at = null;
    await expect(auth.login(db, { email: user.email, password: 'correct-password' }))
      .rejects.toMatchObject({ status: 403, code: 'EMAIL_NOT_VERIFIED' });
    expect(db.tables.refresh_sessions).toHaveLength(0);
  });

  it('creates a short-lived access token and rotates then revokes a reused refresh family', async () => {
    const db = memoryDatabase({ users: [{ ...user, password_hash: 'hash:correct-password' }] });
    const auth = createAuthService({ now: () => fixedNow, passwordHasher, jwtSecret, refreshTtlMs: 60_000 });
    const login = await auth.login(db, { email: user.email, password: 'correct-password' });

    expect(login.session.expiresIn).toBe(900);
    await expect(verifyAccessToken(login.session.accessToken, { secret: jwtSecret, now: fixedNow }))
      .resolves.toMatchObject({ sub: user.id, role: 'manager', exp: fixedNow / 1000 + 900 });
    expect(db.tables.refresh_sessions[0].token_hash).toEqual(hashOpaqueToken(login.refreshToken));

    const rotated = await auth.refresh(db, login.refreshToken);
    expect(rotated.refreshToken).not.toBe(login.refreshToken);
    expect(db.tables.refresh_sessions[0].consumed_at).toEqual(new Date(fixedNow));
    expect(db.tables.refresh_sessions[1].family_id).toBe(db.tables.refresh_sessions[0].family_id);
    expect(db.tables.refresh_sessions[1].token_hash).toEqual(hashOpaqueToken(rotated.refreshToken));

    await expect(auth.refresh(db, login.refreshToken)).rejects.toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
    expect(db.tables.refresh_sessions.every((session) => session.revoked_at instanceof Date)).toBe(true);
  });

  it('logs out a refresh family and resets password while revoking active sessions', async () => {
    const db = memoryDatabase({ users: [{ ...user, password_hash: 'hash:correct-password' }] });
    const auth = createAuthService({ now: () => fixedNow, passwordHasher, jwtSecret });
    const session = await auth.login(db, { email: user.email, password: 'correct-password' });
    await auth.logout(db, session.refreshToken);
    expect(db.tables.refresh_sessions[0].revoked_at).toEqual(new Date(fixedNow));

    const reset = await auth.forgotPassword(db, ' DEMO@example.com ');
    expect(reset.action.template).toBe('reset-password');
    const secondSession = await auth.login(db, { email: user.email, password: 'correct-password' });
    await auth.resetPassword(db, reset.action.token, 'another-long-password');
    expect(db.tables.users[0].password_hash).toBe('hash:another-long-password');
    expect(db.tables.refresh_sessions.every((entry) => entry.revoked_at instanceof Date)).toBe(true);
    await expect(auth.resetPassword(db, reset.action.token, 'yet-another-password'))
      .rejects.toMatchObject({ status: 401, code: 'INVALID_ACTION_TOKEN' });
    await expect(auth.login(db, { email: user.email, password: 'correct-password' }))
      .rejects.toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
    expect(secondSession.refreshToken).not.toBe(session.refreshToken);
  });

  it('requires and saves a name when password recovery finishes an incomplete account', async () => {
    const db = memoryDatabase({ users: [{
      ...user, full_name: 'Pending Account', password_hash: null,
    }] });
    const auth = createAuthService({ now: () => fixedNow, passwordHasher, jwtSecret });
    const reset = await auth.forgotPassword(db, user.email);

    await expect(auth.resetPassword(db, reset.action.token, 'recovery-long-password'))
      .rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR', details: [{ field: 'fullName' }] });
    expect(db.tables.users[0].password_hash).toBeNull();
    await auth.resetPassword(db, reset.action.token, 'recovery-long-password', 'Recovery Owner');
    expect(db.tables.users[0]).toMatchObject({
      full_name: 'Recovery Owner', password_hash: 'hash:recovery-long-password',
    });
  });

  it('does not reveal unknown accounts in password recovery', async () => {
    const db = memoryDatabase();
    const auth = createAuthService({ now: () => fixedNow, passwordHasher, jwtSecret });
    await expect(auth.forgotPassword(db, 'nobody@example.test')).resolves.toEqual({ action: null });
  });

  it('changes password after verifying current credentials and revokes active refresh sessions', async () => {
    const db = memoryDatabase({ users: [{ ...user, password_hash: 'hash:current-long-pass' }] });
    const auth = createAuthService({ now: () => fixedNow, passwordHasher, jwtSecret });

    const sessionA = await auth.login(db, { email: user.email, password: 'current-long-pass' });
    const sessionB = await auth.login(db, { email: user.email, password: 'current-long-pass' });
    const pendingReset = await auth.forgotPassword(db, user.email);

    await expect(auth.changePassword(db, user.id, {
      currentPassword: 'wrong-password',
      newPassword: 'updated-long-password',
    })).rejects.toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });

    await expect(auth.changePassword(db, user.id, {
      currentPassword: 'current-long-pass',
      newPassword: 'current-long-pass',
    })).rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR', details: [{ field: 'newPassword' }] });

    await expect(auth.changePassword(db, user.id, {
      currentPassword: 'current-long-pass',
      newPassword: 'short',
    })).rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR', details: [{ field: 'newPassword' }] });

    await expect(auth.changePassword(db, user.id, {
      currentPassword: 'current-long-pass',
      newPassword: 'é'.repeat(37),
    })).rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR', details: [{ field: 'newPassword' }] });

    await auth.changePassword(db, user.id, {
      currentPassword: 'current-long-pass',
      newPassword: 'updated-long-password',
    });

    expect(db.tables.users[0].password_hash).toBe('hash:updated-long-password');
    expect(db.tables.refresh_sessions.every((entry) => entry.revoked_at instanceof Date)).toBe(true);
    expect(db.tables.auth_action_tokens[0].consumed_at).toEqual(new Date(fixedNow));
    await expect(auth.refresh(db, sessionA.refreshToken)).rejects.toMatchObject({ status: 401 });
    await expect(auth.refresh(db, sessionB.refreshToken)).rejects.toMatchObject({ status: 401 });
    await expect(auth.resetPassword(db, pendingReset.action.token, 'another-long-password'))
      .rejects.toMatchObject({ status: 401, code: 'INVALID_ACTION_TOKEN' });
    await expect(auth.login(db, { email: user.email, password: 'updated-long-password' }))
      .resolves.toMatchObject({ session: { user: { id: user.id } } });
  });

  it('revokes all active refresh sessions for an account without touching other accounts', async () => {
    const otherUser = { ...user, id: '7ea820de-4ddd-4b9a-b276-9114b202ee99', email: 'other@example.com' };
    const db = memoryDatabase({
      users: [
        { ...user, password_hash: 'hash:first-long-pass' },
        { ...otherUser, password_hash: 'hash:other-long-pass' },
      ],
    });
    const auth = createAuthService({ now: () => fixedNow, passwordHasher, jwtSecret });
    const mySession = await auth.login(db, { email: user.email, password: 'first-long-pass' });
    const otherSession = await auth.login(db, { email: otherUser.email, password: 'other-long-pass' });

    await auth.revokeSessions(db, user.id);

    await expect(auth.refresh(db, mySession.refreshToken)).rejects.toMatchObject({ status: 401 });
    await expect(auth.refresh(db, otherSession.refreshToken)).resolves.toMatchObject({
      session: { user: { id: otherUser.id } },
    });
  });
});
