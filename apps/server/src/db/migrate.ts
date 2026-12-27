import { readdir, readFile } from 'node:fs/promises';
import type { ClientBase } from 'pg';

const FOLDER = new URL('../../migrations/', import.meta.url);

/** Brings the database up to this version of the code, one transaction per file. Returns what it applied. */
export async function migrate(client: ClientBase, folder: URL = FOLDER): Promise<string[]> {
  await client.query('CREATE TABLE IF NOT EXISTS migration (name text PRIMARY KEY)');
  const { rows } = await client.query<{ name: string }>('SELECT name FROM migration');
  const done = new Set(rows.map(({ name }) => name));
  const pending = (await readdir(folder))
    .filter((name) => /^\d{3}-[\w-]+\.sql$/.test(name) && !done.has(name))
    .sort();
  for (const name of pending) {
    const sql = await readFile(new URL(name, folder), 'utf8');
    await client.query('BEGIN');
    // What changes a whole table may take longer than anything done while playing.
    await client.query('SET LOCAL statement_timeout = 0');
    try {
      await client.query(sql);
      await client.query('INSERT INTO migration (name) VALUES ($1)', [name]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw new Error(`migration ${name} failed: ${error instanceof Error ? error.message : error}`, {
        cause: error,
      });
    }
  }
  return pending;
}
