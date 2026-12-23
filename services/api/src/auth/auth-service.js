import { randomBytes, randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  createOpaqueToken,
  hashOpaqueToken,
  issueAccessToken,
} from './security.js';

export class AuthServiceError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'AuthServiceError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const userFields = [
  'id', 'full_name', 'email', 'role', 'cinema_id', 'email_verified_at', 'is_active',
];
const dummyPasswordHash = await bcrypt.hash(randomBytes(32).toString('base64url'), 12);

export function userDto(user) {
  return {
    id: user.id,
    fullName: user.full_name,
    email: user.email,
    role: user.role,
    emailVerified: Boolean(user.email_verified_at),
    cinemaId: user.cinema_id ?? null,
    isActive: user.is_active,
  };
}

function requireDatabase(db) {
  if (!db) throw new AuthServiceError(503, 'SERVICE_UNAVAILABLE', 'Account service is not configured.');
  return db;
}

function actionExpiry(now, durationMs) {
  return new Date(now + durationMs);
}

function assertDuration(name, milliseconds) {
  if (!Number.isSafeInteger(milliseconds) || milliseconds < 1_000) {
    throw new Error(`${name} must be an integer of at least 1000 milliseconds.`);
  }
}

async function saveActionToken(trx, userId, purpose, now, durationMs) {
  const token = createOpaqueToken();
  await trx('auth_action_tokens').where({ user_id: userId, purpose }).delete();
  await trx('auth_action_tokens').insert({
    token_hash: hashOpaqueToken(token),
    user_id: userId,
    purpose,
    created_at: new Date(now),
    expires_at: actionExpiry(now, durationMs),
  });
  return token;
}

async function createSession(db, user, { now, refreshTtlMs, jwtSecret }) {
  const refreshToken = createOpaqueToken();
  const familyId = randomUUID();
  const sessionId = randomUUID();
  const expiresAt = new Date(now + refreshTtlMs);
  const accessToken = await issueAccessToken(userDto(user), { secret: jwtSecret, now });
  await db('refresh_sessions').insert({
    id: sessionId,
    family_id: familyId,
    user_id: user.id,
    token_hash: hashOpaqueToken(refreshToken),
    created_at: new Date(now),
    expires_at: expiresAt,
  });
  return {
    session: { accessToken, expiresIn: ACCESS_TOKEN_TTL_SECONDS, user: userDto(user) },
    refreshToken,
    refreshExpiresAt: expiresAt,
  };
}

export function createAuthService({
  now = () => Date.now(),
  passwordHasher = bcrypt,
  jwtSecret = process.env.JWT_SECRET,
  refreshTtlMs = Number(process.env.REFRESH_TOKEN_TTL_SECONDS ?? 2_592_000) * 1000,
  verifyEmailTtlMs = Number(process.env.VERIFY_EMAIL_TOKEN_TTL_SECONDS ?? 3_600) * 1000,
  passwordSetupTtlMs = Number(process.env.PASSWORD_SETUP_TOKEN_TTL_SECONDS ?? 1_800) * 1000,
  resetPasswordTtlMs = Number(process.env.RESET_PASSWORD_TOKEN_TTL_SECONDS ?? 1_800) * 1000,
} = {}) {
  assertDuration('REFRESH_TOKEN_TTL_SECONDS', refreshTtlMs);
  assertDuration('VERIFY_EMAIL_TOKEN_TTL_SECONDS', verifyEmailTtlMs);
  assertDuration('PASSWORD_SETUP_TOKEN_TTL_SECONDS', passwordSetupTtlMs);
  assertDuration('RESET_PASSWORD_TOKEN_TTL_SECONDS', resetPasswordTtlMs);

  return {
    async register(db, input) {
      requireDatabase(db);
      const email = input.email.trim().toLowerCase();
      const timestamp = now();
      return db.transaction(async (trx) => {
        const existing = await trx('users').where({ email }).first(userFields).forUpdate();
        if (existing?.email_verified_at) return { action: null };
        let user = existing;
        if (!user) {
          [user] = await trx('users').insert({
            full_name: 'Pending Account',
            email,
            password_hash: null,
            role: 'customer',
            is_active: true,
            created_at: new Date(timestamp),
            updated_at: new Date(timestamp),
          }).returning(userFields);
        } else {
          // Registrations only prove control of an email after its owner opens
          // a link. Never accept credentials from an unverified registrant.
          [user] = await trx('users').where({ id: existing.id }).update({
            full_name: 'Pending Account',
            password_hash: null,
            updated_at: new Date(timestamp),
          }, userFields);
        }
        const token = await saveActionToken(trx, user.id, 'verify_email', timestamp, verifyEmailTtlMs);
        return {
          action: {
            template: 'verify-email',
            user: userDto(user),
            token,
            expiresAt: actionExpiry(timestamp, verifyEmailTtlMs),
          },
        };
      });
    },

    async verifyEmail(db, token) {
      requireDatabase(db);
      const tokenHash = hashOpaqueToken(token);
      const timestamp = now();
      const result = await db.transaction(async (trx) => {
        // Lock user before action token so registration and verification use
        // the same lock order when a new link replaces an older one.
        const reference = await trx('auth_action_tokens')
          .where({ token_hash: tokenHash, purpose: 'verify_email' }).first('user_id');
        if (!reference) return null;
        const user = await trx('users').where({ id: reference.user_id }).forUpdate().first(userFields);
        const action = await trx('auth_action_tokens')
          .where({ token_hash: tokenHash, purpose: 'verify_email' }).forUpdate().first();
        if (!user || !action || action.consumed_at || action.expires_at <= new Date(timestamp)) return null;
        if (user.email_verified_at) return null;
        await trx('auth_action_tokens').where({ token_hash: tokenHash }).update({ consumed_at: new Date(timestamp) });
        await trx('users').where({ id: user.id }).update({
          email_verified_at: new Date(timestamp),
          updated_at: new Date(timestamp),
        });
        const setupToken = await saveActionToken(trx, user.id, 'set_password', timestamp, passwordSetupTtlMs);
        return { setupToken, expiresAt: actionExpiry(timestamp, passwordSetupTtlMs) };
      });
      if (!result) throw new AuthServiceError(401, 'INVALID_ACTION_TOKEN', 'Verification link is invalid or expired.');
      return result;
    },

    async setPassword(db, token, input) {
      requireDatabase(db);
      const fullName = input.fullName.trim();
      if (fullName.length < 2 || fullName.length > 100) {
        throw new AuthServiceError(422, 'VALIDATION_ERROR', 'Name must contain 2–100 characters.', [
          { field: 'fullName', message: 'Name must contain 2–100 characters.' },
        ]);
      }
      const passwordBytes = Buffer.byteLength(input.password, 'utf8');
      if (passwordBytes < 12 || passwordBytes > 72) {
        throw new AuthServiceError(422, 'VALIDATION_ERROR', 'Password must contain 12–72 UTF-8 bytes.', [
          { field: 'password', message: 'Password must contain 12–72 UTF-8 bytes.' },
        ]);
      }
      const timestamp = new Date(now());
      const passwordHash = await passwordHasher.hash(input.password, 12);
      const updated = await db.transaction(async (trx) => {
        const tokenHash = hashOpaqueToken(token);
        const reference = await trx('auth_action_tokens')
          .where({ token_hash: tokenHash, purpose: 'set_password' }).first('user_id');
        if (!reference) return false;
        const user = await trx('users').where({ id: reference.user_id }).forUpdate().first();
        const action = await trx('auth_action_tokens')
          .where({ token_hash: tokenHash, purpose: 'set_password' }).forUpdate().first();
        if (!user || !action || action.consumed_at || action.expires_at <= timestamp ||
            !user.email_verified_at || user.password_hash || !user.is_active) return false;
        await trx('users').where({ id: user.id }).update({
          full_name: fullName,
          password_hash: passwordHash,
          updated_at: timestamp,
        });
        await trx('auth_action_tokens').where({ user_id: user.id, purpose: 'set_password' })
          .whereNull('consumed_at').update({ consumed_at: timestamp });
        return true;
      });
      if (!updated) throw new AuthServiceError(401, 'INVALID_ACTION_TOKEN', 'Password setup link is invalid or expired.');
    },

    async login(db, input) {
      requireDatabase(db);
      const email = input.email.trim().toLowerCase();
      const user = await db('users').where({ email }).first([...userFields, 'password_hash']);
      const passwordMatches = user?.password_hash
        ? await passwordHasher.compare(input.password, user.password_hash)
        : await passwordHasher.compare(input.password, dummyPasswordHash);
      if (!user || !user.is_active || (user.password_hash && !passwordMatches)) {
        throw new AuthServiceError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
      }
      if (!user.email_verified_at) {
        throw new AuthServiceError(403, 'EMAIL_NOT_VERIFIED', 'Verify your email before signing in.');
      }
      if (!user.password_hash) {
        throw new AuthServiceError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
      }
      const timestamp = now();
      return db.transaction(async (trx) => {
        const current = await trx('users')
          .where({ id: user.id, is_active: true, password_hash: user.password_hash })
          .whereNotNull('email_verified_at')
          .forUpdate()
          .first(userFields);
        if (!current) {
          throw new AuthServiceError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
        }
        return createSession(trx, current, {
          now: timestamp,
          refreshTtlMs,
          jwtSecret,
        });
      });
    },

    async refresh(db, token) {
      requireDatabase(db);
      if (!token) throw new AuthServiceError(401, 'UNAUTHENTICATED', 'Refresh token is required.');
      const timestamp = now();
      const tokenHash = hashOpaqueToken(token);
      const result = await db.transaction(async (trx) => {
        // Lock users before refresh_sessions so refresh, password changes, and
        // session revocation share one global lock order and cannot deadlock or
        // leave a concurrently rotated session unrevoked.
        const reference = await trx('refresh_sessions').where({ token_hash: tokenHash }).first('user_id');
        if (!reference) return { error: true };
        const lockedUser = await trx('users').where({ id: reference.user_id }).forUpdate().first(userFields);
        const current = await trx('refresh_sessions').where({ token_hash: tokenHash }).forUpdate().first();
        if (!current) return { error: true };
        if (current.consumed_at || current.revoked_at || current.expires_at <= new Date(timestamp)) {
          await trx('refresh_sessions').where({ family_id: current.family_id }).whereNull('revoked_at')
            .update({ revoked_at: new Date(timestamp) });
          return { error: true };
        }
        const user = lockedUser && lockedUser.is_active && lockedUser.email_verified_at ? lockedUser : null;
        if (!user) {
          await trx('refresh_sessions').where({ family_id: current.family_id }).whereNull('revoked_at')
            .update({ revoked_at: new Date(timestamp) });
          return { error: true };
        }
        const nextToken = createOpaqueToken();
        const nextId = randomUUID();
        const expiresAt = new Date(timestamp + refreshTtlMs);
        const accessToken = await issueAccessToken(userDto(user), { secret: jwtSecret, now: timestamp });
        await trx('refresh_sessions').insert({
          id: nextId,
          family_id: current.family_id,
          user_id: user.id,
          token_hash: hashOpaqueToken(nextToken),
          created_at: new Date(timestamp),
          expires_at: expiresAt,
        });
        await trx('refresh_sessions').where({ id: current.id }).update({
          consumed_at: new Date(timestamp),
          replaced_by: nextId,
        });
        return {
          session: { accessToken, expiresIn: ACCESS_TOKEN_TTL_SECONDS, user: userDto(user) },
          refreshToken: nextToken,
          refreshExpiresAt: expiresAt,
        };
      });
      if (result.error) throw new AuthServiceError(401, 'UNAUTHENTICATED', 'Refresh token is invalid or expired.');
      return result;
    },

    async logout(db, token) {
      if (!db || !token) return;
      const timestamp = new Date(now());
      const tokenHash = hashOpaqueToken(token);
      await db.transaction(async (trx) => {
        const reference = await trx('refresh_sessions').where({ token_hash: tokenHash }).first('user_id');
        if (!reference) return;
        await trx('users').where({ id: reference.user_id }).forUpdate().first('id');
        const current = await trx('refresh_sessions').where({ token_hash: tokenHash }).forUpdate().first();
        if (current) {
          await trx('refresh_sessions').where({ family_id: current.family_id }).whereNull('revoked_at')
            .update({ revoked_at: timestamp });
        }
      });
    },

    async forgotPassword(db, email) {
      requireDatabase(db);
      const normalizedEmail = email.trim().toLowerCase();
      const timestamp = now();
      return db.transaction(async (trx) => {
        const user = await trx('users').where({ email: normalizedEmail, is_active: true })
          .whereNotNull('email_verified_at').forUpdate().first(userFields);
        if (!user) return { action: null };
        const token = await saveActionToken(trx, user.id, 'reset_password', timestamp, resetPasswordTtlMs);
        return {
          action: {
            template: 'reset-password',
            user: userDto(user),
            token,
            expiresAt: actionExpiry(timestamp, resetPasswordTtlMs),
          },
        };
      });
    },

    async resetPassword(db, token, password, fullName) {
      requireDatabase(db);
      const passwordBytes = Buffer.byteLength(password, 'utf8');
      if (passwordBytes < 12 || passwordBytes > 72) {
        throw new AuthServiceError(422, 'VALIDATION_ERROR', 'Password must contain 12–72 UTF-8 bytes.', [
          { field: 'password', message: 'Password must contain 12–72 UTF-8 bytes.' },
        ]);
      }
      const normalizedName = fullName?.trim();
      if (fullName !== undefined && (typeof normalizedName !== 'string' || normalizedName.length < 2 || normalizedName.length > 100)) {
        throw new AuthServiceError(422, 'VALIDATION_ERROR', 'Name must contain 2–100 characters.', [
          { field: 'fullName', message: 'Name must contain 2–100 characters.' },
        ]);
      }
      const timestamp = new Date(now());
      const passwordHash = await passwordHasher.hash(password, 12);
      const updated = await db.transaction(async (trx) => {
        // Lock user before action token and refresh sessions to maintain a
        // single lock hierarchy across all credential/session mutations.
        const tokenHash = hashOpaqueToken(token);
        const reference = await trx('auth_action_tokens').where({
          token_hash: tokenHash,
          purpose: 'reset_password',
        }).first('user_id');
        if (!reference) return false;
        const user = await trx('users').where({ id: reference.user_id, is_active: true })
          .forUpdate().first(['id', 'full_name', 'password_hash', 'email_verified_at']);
        const action = await trx('auth_action_tokens').where({
          token_hash: tokenHash,
          purpose: 'reset_password',
        }).forUpdate().first();
        if (!action || action.consumed_at || action.expires_at <= timestamp) return false;
        if (!user?.email_verified_at) return false;
        if (!user.password_hash && !normalizedName) {
          throw new AuthServiceError(422, 'VALIDATION_ERROR', 'A name is required to complete account setup.', [
            { field: 'fullName', message: 'Enter your name to complete account setup.' },
          ]);
        }
        await trx('users').where({ id: user.id, is_active: true }).update({
          ...(!user.password_hash ? { full_name: normalizedName } : {}),
          password_hash: passwordHash,
          updated_at: timestamp,
        });
        await trx('auth_action_tokens').where({ user_id: user.id, purpose: 'reset_password' })
          .whereNull('consumed_at').update({ consumed_at: timestamp });
        await trx('refresh_sessions').where({ user_id: user.id }).whereNull('revoked_at')
          .update({ revoked_at: timestamp });
        return true;
      });
      if (!updated) throw new AuthServiceError(401, 'INVALID_ACTION_TOKEN', 'Reset link is invalid or expired.');
    },

    async changePassword(db, userId, { currentPassword, newPassword }) {
      requireDatabase(db);
      const passwordBytes = Buffer.byteLength(newPassword, 'utf8');
      if (passwordBytes < 12 || passwordBytes > 72) {
        throw new AuthServiceError(422, 'VALIDATION_ERROR', 'Password must contain 12–72 UTF-8 bytes.', [
          { field: 'newPassword', message: 'Password must contain 12–72 UTF-8 bytes.' },
        ]);
      }
      if (newPassword === currentPassword) {
        throw new AuthServiceError(422, 'VALIDATION_ERROR', 'New password must be different from the current password.', [
          { field: 'newPassword', message: 'New password must be different from the current password.' },
        ]);
      }
      const timestamp = new Date(now());
      const nextPasswordHash = await passwordHasher.hash(newPassword, 12);
      await db.transaction(async (trx) => {
        const user = await trx('users').where({ id: userId }).forUpdate()
          .first([...userFields, 'password_hash']);
        if (!user || !user.is_active || !user.email_verified_at) {
          throw new AuthServiceError(401, 'UNAUTHENTICATED', 'The account is unavailable.');
        }
        const passwordMatches = user.password_hash
          ? await passwordHasher.compare(currentPassword, user.password_hash)
          : await passwordHasher.compare(currentPassword, dummyPasswordHash);
        if (!user.password_hash || !passwordMatches) {
          throw new AuthServiceError(401, 'INVALID_CREDENTIALS', 'Current password is incorrect.');
        }
        await trx('users').where({ id: user.id, is_active: true }).update({
          password_hash: nextPasswordHash,
          updated_at: timestamp,
        });
        await trx('auth_action_tokens').where({ user_id: user.id, purpose: 'reset_password' })
          .whereNull('consumed_at').update({ consumed_at: timestamp });
        await trx('auth_action_tokens').where({ user_id: user.id, purpose: 'set_password' })
          .whereNull('consumed_at').update({ consumed_at: timestamp });
        await trx('refresh_sessions').where({ user_id: user.id }).whereNull('revoked_at')
          .update({ revoked_at: timestamp });
      });
    },

    async revokeSessions(db, userId) {
      requireDatabase(db);
      const timestamp = new Date(now());
      await db.transaction(async (trx) => {
        const user = await trx('users').where({ id: userId }).forUpdate().first(userFields);
        if (!user || !user.is_active || !user.email_verified_at) {
          throw new AuthServiceError(401, 'UNAUTHENTICATED', 'The account is unavailable.');
        }
        await trx('refresh_sessions').where({ user_id: user.id }).whereNull('revoked_at')
          .update({ revoked_at: timestamp });
      });
    },
  };
}
