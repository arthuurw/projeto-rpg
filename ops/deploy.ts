/**
 * Puts a version in operation, or leaves the one that was there.
 *
 *   node ops/deploy.ts <rpg-version.tar.gz> [--notice 5]
 *
 * RPG_HOME, RPG_STOP, RPG_START, HEALTH_URL, DATABASE_URL, BACKUP_DIR. `--notice` is how many minutes
 * before stopping the players are told.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { backUp } from './backup.ts';
import { load, migrations, stoppedCleanly, tableCount } from './database.ts';
import { isMain, main, Refusal, say, setting, sleep, withDatabase, withLock } from './lib.ts';
import { Releases } from './releases.ts';
import { startService, stopService, waitForVersion } from './service.ts';

export async function deploy(file: string, noticeMinutes: number): Promise<void> {
  const releases = new Releases(setting('RPG_HOME'));
  const databaseUrl = setting('DATABASE_URL');
  // Known to be there before anything is touched.
  for (const name of ['RPG_STOP', 'RPG_START', 'HEALTH_URL', 'BACKUP_DIR']) setting(name);

  await withLock(releases.home, async () => {
    const version = await releases.unpack(file);
    const before = await releases.pointedBy('current');
    if (version === before) throw new Refusal(`${version} is already in operation`);
    // Closing the terminal half way through must not leave the game stopped.
    process.on('SIGHUP', () => {});

    if (before) await giveNotice(databaseUrl, noticeMinutes);
    let copy: string | null = null;
    let applied: string[] = [];
    try {
      if (before) {
        say(`stopping ${before}`);
        await stopService();
        if (!(await stoppedCleanly(databaseUrl))) {
          throw new Refusal(`${before} did not write everyone down when it stopped`);
        }
      }
      if ((await tableCount(databaseUrl)) > 0) {
        copy = await backUp(`before-${version}`);
        applied = await migrations(databaseUrl);
      }
    } catch (error) {
      if (before) await bringBack(before);
      throw error;
    } finally {
      await callOff(databaseUrl);
    }

    say(`starting ${version}`);
    await releases.point('current', version);
    try {
      await startService();
      await waitForVersion(version);
    } catch (error) {
      if (!before) throw error;
      say(`${version} did not work, going back to ${before}`);
      await stopService().catch(() => {});
      const now = await migrations(databaseUrl);
      if (copy && now.length !== applied.length) {
        await load(databaseUrl, copy);
        say(`the database is as it was in ${copy}`);
      }
      await releases.point('current', before);
      await bringBack(before);
      throw error;
    }
    if (before) await releases.point('previous', before);
    await releases.forgetOld();
    say(`${version} is in operation`);
  });

  async function bringBack(version: string): Promise<void> {
    await startService();
    await waitForVersion(version);
    say(`${version} is back in operation`);
  }
}

/** Tells the players, and waits until it is time. */
async function giveNotice(databaseUrl: string, minutes: number): Promise<void> {
  if (minutes === 0) return;
  await withDatabase(databaseUrl, (client) =>
    client.query("UPDATE maintenance SET at = now() + $1 * interval '1 minute'", [minutes]),
  );
  say(`players told: stopping in ${minutes} min`);
  await sleep(minutes * 60_000);
}

async function callOff(databaseUrl: string): Promise<void> {
  await withDatabase(databaseUrl, async (client) => {
    const { rows } = await client.query("SELECT to_regclass('public.maintenance') IS NOT NULL AS there");
    if (rows[0]?.there) await client.query('UPDATE maintenance SET at = NULL');
  });
}

/** Back to the version before this one, on the database as it is: changes to it only ever add. */
export async function rollBack(): Promise<void> {
  const releases = new Releases(setting('RPG_HOME'));
  await withLock(releases.home, async () => {
    const [current, previous] = [await releases.pointedBy('current'), await releases.pointedBy('previous')];
    if (!current || !previous) throw new Refusal('there is no version to go back to');
    await readFile(join(releases.folder(previous), 'VERSION'), 'utf8');
    process.on('SIGHUP', () => {});
    say(`stopping ${current}`);
    await stopService();
    await backUp(`before-rollback-of-${current}`);
    await releases.point('current', previous);
    await releases.point('previous', current);
    await startService();
    await waitForVersion(previous);
    say(`${previous} is in operation again`);
  });
}

if (isMain(import.meta.url)) {
  await main(async () => {
    const { values, positionals } = parseArgs({
      options: { notice: { type: 'string', default: '5' }, rollback: { type: 'boolean', default: false } },
      allowPositionals: true,
    });
    const minutes = Number(values.notice);
    const [file, ...extra] = positionals;
    if (extra.length > 0 || !(minutes >= 0) || (values.rollback ? file : !file)) {
      throw new Refusal('usage: node ops/deploy.ts <file> [--notice <minutes>] | --rollback');
    }
    if (file) await deploy(file, minutes);
    else await rollBack();
  });
}
