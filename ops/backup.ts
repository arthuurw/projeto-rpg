/**
 * Copies the database, checks that the copy can be read back and sends it away.
 *
 *   node ops/backup.ts
 *
 * DATABASE_URL, BACKUP_DIR; BACKUP_RECIPIENT, an `age` public key; BACKUP_UPLOAD, a line that sends the
 * file named by $FILE somewhere else, such as `rclone copy $FILE remote:rpg`; BACKUP_PRUNE, one that
 * erases there what is older than 14 days, such as `rclone delete --min-age 14d remote:rpg`.
 */
import { chmod, mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { checkDump, dump } from './database.ts';
import { isMain, main, Refusal, run, runLine, say, setting } from './lib.ts';

export const KEEP_DAYS = 14;
/** Holds the time of the last copy that left this machine; the server looks at it, and complains if it is old. */
export const LAST_SUCCESS = 'last-success';

/**
 * Returns the readable copy, which stays on this machine; only the encrypted one leaves it. An `urgent` one
 * is made to be able to undo what comes next: it does not depend on anything outside, nor erases others,
 * since one of them may be about to be used.
 */
export async function backUp(label: string, { urgent = false } = {}): Promise<string> {
  const { BACKUP_RECIPIENT: recipient, BACKUP_UPLOAD: upload } = process.env;
  if (upload && !recipient) {
    throw new Refusal('BACKUP_UPLOAD without BACKUP_RECIPIENT would send personal data in the open');
  }
  const folder = setting('BACKUP_DIR');
  // The copies are only for whoever makes them; the game has to be able to read when the last one was.
  process.umask(0o077);
  await mkdir(folder, { recursive: true });
  await chmod(folder, 0o711);
  const file = join(folder, `${new Date().toISOString().replace(/[:.]/g, '-')}-${label}.dump`);
  try {
    await dump(setting('DATABASE_URL'), file);
    await checkDump(file);
  } catch (error) {
    await rm(file, { force: true });
    throw error;
  }
  let sent = false;
  try {
    if (recipient) await run('age', ['--recipient', recipient, '--output', `${file}.age`, file]);
    if (upload) {
      await runLine(upload, { FILE: `${file}.age` });
      sent = true;
      await writeFile(join(folder, LAST_SUCCESS), new Date().toISOString());
      await chmod(join(folder, LAST_SUCCESS), 0o644);
    }
  } catch (error) {
    if (!urgent) throw error;
    say(`the copy could not be sent, and goes on only on this machine: ${(error as Error).message}`);
  }
  say(`backup: ${file}${sent ? ', sent' : ', only on this machine'}`);
  if (urgent) return file;
  await forgetOld(folder);
  if (sent && process.env.BACKUP_PRUNE) await runLine(process.env.BACKUP_PRUNE);
  return file;
}

/** Only after a new one is good, so that there is always one. */
async function forgetOld(folder: string): Promise<void> {
  for (const name of await readdir(folder)) {
    if (!/\.dump(\.age)?$/.test(name)) continue;
    const { mtimeMs } = await stat(join(folder, name));
    if (Date.now() - mtimeMs > KEEP_DAYS * 86_400_000) await rm(join(folder, name));
  }
}

if (isMain(import.meta.url)) await main(async () => void (await backUp('scheduled')));
