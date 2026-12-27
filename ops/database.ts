import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deleteAccount } from '../apps/server/src/db/accounts.ts';
import { audit } from '../apps/server/src/db/characters.ts';
import { migrate } from '../apps/server/src/db/migrate.ts';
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

/** The programs of another version write copies that the server may not take back. */
async function requireSameVersion(databaseUrl: string): Promise<void> {
  const program = /\) (\d+)/.exec(await run('pg_dump', ['--version']))?.[1];
  const server = await withDatabase(databaseUrl, async (client) => {
    const { rows } = await client.query<{ major: string }>(
      "SELECT (current_setting('server_version_num')::int / 10000)::text AS major",
    );
    return rows[0]?.major;
  });
  if (program !== server) {
    throw new Refusal(`pg_dump is of version ${program} and the server of ${server}: install the same`);
  }
}

/** One consistent picture of everything, even while the game goes on. */
export async function dump(databaseUrl: string, file: string): Promise<void> {
  await requireSameVersion(databaseUrl);
  await run('pg_dump', ['--format=custom', '--no-owner', '--no-privileges', `--file=${file}`], {
    env: pgEnvironment(databaseUrl),
  });
}

/** Reads it all back, which a file cut short does not survive. */
export async function checkDump(file: string): Promise<void> {
  await run('pg_restore', ['--exit-on-error', '--file=/dev/null', file]);
  const contents = await run('pg_restore', ['--list', file]);
  for (const table of ['character', 'item_stack', 'value_ledger']) {
    if (!contents.includes(` TABLE DATA public ${table} `)) throw new Refusal(`${file} has no ${table}`);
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
  // Through files, only for this user, because it may not fit in memory.
  const folder = await mkdtemp(join(tmpdir(), 'rpg-restore-'));
  const [before, all, after] = ['before.sql', 'all.sql', 'after.sql'].map((name) => join(folder, name)) as [
    string,
    string,
    string,
  ];
  try {
    await writeFile(before, 'DROP SCHEMA public CASCADE;\nCREATE SCHEMA public;\n');
    await run('pg_restore', ['--exit-on-error', '--no-owner', '--no-privileges', `--file=${all}`, file]);
    await writeFile(after, `UPDATE public.server_epoch SET epoch = greatest(epoch, ${epoch}) + 1;\n`);
    const files = [before, all, after].map((path) => `--file=${path}`);
    await run('psql', ['--no-psqlrc', '--quiet', '--single-transaction', '--set=ON_ERROR_STOP=1', ...files], {
      env: pgEnvironment(databaseUrl),
    });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

/** What was decided about people, which going back in time must not undo. */
export interface Decisions {
  /** The time goes along because the number may have been given to someone else after another restore. */
  deleted: Array<{ id: string; created_at: string }>;
  sanctions: Array<
    { provider: string; provider_id: string; kind: string; created_at: string } & Record<
      'expires_at' | 'lifted_at',
      string | null
    >
  >;
}

export async function decisionsIn(databaseUrl: string): Promise<Decisions> {
  return withDatabase(databaseUrl, async (client) => {
    const deleted = await client.query<Decisions['deleted'][number]>(
      "SELECT id, created_at::text FROM account WHERE provider = 'deleted'",
    );
    const sanctions = await client.query<Decisions['sanctions'][number]>(
      `SELECT provider, provider_id, kind, s.created_at::text, expires_at::text, lifted_at::text
       FROM sanction s JOIN account a ON a.id = account_id WHERE provider <> 'deleted'`,
    );
    return { deleted: deleted.rows, sanctions: sanctions.rows };
  });
}

/**
 * Leaves a restored database fit to be opened again: nobody comes in until someone says so, everyone logs
 * in again, and what was decided about people since the copy still holds.
 */
export async function afterRestoring(databaseUrl: string, decisions: Decisions | null): Promise<void> {
  await withDatabase(databaseUrl, async (client) => {
    // A copy from before this version does not have everything that comes next.
    await migrate(client);
    await client.query('BEGIN');
    await client.query("UPDATE switch SET off = true WHERE name = 'entrance'");
    await client.query('UPDATE maintenance SET at = NULL');
    await client.query('DELETE FROM login_session');
    if (decisions) {
      await client.query('DELETE FROM sanction');
      for (const { provider, provider_id, kind, created_at, expires_at, lifted_at } of decisions.sanctions) {
        // Someone from after the copy gets an empty account, or they could come back as somebody new.
        await client.query(
          `WITH theirs AS (
             INSERT INTO account (provider, provider_id) VALUES ($1, $2)
             ON CONFLICT (provider, provider_id) DO UPDATE SET provider = excluded.provider RETURNING id
           )
           INSERT INTO sanction (account_id, kind, created_at, expires_at, lifted_at)
           SELECT id, $3, $4, $5, $6 FROM theirs`,
          [provider, provider_id, kind, created_at, expires_at, lifted_at],
        );
      }
      const { rows } = await client.query<{ provider: string; provider_id: string }>(
        `SELECT provider, provider_id
         FROM account JOIN unnest($1::bigint[], $2::timestamptz[]) AS gone (id, created_at) USING (id, created_at)
         WHERE provider <> 'deleted'`,
        [decisions.deleted.map(({ id }) => id), decisions.deleted.map(({ created_at }) => created_at)],
      );
      const options = { liftSanctions: true, timeZone: process.env.GAME_TIME_ZONE };
      const run = { query: (sql: string, values?: unknown[]) => client.query(sql, values) as never };
      for (const { provider, provider_id: providerId } of rows) {
        await deleteAccount(run, { provider, providerId }, options);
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
