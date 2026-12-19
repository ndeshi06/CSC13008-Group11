import { fileURLToPath } from 'node:url';
import knex from 'knex';

export function createDatabase(env = process.env) {
  const statementTimeout = Number(env.DB_STATEMENT_TIMEOUT_MS ?? 5000);
  if (!Number.isInteger(statementTimeout) || statementTimeout < 1 || statementTimeout > 2147483647) throw new Error('DB_STATEMENT_TIMEOUT_MS must be a positive integer.');
  const connection = env.NOTIFICATION_DATABASE_URL ? { connectionString: env.NOTIFICATION_DATABASE_URL } : {
    host: env.PGHOST ?? '127.0.0.1', port: Number(env.PGPORT ?? 5432),
    user: env.PGUSER ?? 'cinema', password: env.PGPASSWORD, database: env.PGDATABASE ?? 'cinema_notification',
    connectionTimeoutMillis: 5000,
  };
  return knex({ client: 'pg', connection, pool: { min: 0, max: 8, afterCreate(client, done) {
    client.query("select set_config('statement_timeout', $1, false)", [String(statementTimeout)], (error) => done(error, client));
  } },
    migrations: { directory: fileURLToPath(new URL('../db/migrations/', import.meta.url)) } });
}
