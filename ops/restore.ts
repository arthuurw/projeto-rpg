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
import {
  afterRestoring,
  checkDump,
  type Decisions,
  decisionsIn,
  load,
  requireAudit,
  tableCount,
  withoutServer,
} from './database.ts';
import { databaseName, isMain, main, Refusal, run, say, setting } from './lib.ts';

export async function restore(file: string, { identity, replace }: { identity?: string; replace?: string }) {
  const databaseUrl = setting('DATABASE_URL');
  const name = databaseName(databaseUrl);
  const readable = file.endsWith('.age') ? await decrypt(file, identity) : file;
  try {
    await checkDump(readable);
    const isEmpty = (await tableCount(databaseUrl)) === 0;
    if (!isEmpty && replace !== name) {
      throw new Refusal(`${name} is not empty; to erase what it has, repeat its name: --replace ${name}`);
    }
    await withoutServer(databaseUrl, async () => {
      let decisions: Decisions | null = null;
      if (!isEmpty) {
        say(`what ${name} had is in ${await backUp('before-restore', { urgent: true })}`);
        decisions = await decisionsIn(databaseUrl);
      }
      await load(databaseUrl, readable);
      await afterRestoring(databaseUrl, decisions);
    });
    if (isEmpty) say('accounts deleted and sanctions given after this copy was made have to be repeated');
  } finally {
    if (readable !== file) await rm(readable, { force: true });
  }
  await requireAudit(databaseUrl);
  say(`restored ${file} to ${name}, and the ledger matches`);
  say('nobody can come in yet; when it is time: npm run operator -- open entrance');
}

export async function decrypt(file: string, identity: string | undefined): Promise<string> {
  if (!identity) throw new Refusal(`${file} is encrypted: say where the key is with --identity`);
  process.umask(0o077);
  const readable = file.replace(/\.age$/, `.${process.pid}`);
  await run('age', ['--decrypt', '--identity', identity, '--output', readable, file]);
  return readable;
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
