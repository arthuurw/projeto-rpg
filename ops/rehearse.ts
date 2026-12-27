/**
 * Restores the last copy somewhere else, starts the game on it and checks that all is there. Every month.
 *
 *   node ops/rehearse.ts [<file.dump.age> --identity key.txt]
 *
 * Without a file, the last copy made on this machine. With one, whatever was sent away: it is the only way
 * to know that the key kept somewhere else opens it.
 *
 * BACKUP_DIR; REHEARSAL_DATABASE_URL, a database used only for this, erased at the end.
 */
import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { checkDump, load, requireAudit, tableCount } from './database.ts';
import { databaseName, isMain, main, Refusal, ROOT, say, setting, withDatabase } from './lib.ts';
import { decrypt } from './restore.ts';
import { withServer } from './service.ts';

export async function rehearse(given?: string, identity?: string): Promise<void> {
  const spare = setting('REHEARSAL_DATABASE_URL');
  const { DATABASE_URL: real } = process.env;
  if (real && databaseName(real) === databaseName(spare)) {
    throw new Refusal('REHEARSAL_DATABASE_URL has the same name as the database of the game');
  }
  // Its own mark, because everything in the database is about to be erased.
  await withDatabase(spare, async (client) => {
    const { rows } = await client.query("SELECT to_regnamespace('rpg_rehearsal') IS NOT NULL AS ours");
    if (rows[0]?.ours) return;
    if ((await tableCount(spare)) > 0) {
      throw new Refusal(`${databaseName(spare)} has something in it, and was never used to rehearse`);
    }
    await client.query('CREATE SCHEMA rpg_rehearsal');
  });
  const file = given ?? (await lastCopy());
  const copy = file.endsWith('.age') ? await decrypt(file, identity) : file;
  try {
    await checkDump(copy);
    await load(spare, copy);
    await requireAudit(spare);
    await withServer(ROOT, spare, async (url) => {
      const response = await fetch(`${url}/health`);
      if (response.status !== 200) throw new Refusal(`the game is not well on the copy: ${response.status}`);
    });
    // What the server did on starting has to add up as well.
    await requireAudit(spare);
  } finally {
    if (copy !== file) await rm(copy, { force: true });
    await withDatabase(spare, (client) => client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public'));
  }
  say(`rehearsed: ${file} restores, the ledger matches and the game starts on it`);
}

async function lastCopy(): Promise<string> {
  const folder = setting('BACKUP_DIR');
  const names = (await readdir(folder)).filter((name) => name.endsWith('.dump')).sort();
  const last = names.at(-1);
  if (!last) throw new Refusal(`there is no backup in ${folder}`);
  return join(folder, last);
}

if (isMain(import.meta.url)) {
  await main(async () => {
    const { values, positionals } = parseArgs({
      options: { identity: { type: 'string' } },
      allowPositionals: true,
    });
    await rehearse(positionals[0], values.identity);
  });
}
