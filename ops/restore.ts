/**
 * Puts a copy in the database. With the game stopped.
 *
 *   node ops/restore.ts <file.dump | file.dump.age --identity key.txt> [--replace <name of the database>]
 *
 * A database with anything in it is only replaced when its name is repeated, and after a copy of it is
 * made: going back in time erases what everyone has done since.
 */
import { rm } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { backUp } from './backup.ts';
import { checkDump, load, requireAudit, tableCount } from './database.ts';
import { databaseName, isMain, main, Refusal, run, say, setting, withDatabase } from './lib.ts';

export async function restore(file: string, { identity, replace }: { identity?: string; replace?: string }) {
  const databaseUrl = setting('DATABASE_URL');
  const name = databaseName(databaseUrl);
  const readable = file.endsWith('.age') ? await decrypt(file, identity) : file;
  try {
    await checkDump(readable);
    if ((await tableCount(databaseUrl)) > 0) {
      if (replace !== name) {
        throw new Refusal(`${name} is not empty; to erase what it has, repeat its name: --replace ${name}`);
      }
      await requireStopped(databaseUrl);
      say(`what ${name} had is in ${await backUp('before-restore')}`);
    }
    await load(databaseUrl, readable);
  } finally {
    if (readable !== file) await rm(readable, { force: true });
  }
  await requireAudit(databaseUrl);
  say(`restored ${file} to ${name}, and the ledger matches`);
}

async function decrypt(file: string, identity: string | undefined): Promise<string> {
  if (!identity) throw new Refusal(`${file} is encrypted: say where the key is with --identity`);
  const readable = file.replace(/\.age$/, `.${process.pid}`);
  await run('age', ['--decrypt', '--identity', identity, '--output', readable, file]);
  return readable;
}

/** The server would go on writing what it remembers over what was restored. */
async function requireStopped(databaseUrl: string): Promise<void> {
  const { rowCount } = await withDatabase(databaseUrl, (client) =>
    client.query(
      "SELECT FROM pg_stat_activity WHERE datname = current_database() AND application_name = 'rpg-writer'",
    ),
  );
  if (rowCount) throw new Refusal('the game is running on this database; stop it first');
}

if (isMain(import.meta.url)) {
  await main(async () => {
    const { values, positionals } = parseArgs({
      options: { identity: { type: 'string' }, replace: { type: 'string' } },
      allowPositionals: true,
    });
    const [file, ...extra] = positionals;
    if (!file || extra.length > 0) throw new Refusal('say which file to restore');
    await restore(file, values);
  });
}
