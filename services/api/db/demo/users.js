import bcrypt from 'bcrypt';
import { demoId } from '../seeds/001_demo_catalog.js';
import { cinemaIds } from './venues.js';

export const customerEmail = (index) => `customer${String(index + 1).padStart(2, '0')}@example.test`;

function demoAccount(role, env, cinemaId = null) {
  const prefix = `DEMO_${role.toUpperCase()}`;
  return {
    role, cinemaId,
    email: (env[`${prefix}_EMAIL`] || `${role}@example.test`).trim().toLowerCase(),
    password: env[`${prefix}_PASSWORD`],
    name: { admin: 'Quản trị demo', manager: 'Quản lý demo', staff: 'Nhân viên demo' }[role],
  };
}

export function demoAccounts(env) {
  const accounts = [
    ...Array.from({ length: 12 }, (_, index) => ({
      email: customerEmail(index), password: env.DEMO_CUSTOMER_PASSWORD,
      name: `Khách demo ${index + 1}`, role: 'customer', cinemaId: null,
      id: demoId(3000 + index),
    })),
    demoAccount('admin', env),
    demoAccount('manager', env, cinemaIds[0]),
    demoAccount('staff', env, cinemaIds[0]),
  ];

  if (new Set(accounts.map(({ email }) => email)).size !== accounts.length ||
      accounts.some(({ email }) => !/^[^\s@]+@example\.test$/.test(email))) {
    throw new Error('Demo accounts require distinct email addresses in example.test.');
  }
  for (const { role, password } of accounts) {
    if (!password || Buffer.byteLength(password) < 12 || Buffer.byteLength(password) > 72) {
      throw new Error(`DEMO_${role.toUpperCase()}_PASSWORD must contain 12–72 UTF-8 bytes.`);
    }
  }
  return accounts;
}

export async function seedUsers(trx, accounts, now) {
  const hashes = new Map();
  const users = new Map();
  for (const { id, role, email, name, cinemaId, password } of accounts) {
    let user = await trx('users').where({ email }).first();
    if (!user) {
      if (!hashes.has(role)) hashes.set(role, await bcrypt.hash(password, 12));
      const [inserted] = await trx('users').insert({
        ...(id ? { id } : {}),
        role, email, full_name: name, cinema_id: cinemaId,
        password_hash: hashes.get(role), email_verified_at: now, is_active: true,
      }).onConflict('email').ignore().returning('*');
      user = inserted ?? await trx('users').where({ email }).first();
    }
    if ((id && user.id !== id) || user.role !== role || user.cinema_id !== cinemaId) {
      throw new Error('An existing account conflicts with the demo account configuration.');
    }
    users.set(email, user);
  }
  return users;
}
