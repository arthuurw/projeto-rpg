import pg from 'pg';
import { log } from '../log.ts';

const CONNECT_TIMEOUT_MS = 5000;
const QUERY_TIMEOUT_MS = 10_000;

/**
 * For accounts, logins and reading. Whatever a character is or has goes through the `Writer` instead,
 * also when it is only being read: there it cannot come before a save that is still on its way.
 */
export interface Database {
  query<R extends pg.QueryResultRow>(sql: string, values?: unknown[]): Promise<pg.QueryResult<R>>;
  answers(): Promise<boolean>;
  close(): Promise<void>;
}

export function connectDatabase(url: string): Database {
  const pool = new pg.Pool({
    connectionString: url,
    connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
    query_timeout: QUERY_TIMEOUT_MS,
    keepAlive: true,
  });
  pool.on('error', (error) => log('warn', 'db.idle_error', { message: error.message }));
  return {
    query: (sql, values) => pool.query(sql, values),
    answers: () =>
      pool.query('SELECT 1').then(
        () => true,
        () => false,
      ),
    close: () => pool.end(),
  };
}
