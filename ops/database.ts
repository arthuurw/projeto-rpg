import { deleteAccount } from '../apps/server/src/db/accounts.ts';
import { audit } from '../apps/server/src/db/characters.ts';
import { LOCK_KEY } from '../apps/server/src/db/writer.ts';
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

/** Grows each time a server takes over; one that has not grown means that nobody has played since. */
export async function epochOf(databaseUrl: string): Promise<number> {
  return withDatabase(databaseUrl, async (client) => {
    const { rows } = await client.query<{ epoch: string }>('SELECT epoch FROM server_epoch');
    return Number(rows[0]?.epoch ?? 0);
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
    if (!new RegExp(`^COPY public\\."?${table}"? \\(`, 'm').test(sql))
      throw new Refusal(`${file} has no ${table}`);
  }
}

/**
 * Does something that no server may see half done, holding the lock that makes one the only server in
 * operation (AD-016). Refuses while there is one.
 */
export async function withoutServer<T>(databaseUrl: string, work: () => Promise<T>): Promise<T> {
  return withDatabase(databaseUrl, async (client) => {
    const { rows } = await client.query<{ locked: boolean }>('SELECT pg_try_advisory_lock($1) AS locked', [
      LOCK_KEY,
    ]);
    if (!rows[0]?.locked) throw new Refusal('the game is running on this database; stop it first');
    return work();
  });
}

/**
 * Puts what a file holds in place of everything the database has, in one transaction: either all of it is
 * there at the end, or nothing has changed. A server that was away meanwhile will know that what it
 * remembers is no longer worth writing.
 */
export async function load(databaseUrl: string, file: string): Promise<void> {
  const epoch = (await tableCount(databaseUrl)) > 0 ? await epochOf(databaseUrl) : 0;
  const sql = await run('pg_restore', ['--exit-on-error', '--no-owner', '--no-privileges', '--file=-', file]);
  await run('psql', ['--no-psqlrc', '--quiet', '--single-transaction', '--set=ON_ERROR_STOP=1', '--file=-'], {
    env: pgEnvironment(databaseUrl),
    input: `DROP SCHEMA public CASCADE;\nCREATE SCHEMA public;\n${sql}\nUPDATE public.server_epoch SET epoch = greatest(epoch, ${epoch}) + 1;`,
  });
}

/** What was decided about people, which going back in time must not undo. */
export interface Decisions {
  deleted: string[];
  sanctions: Array<Record<'account_id' | 'kind' | 'created_at' | 'expires_at' | 'lifted_at', string | null>>;
}

export async function decisionsIn(databaseUrl: string): Promise<Decisions> {
  return withDatabase(databaseUrl, async (client) => {
    const deleted = await client.query<{ id: string }>("SELECT id FROM account WHERE provider = 'deleted'");
    const sanctions = await client.query<Decisions['sanctions'][number]>(
      `SELECT account_id::text, kind, created_at::text, expires_at::text, lifted_at::text FROM sanction`,
    );
    return { deleted: deleted.rows.map(({ id }) => id), sanctions: sanctions.rows };
  });
}

/**
 * Leaves a restored database fit to be opened again: nobody comes in until someone says so, everyone logs
 * in again, and what was decided about people since the copy still holds.
 */
export async function afterRestoring(databaseUrl: string, decisions: Decisions | null): Promise<void> {
  await withDatabase(databaseUrl, async (client) => {
    await client.query('BEGIN');
    await client.query("UPDATE switch SET off = true WHERE name = 'entrance'");
    await client.query('UPDATE maintenance SET at = NULL');
    await client.query('DELETE FROM login_session');
    if (decisions) {
      await client.query('DELETE FROM sanction');
      for (const { account_id, kind, created_at, expires_at, lifted_at } of decisions.sanctions) {
        await client.query(
          `INSERT INTO sanction (account_id, kind, created_at, expires_at, lifted_at)
           SELECT id, $2, $3, $4, $5 FROM account WHERE id = $1`,
          [account_id, kind, created_at, expires_at, lifted_at],
        );
      }
      const { rows } = await client.query<{ provider: string; provider_id: string }>(
        "SELECT provider, provider_id FROM account WHERE id = ANY($1::bigint[]) AND provider <> 'deleted'",
        [decisions.deleted],
      );
      const run = { query: (sql: string, values?: unknown[]) => client.query(sql, values) as never };
      for (const { provider, provider_id: providerId } of rows) {
        await deleteAccount(run, { provider, providerId }, { liftSanctions: true });
      }
    }
    await client.query('COMMIT');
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
