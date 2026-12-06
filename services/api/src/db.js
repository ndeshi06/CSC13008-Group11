import { fileURLToPath } from 'node:url';
import knex from 'knex';

export function createDatabase(env = process.env) {
  const connection = { connectionTimeoutMillis: 5000 };

  if (env.DATABASE_URL !== undefined) {
    const url = URL.parse(env.DATABASE_URL);
    if (!url || !['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || url.pathname.length < 2) {
      throw new Error('DATABASE_URL must be a PostgreSQL URL with a host and database name.');
    }
    connection.connectionString = env.DATABASE_URL;
  } else if (env.PGHOST?.trim() && env.PGUSER?.trim() && env.PGDATABASE?.trim()) {
    connection.host = env.PGHOST;
    connection.user = env.PGUSER;
    connection.database = env.PGDATABASE;
    connection.port = env.PGPORT;
    connection.password = env.PGPASSWORD;
  } else {
    throw new Error('Set DATABASE_URL or provide PGHOST, PGUSER and PGDATABASE.');
  }

  const statementTimeout = Number(env.DB_STATEMENT_TIMEOUT_MS ?? '5000');
  if (!Number.isInteger(statementTimeout) || statementTimeout < 1 || statementTimeout > 2147483647) {
    throw new Error('DB_STATEMENT_TIMEOUT_MS must be a positive PostgreSQL integer.');
  }

  return knex({
    client: 'pg',
    connection,
    pool: {
      min: 0,
      max: 10,
      afterCreate(client, done) {
        client.query(
          "select set_config('statement_timeout', $1, false)",
          [String(statementTimeout)],
          (error) => done(error, client),
        );
      },
    },
    acquireConnectionTimeout: 7000,
    migrations: { directory: fileURLToPath(new URL('../db/migrations/', import.meta.url)) },
    seeds: { directory: fileURLToPath(new URL('../db/seeds/', import.meta.url)) },
  });
}
