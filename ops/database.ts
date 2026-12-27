import { audit } from '../apps/server/src/db/characters.ts';
import { databaseName, pgEnvironment, Refusal, run, withDatabase } from './lib.ts';

export async function tableCount(databaseUrl: string): Promise<number> {
  return withDatabase(databaseUrl, async (client) => {
    const { rowCount } = await client.query("SELECT FROM pg_tables WHERE schemaname = 'public'");
    return rowCount ?? 0;
  });
}

export async function migrations(databaseUrl: string): Promise<string[]> {
  return withDatabase(databaseUrl, async (client) => {
    const { rows: found } = await client.query("SELECT to_regclass('public.migration') IS NOT NULL AS there");
    if (!found[0]?.there) return [];
    const { rows } = await client.query<{ name: string }>('SELECT name FROM migration ORDER BY name');
    return rows.map(({ name }) => name);
  });
}

/** Whether the last server to operate wrote everyone down before it stopped. */
export async function stoppedCleanly(databaseUrl: string): Promise<boolean> {
  return withDatabase(databaseUrl, async (client) => {
    const { rows } = await client.query<{ clean: boolean }>(
      'SELECT stopped_clean AS clean FROM server_epoch',
    );
    return rows[0]?.clean ?? false;
  });
}

/** One consistent picture of everything, even while the game goes on. */
export async function dump(databaseUrl: string, file: string): Promise<void> {
  await run('pg_dump', ['--format=custom', '--no-owner', '--no-privileges', `--file=${file}`], {
    env: pgEnvironment(databaseUrl),
  });
}

/** Reads it all back, which a file cut short does not survive. */
export async function checkDump(file: string): Promise<void> {
  const sql = await run('pg_restore', ['--exit-on-error', '--file=-', file]);
  for (const table of ['character', 'item_stack', 'value_ledger']) {
    if (!sql.includes(`COPY public.${table} (`)) throw new Refusal(`${file} has no ${table}`);
  }
}

/**
 * Puts what a file holds in place of everything the database has, in one transaction: either all of it is
 * there at the end, or nothing has changed.
 */
export async function load(databaseUrl: string, file: string): Promise<void> {
  const sql = await run('pg_restore', ['--exit-on-error', '--no-owner', '--no-privileges', '--file=-', file]);
  await run('psql', ['--no-psqlrc', '--quiet', '--single-transaction', '--set=ON_ERROR_STOP=1', '--file=-'], {
    env: pgEnvironment(databaseUrl),
    input: `DROP SCHEMA public CASCADE;\nCREATE SCHEMA public;\n${sql}`,
  });
}

export async function requireAudit(databaseUrl: string): Promise<void> {
  const differences = await withDatabase(databaseUrl, (client) => audit(client));
  if (differences.length > 0) {
    throw new Refusal(
      `the ledger of ${databaseName(databaseUrl)} does not match in ${differences.length} places`,
    );
  }
}
