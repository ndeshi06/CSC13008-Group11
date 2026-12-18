import { describe, expect, it } from 'vitest';
import { AuthServiceError, createAuthService, userDto } from '../src/auth/auth-service.js';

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
    expect(() => createAuthService({ resetPasswordTtlMs: 0 })).toThrow(/RESET_PASSWORD_TOKEN_TTL_SECONDS/);
  });

  it('enforces the bcrypt UTF-8 byte limit for registration passwords', async () => {
    const auth = createAuthService();
    await expect(auth.register({}, {
      fullName: 'Demo User',
      email: 'demo@example.com',
      password: 'é'.repeat(37),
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
});
