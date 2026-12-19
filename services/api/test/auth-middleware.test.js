import { describe, expect, it, vi } from 'vitest';
import { authenticate } from '../src/auth/middleware.js';
import { issueAccessToken } from '../src/auth/security.js';

const secret = 'test-secret-with-at-least-thirty-two-bytes';
const userRow = {
  id: '7ea820de-4ddd-4b9a-b276-9114b202ee01',
  full_name: 'Demo User',
  email: 'demo@example.com',
  role: 'staff',
  cinema_id: '4a75c616-cc97-460a-a80d-cf503c4e629c',
  email_verified_at: new Date('2026-12-17T10:00:00Z'),
  is_active: true,
};

async function run(header, db) {
  let nextError;
  const middleware = authenticate({ secret });
  const req = {
    get: vi.fn().mockReturnValue(header),
    app: { locals: { db } },
  };
  await middleware(req, {}, (error) => { nextError = error; });
  return { req, error: nextError };
}

function userDb(row) {
  const query = {
    where: vi.fn().mockReturnThis(),
    whereNotNull: vi.fn().mockReturnThis(),
    first: vi.fn().mockResolvedValue(row),
  };
  const db = vi.fn().mockReturnValue(query);
  return { db, query };
}

describe('bearer authentication middleware', () => {
  it('returns 401 when the Authorization header is missing', async () => {
    const { error } = await run(undefined, vi.fn());
    expect(error).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
  });

  it('returns 401 for a token that cannot be verified', async () => {
    const { error } = await run('Bearer not-a-jwt', vi.fn());
    expect(error).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
  });

  it('loads current role and cinema scope from the database', async () => {
    const token = await issueAccessToken({ id: userRow.id, role: 'admin' }, { secret });
    const { db, query } = userDb(userRow);
    const { req, error } = await run(`Bearer ${token}`, db);
    expect(error).toBeUndefined();
    expect(req.user).toEqual({
      id: userRow.id,
      fullName: 'Demo User',
      email: 'demo@example.com',
      role: 'staff',
      cinemaId: userRow.cinema_id,
      emailVerified: true,
      isActive: true,
    });
    expect(query.where).toHaveBeenCalledWith({ id: userRow.id, is_active: true });
    expect(query.whereNotNull).toHaveBeenCalledWith('email_verified_at');
  });

  it('returns 401 when the account was disabled after token issue', async () => {
    const token = await issueAccessToken({ id: userRow.id, role: 'staff' }, { secret });
    const { error } = await run(`Bearer ${token}`, userDb(undefined).db);
    expect(error).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
  });

  it('returns 503 instead of treating database configuration as invalid credentials', async () => {
    const token = await issueAccessToken({ id: userRow.id, role: 'staff' }, { secret });
    const { error } = await run(`Bearer ${token}`, undefined);
    expect(error).toMatchObject({ status: 503, code: 'SERVICE_UNAVAILABLE' });
  });

  it('passes database errors to the centralized handler', async () => {
    const token = await issueAccessToken({ id: userRow.id, role: 'staff' }, { secret });
    const db = vi.fn(() => ({
      where: vi.fn().mockReturnThis(),
      whereNotNull: vi.fn().mockReturnThis(),
      first: vi.fn().mockRejectedValue(new Error('database unavailable')),
    }));
    const { error } = await run(`Bearer ${token}`, db);
    expect(error).toHaveProperty('message', 'database unavailable');
  });
});
