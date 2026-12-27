/**
 * Puts a version in operation, or leaves the one that was there.
 *
 *   node ops/deploy.ts <rpg-version.tar.gz> [--notice 5] [--untested]
 *   node ops/deploy.ts --rollback      back to the version before this one
 *   node ops/deploy.ts --recover       after a deploy that was cut short
 *
 * RPG_HOME, RPG_STOP, RPG_START, HEALTH_URL, DATABASE_URL, BACKUP_DIR. `--notice` is how many minutes
 * before stopping the players are told. The package has to have passed `ops/stage.ts`.
 */
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { backUp } from './backup.ts';
import { epochOf, load, migrations, stoppedCleanly, withoutServer } from './database.ts';
import { isMain, main, Refusal, say, setting, sleep, withDatabase, withLock } from './lib.ts';
import { digestOf, passFor, Releases } from './releases.ts';
import { startService, stopService, waitForVersion } from './service.ts';

interface DeployOptions {
  noticeMinutes?: number;
  /** Accepts a package that was not tried with bots. */
  untested?: boolean;
}

/** Written while a deploy is under way, with the version to go back to. */
const markerIn = (home: string) => join(home, '.deploying');

export async function deploy(file: string, { noticeMinutes = 5, untested = false }: DeployOptions = {}) {
  const releases = new Releases(setting('RPG_HOME'));
  const databaseUrl = setting('DATABASE_URL');
  // Known to be there before anything is touched.
  for (const name of ['RPG_STOP', 'RPG_START', 'HEALTH_URL', 'BACKUP_DIR']) setting(name);
  if (!untested) await requirePass(file);

  await withLock(releases.home, async () => {
    const marker = markerIn(releases.home);
    if (await readFile(marker, 'utf8').catch(() => null)) {
      throw new Refusal('another deploy was cut short; run it with --recover first');
    }
    const version = await releases.unpack(file);
    const before = await releases.pointedBy('current');
    if (version === before) throw new Refusal(`${version} is already in operation`);
    ignoreHangUp();
    await writeFile(marker, before ?? '');
    try {
      if (before) await replace(releases, databaseUrl, { before, version, noticeMinutes });
      else await startFirst(releases, version);
    } finally {
      await rm(marker, { force: true });
    }
    await releases.forgetOld();
    say(`${version} is in operation`);
  });
}

/** With nothing to go back to, one that does not work is left stopped, with whatever the database has. */
async function startFirst(releases: Releases, version: string): Promise<void> {
  await releases.point('current', version);
  try {
    await startService();
    await waitForVersion(version);
  } catch (error) {
    await stopService().catch(() => {});
    await rm(join(releases.home, 'current'), { force: true });
    throw error;
  }
}

async function replace(
  releases: Releases,
  databaseUrl: string,
  { before, version, noticeMinutes }: { before: string; version: string; noticeMinutes: number },
): Promise<void> {
  let copy: string;
  let applied: string[];
  let epoch: number;
  try {
    await giveNotice(databaseUrl, noticeMinutes);
    say(`stopping ${before}`);
    await stopService();
    if (!(await stoppedCleanly(databaseUrl))) {
      throw new Refusal(`${before} did not write everyone down when it stopped`);
    }
    await callOff(databaseUrl);
    copy = await backUp(`before-${version}`);
    applied = await migrations(databaseUrl);
    epoch = await epochOf(databaseUrl);
  } catch (error) {
    await callOff(databaseUrl);
    await bringBack(before);
    throw error;
  }

  say(`starting ${version}`);
  await releases.point('current', version);
  try {
    await startService();
    await waitForVersion(version);
  } catch (error) {
    say(`${version} did not work, going back to ${before}`);
    await stopService().catch(() => {});
    await undoMigrations(databaseUrl, { copy, applied, epoch });
    await releases.point('current', before);
    await bringBack(before);
    throw error;
  }
  await releases.point('previous', before);
}

/**
 * Only when the new version gave up in the middle of its migrations: it never took over, so nobody has
 * played since the copy. Once it did, what people have done is worth more, and what the migrations added
 * does not get in the way of the version before.
 */
async function undoMigrations(
  databaseUrl: string,
  { copy, applied, epoch }: { copy: string; applied: string[]; epoch: number },
): Promise<void> {
  const changed = (await migrations(databaseUrl)).length !== applied.length;
  if (!changed || (await epochOf(databaseUrl)) !== epoch) return;
  await withoutServer(databaseUrl, () => load(databaseUrl, copy));
  say(`the database is as it was in ${copy}`);
}

async function bringBack(version: string): Promise<void> {
  await startService();
  await waitForVersion(version);
  say(`${version} is back in operation`);
}

async function requirePass(file: string): Promise<void> {
  const pass = await readFile(passFor(file), 'utf8').catch(() => null);
  if (pass?.trim() !== (await digestOf(file))) {
    throw new Refusal(`${file} was not tried: run ops/stage.ts on it, or accept the risk with --untested`);
  }
}

/** Closing the terminal half way through must not leave the game stopped. */
function ignoreHangUp(): void {
  for (const signal of ['SIGHUP', 'SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => say('in the middle of a deploy: it goes on to the end'));
  }
}

/** Tells the players, and waits until it is time. */
async function giveNotice(databaseUrl: string, minutes: number): Promise<void> {
  if (minutes === 0) return;
  await withDatabase(databaseUrl, (client) =>
    client.query("UPDATE maintenance SET at = now() + $1::double precision * interval '1 minute'", [minutes]),
  );
  say(`players told: stopping in ${minutes} min`);
  await sleep(minutes * 60_000);
}

async function callOff(databaseUrl: string): Promise<void> {
  await withDatabase(databaseUrl, (client) => client.query('UPDATE maintenance SET at = NULL'));
}

/** Back to the version before this one, on the database as it is: changes to it only ever add. */
export async function rollBack(): Promise<void> {
  const releases = new Releases(setting('RPG_HOME'));
  await withLock(releases.home, async () => {
    const [current, previous] = [await releases.pointedBy('current'), await releases.pointedBy('previous')];
    if (!current || !previous) throw new Refusal('there is no version to go back to');
    ignoreHangUp();
    say(`stopping ${current}`);
    await stopService();
    await releases.point('current', previous);
    await releases.point('previous', current);
    await bringBack(previous);
  });
}

/** Puts the game back on its feet after a deploy that was cut short, whatever it was doing. */
export async function recover(): Promise<void> {
  const releases = new Releases(setting('RPG_HOME'));
  const databaseUrl = setting('DATABASE_URL');
  await withLock(releases.home, async () => {
    const marker = markerIn(releases.home);
    const before = await readFile(marker, 'utf8').catch(() => null);
    if (before === null) throw new Refusal('no deploy was cut short');
    ignoreHangUp();
    await stopService().catch(() => {});
    if (before) {
      await callOff(databaseUrl);
      await releases.point('current', before);
      await bringBack(before);
    } else await rm(join(releases.home, 'current'), { force: true });
    await rm(marker, { force: true });
  });
}

if (isMain(import.meta.url)) {
  await main(async () => {
    const { values, positionals } = parseArgs({
      options: {
        notice: { type: 'string', default: '5' },
        untested: { type: 'boolean', default: false },
        rollback: { type: 'boolean', default: false },
        recover: { type: 'boolean', default: false },
      },
      allowPositionals: true,
    });
    const noticeMinutes = Number(values.notice);
    const [file] = positionals;
    const asked = [file, values.rollback, values.recover].filter(Boolean).length;
    if (asked !== 1 || positionals.length > 1 || !(noticeMinutes >= 0)) {
      throw new Refusal(
        'usage: node ops/deploy.ts <file> [--notice 5] [--untested] | --rollback | --recover',
      );
    }
    if (file) await deploy(file, { noticeMinutes, untested: values.untested });
    else await (values.rollback ? rollBack() : recover());
  });
}
