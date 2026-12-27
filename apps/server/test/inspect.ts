import pg from 'pg';
import { createTestDatabase } from '../../../tools/test-database.ts';

export interface InspectedDatabase {
  readonly url: string;
  query<R extends pg.QueryResultRow>(sql: string, values?: unknown[]): Promise<R[]>;
  /** Cuts every connection of the game's writer, as a crash of the database would. */
  killWriter(): Promise<number>;
  drop(): Promise<void>;
}

/** A database of its own to look into while something else uses it. */
export async function inspect(url?: string): Promise<InspectedDatabase> {
  const own = url ? null : await createTestDatabase();
  const address = url ?? own?.url ?? '';
  const pool = new pg.Pool({ connectionString: address, max: 3 });
  pool.on('error', () => {});
  return {
    url: address,
    query: async (sql, values) => (await pool.query(sql, values)).rows,
    async killWriter() {
      const { rowCount } = await pool.query(
        "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND application_name = 'rpg-writer'",
      );
      return rowCount ?? 0;
    },
    async drop() {
      await pool.end();
      await own?.drop();
    },
  };
}
