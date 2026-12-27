import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';
import { log } from './log.ts';

/** Any number, as long as every server process of the game uses the same one. */
const LOCK_KEY = 0x72_70_67;
const CONNECT_TIMEOUT_MS = 5000;
const QUERY_TIMEOUT_MS = 10_000;
const RETRY_MS = 1000;
/** After an outage the old connection may hold the lock on the database side for a while. */
const STOLEN_AFTER_MS = 30_000;
const MIGRATIONS = new URL('../migrations/', import.meta.url);

/** The database cannot take this write now; try again later. */
export class UnavailableError extends Error {}

export interface Database {
  /** For everything but character positions and play sessions. */
  query<R extends pg.QueryResultRow>(sql: string, values?: unknown[]): Promise<pg.QueryResult<R>>;
  /**
   * Writes on the connection that holds the server lock, one at a time, so that a process which lost
   * the lock cannot write at all.
   */
  write(sql: string, values?: unknown[]): Promise<void>;
  /** Whether this process holds the lock and the database answers. */
  healthy(): Promise<boolean>;
  close(): Promise<void>;
}

/**
 * Connects, takes the lock that keeps a second server out and applies the pending migrations.
 * `onStolen` runs when, after an outage, another process turns out to hold the lock.
 */
export async function openDatabase(url: string, onStolen: () => void): Promise<Database> {
  const options = {
    connectionString: url,
    connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
    query_timeout: QUERY_TIMEOUT_MS,
    keepAlive: true,
  };
  const pool = new pg.Pool(options);
  pool.on('error', (error) => log('warn', 'db.idle_error', { message: error.message }));

  let writer: pg.Client | null = null;
  let closed = false;
  let retry: NodeJS.Timeout | undefined;
  let queue: Promise<unknown> = Promise.resolve();

  /** Resolves with a connection holding the lock, or `null` when someone else has it. */
  async function acquire(): Promise<pg.Client | null> {
    const client = new pg.Client(options);
    client.on('error', () => lose(client));
    client.on('end', () => lose(client));
    try {
      await client.connect();
      const { rows } = await client.query('SELECT pg_try_advisory_lock($1) AS locked', [LOCK_KEY]);
      if (rows[0]?.locked) return client;
    } catch (error) {
      void client.end().catch(() => {});
      throw error;
    }
    await client.end();
    return null;
  }

  function lose(client: pg.Client): void {
    if (writer !== client || closed) return;
    writer = null;
    void client.end().catch(() => {});
    log('error', 'db.lock_lost');
    recover(null);
  }

  function recover(refusedSince: number | null): void {
    retry = setTimeout(async () => {
      let since = refusedSince;
      try {
        const client = await acquire();
        if (closed) return void client?.end();
        if (client) {
          writer = client;
          return log('info', 'db.lock_regained');
        }
        since ??= Date.now();
        if (Date.now() - since > STOLEN_AFTER_MS) return onStolen();
      } catch {
        since = null;
      }
      recover(since);
    }, RETRY_MS);
  }

  function write(sql: string, values: unknown[] = []): Promise<void> {
    const result = queue.then(async () => {
      const client = writer;
      if (!client) throw new UnavailableError('the server lock is not held');
      try {
        await client.query(sql, values);
      } catch (error) {
        // A query that timed out leaves the connection in an unknown state.
        if (error instanceof Error && error.message === 'Query read timeout') lose(client);
        throw error;
      }
    });
    queue = result.catch(() => {});
    return result;
  }

  async function close(): Promise<void> {
    closed = true;
    clearTimeout(retry);
    await writer?.end().catch(() => {});
    writer = null;
    await pool.end();
  }

  try {
    writer = await acquire();
    if (!writer) throw new Error('another server holds this database');
    await migrate(writer);
  } catch (error) {
    await close();
    throw error;
  }

  return {
    query: (sql, values) => pool.query(sql, values),
    write,
    async healthy() {
      if (!writer) return false;
      return pool.query('SELECT 1').then(
        () => true,
        () => false,
      );
    },
    close,
  };
}

/** Applies, in order, the files of `migrations/` this database has not seen; each one all or nothing. */
async function migrate(client: pg.Client): Promise<void> {
  await client.query('CREATE TABLE IF NOT EXISTS migration (name text PRIMARY KEY)');
  const done = new Set((await client.query('SELECT name FROM migration')).rows.map(({ name }) => name));
  const files = (await readdir(MIGRATIONS)).filter((name) => name.endsWith('.sql')).sort();
  for (const name of files) {
    if (done.has(name)) continue;
    const sql = await readFile(new URL(name, MIGRATIONS), 'utf8');
    await client.query('BEGIN');
    await client.query(sql);
    await client.query('INSERT INTO migration (name) VALUES ($1)', [name]);
    await client.query('COMMIT');
    log('info', 'db.migrated', { name });
  }
}
