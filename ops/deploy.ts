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
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { backUp } from './backup.ts';
import { epochOf, load, migrations, stoppedCleanly, withoutServer } from './database.ts';
import { isMain, main, Refusal, say, setting, withDatabase, withLock } from './lib.ts';
import { digestOf, passFor, Releases } from './releases.ts';
import { answersAs, startService, stopService, waitForVersion } from './service.ts';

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
    if ((await readFile(marker, 'utf8').catch(() => null)) !== null) {
      throw new Refusal('another deploy was cut short; run it with --recover first');
    }
    const version = await releases.unpack(file);
    const before = await releases.pointedBy('current');
    if (version === before) throw new Refusal(`${version} is already in operation`);
    // Closing the terminal does not stop it.
    process.on('SIGHUP', () => {});
    await writeFile(marker, before ?? '');
    // Taken away only when the game is known to be as it should: the new version, or the one before.
    const settle = () => rm(marker, { force: true });
    if (before) await replace(releases, databaseUrl, { before, version, noticeMinutes, settle });
    else await startFirst(releases, version, settle);
    await settle();
    await releases.forgetOld();
    say(`${version} is in operation`);
  });
}

/** With nothing to go back to, one that does not work is left stopped, with whatever the database has. */
async function startFirst(releases: Releases, version: string, settle: () => Promise<void>): Promise<void> {
  ignoreSignals();
  await releases.point('current', version);
  try {
    await startService();
    await waitForVersion(version);
  } catch (error) {
    await stopService().catch(() => {});
    await rm(join(releases.home, 'current'), { force: true });
    await settle();
    throw error;
  }
}

interface Replacement {
  before: string;
  version: string;
  noticeMinutes: number;
  settle: () => Promise<void>;
}

async function replace(
  releases: Releases,
  databaseUrl: string,
  { before, version, noticeMinutes, settle }: Replacement,
): Promise<void> {
  // One that is failing has nobody to tell and may have nothing left to write: it must not hold back its cure.
  const wasWell = await answersAs(before);
  if (wasWell) {
    try {
      await giveNotice(databaseUrl, noticeMinutes);
    } catch (error) {
      await callOff(databaseUrl).catch(() => {});
      await settle();
      throw error;
    }
  } else say(`${before} is not well: going on without telling anybody`);
  ignoreSignals();

  let state: Undo;
  try {
    say(`stopping ${before}`);
    await stopService();
    if (wasWell && !(await stoppedCleanly(databaseUrl))) {
      throw new Refusal(`${before} did not write everyone down when it stopped`);
    }
    await callOff(databaseUrl);
    state = {
      copy: await backUp(`before-${version}`, { urgent: true }),
      applied: (await migrations(databaseUrl)).length,
      epoch: await epochOf(databaseUrl),
    };
  } catch (error) {
    await callOff(databaseUrl).catch(() => {});
    await bringBack(before, wasWell);
    await settle();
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
    await undoMigrations(databaseUrl, state);
    await releases.point('current', before);
    await bringBack(before, wasWell);
    await settle();
    throw error;
  }
  await releases.point('previous', before);
}

interface Undo {
  copy: string;
  /** How many migrations the database had. */
  applied: number;
  epoch: number;
}

/**
 * Only when the new version gave up in the middle of its migrations: it never took over, so nobody has
 * played since the copy. Once it did, what people have done is worth more, and what the migrations added
 * does not get in the way of the version before.
 */
async function undoMigrations(databaseUrl: string, { copy, applied, epoch }: Undo): Promise<void> {
  const changed = (await migrations(databaseUrl)).length !== applied;
  if (!changed || (await epochOf(databaseUrl)) !== epoch) return;
  await withoutServer(databaseUrl, () => load(databaseUrl, copy));
  say(`the database is as it was in ${copy}`);
}

async function bringBack(version: string, wasWell = true): Promise<void> {
  await startService();
  if (!wasWell) return say(`${version} was started again, and is as it was`);
  await waitForVersion(version);
  say(`${version} is back in operation`);
}

async function requirePass(file: string): Promise<void> {
  const pass = await readFile(passFor(file), 'utf8').catch(() => null);
  if (pass?.trim() !== (await digestOf(file))) {
    throw new Refusal(`${file} was not tried: run ops/stage.ts on it, or accept the risk with --untested`);
  }
}

/** From here on, stopping half way would leave the game stopped. */
function ignoreSignals(): void {
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => say('in the middle of a deploy: it goes on to the end'));
  }
}

/** Tells the players, and waits until it is time. Until then there is still time to give up. */
async function giveNotice(databaseUrl: string, minutes: number): Promise<void> {
  if (minutes === 0) return;
  await withDatabase(databaseUrl, (client) =>
    client.query("UPDATE maintenance SET at = now() + $1::double precision * interval '1 minute'", [minutes]),
  );
  say(`players told: stopping in ${minutes} min; Ctrl+C calls it off`);
  const controller = new AbortController();
  const giveUp = () => controller.abort();
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, giveUp);
  try {
    await sleep(minutes * 60_000, undefined, { signal: controller.signal });
  } catch {
    throw new Refusal('called off; the game goes on as it was');
  } finally {
    for (const signal of ['SIGINT', 'SIGTERM'] as const) process.off(signal, giveUp);
  }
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
    if ((await readFile(markerIn(releases.home), 'utf8').catch(() => null)) !== null) {
      throw new Refusal('a deploy was cut short; run it with --recover first');
    }
    process.on('SIGHUP', () => {});
    ignoreSignals();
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
    process.on('SIGHUP', () => {});
    ignoreSignals();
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
