/**
 * Restores the last copy somewhere else, starts the game on it and checks that all is there. Every month.
 *
 *   node ops/rehearse.ts
 *
 * BACKUP_DIR; REHEARSAL_DATABASE_URL, a database used only for this, erased at the end.
 */
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { checkDump, load, requireAudit } from './database.ts';
import { databaseName, isMain, main, Refusal, ROOT, say, setting, withDatabase } from './lib.ts';
import { withServer } from './service.ts';

export async function rehearse(): Promise<void> {
  const spare = setting('REHEARSAL_DATABASE_URL');
  const { DATABASE_URL: real } = process.env;
  if (real && databaseName(real) === databaseName(spare)) {
    throw new Refusal('REHEARSAL_DATABASE_URL has the same name as the database of the game');
  }
  const folder = setting('BACKUP_DIR');
  const file = (await readdir(folder))
    .filter((name) => name.endsWith('.dump'))
    .sort()
    .at(-1);
  if (!file) throw new Refusal(`there is no backup in ${folder}`);
  const copy = join(folder, file);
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
    await withDatabase(spare, (client) => client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public'));
  }
  say(`rehearsed: ${file} restores, the ledger matches and the game starts on it`);
}

if (isMain(import.meta.url)) await main(rehearse);
