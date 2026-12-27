import { spawnSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type FakeProvider, startFakeProvider } from '../../tools/fake-provider.ts';
import { type Account, createCharacter, logIn } from '../../tools/player.ts';
import { createTestDatabase, type TestDatabase } from '../../tools/test-database.ts';
import { backUp } from '../backup.ts';
import { migrations } from '../database.ts';
import { deploy, recover, rollBack } from '../deploy.ts';
import { ROOT, run, withDatabase, withLock } from '../lib.ts';
import { assemble } from '../package.ts';
import { rehearse } from '../rehearse.ts';
import { restore } from '../restore.ts';
import { stage } from '../stage.ts';

/** Without waiting, and without having been tried with bots. */
const now = { noticeMinutes: 0, untested: true };
const FIRST = '202601010000-aaaaaaa';
const SECOND = '202601020000-bbbbbbb';
let packages: string;
let home: string;
let database: TestDatabase;
let spare: TestDatabase;
let provider: FakeProvider;
let url: string;

beforeAll(async () => {
  packages = await mkdtemp(join(tmpdir(), 'rpg-ops-packages-'));
  await assemble(FIRST, packages);
  await variant(SECOND);
}, 120_000);
afterAll(() => rm(packages, { recursive: true, force: true }));

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  home = await mkdtemp(join(tmpdir(), 'rpg-ops-home-'));
  await mkdir(join(home, 'releases'));
  [database, spare, provider] = await Promise.all([
    createTestDatabase(),
    createTestDatabase(),
    startFakeProvider(),
  ]);
  const port = await freePort();
  url = `http://127.0.0.1:${port}`;
  const service = `"${process.execPath}" "${join(ROOT, 'ops/test/service.ts')}"`;
  for (const [name, value] of Object.entries({
    ...provider.env,
    RPG_HOME: home,
    RPG_START: `${service} start`,
    RPG_STOP: `${service} stop`,
    HEALTH_URL: `${url}/health`,
    PORT: String(port),
    INVITES: '*',
    DATABASE_URL: database.url,
    REHEARSAL_DATABASE_URL: spare.url,
    BACKUP_DIR: join(home, 'backups'),
    BACKUP_RECIPIENT: '',
    BACKUP_UPLOAD: '',
  }))
    vi.stubEnv(name, value);
});
afterEach(async () => {
  await service('stop');
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await provider.close();
  await Promise.all([database.drop(), spare.drop()]);
  await rm(home, { recursive: true, force: true });
});

const service = (order: string) => run(process.execPath, [join(ROOT, 'ops/test/service.ts'), order]);
const packaged = (version: string) => join(packages, `rpg-${version}.tar.gz`);
const health = async () =>
  (await (await fetch(`${url}/health`)).json()) as { status: string; version: string };
const sql = <R extends object>(text: string, on = database.url) =>
  withDatabase(on, async (client) => (await client.query(text)).rows as R[]);
const names = async () =>
  (await sql<{ name: string }>('SELECT name FROM character ORDER BY id')).map(({ name }) => name);

async function someone(name: string): Promise<Account> {
  const account = await logIn(url);
  expect((await createCharacter(url, account, name)).status).toBe(201);
  return account;
}

function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });
}

/** The first version with something different in it, under another name. */
async function variant(version: string, files: Record<string, string> = {}): Promise<void> {
  const folder = await mkdtemp(join(tmpdir(), 'rpg-ops-variant-'));
  await run('tar', ['-xzf', packaged(FIRST), '-C', folder]);
  const root = join(folder, version);
  await run('mv', [join(folder, FIRST), root]);
  for (const [path, text] of Object.entries({ VERSION: version, ...files }))
    await writeFile(join(root, path), text);
  await run('tar', ['-czf', packaged(version), '-C', folder, version]);
  await rm(folder, { recursive: true, force: true });
}

describe('putting a version in operation', () => {
  it('starts the first, replaces it with a copy made on the way, and goes back', async () => {
    await deploy(packaged(FIRST), now);
    expect(await health()).toMatchObject({ status: 'ok', version: FIRST });
    await someone('Ana');
    await deploy(packaged(SECOND), now);
    expect(await health()).toMatchObject({ status: 'ok', version: SECOND });
    expect(await names()).toEqual(['Ana']);
    expect(
      (await readdir(join(home, 'backups'))).some((name) => name.endsWith(`before-${SECOND}.dump`)),
    ).toBe(true);
    await expect(deploy(packaged(SECOND), now)).rejects.toThrow('already in operation');

    await someone('Bia');
    await rollBack();
    expect(await health()).toMatchObject({ status: 'ok', version: FIRST });
    expect(await names()).toEqual(['Ana', 'Bia']);
    await rollBack();
    expect(await health()).toMatchObject({ version: SECOND });
  }, 60_000);

  it('leaves the one that was there when the new one does not start', async () => {
    await deploy(packaged(FIRST), now);
    await someone('Ana');
    const broken = '202601030000-ccccccc';
    await variant(broken, { 'apps/server/src/main.ts': 'throw new Error("broken")' });
    vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true, advanceTimeDelta: 200 });
    try {
      await expect(deploy(packaged(broken), now)).rejects.toThrow(`did not answer as ${broken}`);
    } finally {
      vi.useRealTimers();
    }
    expect(await health()).toMatchObject({ status: 'ok', version: FIRST });
    expect(await names()).toEqual(['Ana']);
  }, 90_000);

  it('puts the database back as well when a migration fails half way through several', async () => {
    await deploy(packaged(FIRST), now);
    await someone('Ana');
    const before = await migrations(database.url);
    const broken = '202601040000-ddddddd';
    await variant(broken, {
      'apps/server/migrations/900-good.sql':
        "UPDATE character SET name = 'Mudada'; CREATE TABLE extra (id int);",
      'apps/server/migrations/901-bad.sql': 'SELECT * FROM nothing_like_it;',
    });
    await expect(deploy(packaged(broken), now)).rejects.toThrow(`did not answer as ${broken}`);
    expect(await health()).toMatchObject({ status: 'ok', version: FIRST });
    expect(await names()).toEqual(['Ana']);
    expect(await migrations(database.url)).toEqual(before);
    expect(await sql("SELECT to_regclass('public.extra') AS extra")).toEqual([{ extra: null }]);
  }, 120_000);

  it('does not go on when the version in operation did not write everyone down', async () => {
    await deploy(packaged(FIRST), now);
    await service('kill');
    await expect(deploy(packaged(SECOND), now)).rejects.toThrow('did not write everyone down');
    expect(await health()).toMatchObject({ status: 'ok', version: FIRST });
    // It has stopped well since, so now it can.
    await deploy(packaged(SECOND), now);
    expect(await health()).toMatchObject({ version: SECOND });
  }, 60_000);

  it('does not go on without a copy', async () => {
    await deploy(packaged(FIRST), now);
    vi.stubEnv('BACKUP_UPLOAD', 'false');
    await expect(deploy(packaged(SECOND), now)).rejects.toThrow('BACKUP_RECIPIENT');
    expect(await health()).toMatchObject({ status: 'ok', version: FIRST });
  }, 60_000);

  it('takes one command at a time, and is not held by one that died', async () => {
    await withLock(home, async () => {
      await expect(deploy(packaged(FIRST), now)).rejects.toThrow('another command');
    });
    await mkdir(join(home, '.operating'));
    await writeFile(join(home, '.operating/pid'), '999999999');
    await deploy(packaged(FIRST), now);
    expect(await health()).toMatchObject({ version: FIRST });
  }, 60_000);

  it('refuses a file that is not a version', async () => {
    const file = join(home, 'x.tar.gz');
    await run('tar', ['-czf', file, '-C', ROOT, 'LICENSE']);
    await expect(deploy(file, now)).rejects.toThrow('was not made by');
  });
});

describe('copies of the database', () => {
  const people = async (...all: string[]) => {
    await deploy(packaged(FIRST), now);
    for (const name of all) await someone(name);
  };

  it('are private, checked, sent only encrypted, and kept for 14 days', async () => {
    await people('Ana');
    const keys = spawnSync('age-keygen', [], { encoding: 'utf8' });
    const recipient = /public key: (\S+)/.exec(keys.stdout + keys.stderr)?.[1] ?? '';
    const away = join(home, 'away');
    await mkdir(away);
    vi.stubEnv('BACKUP_UPLOAD', `cp "$FILE" "${away}"`);
    await expect(backUp('x')).rejects.toThrow('in the open');
    vi.stubEnv('BACKUP_RECIPIENT', recipient);
    const file = await backUp('x');
    expect((await stat(file)).mode & 0o077).toBe(0);
    const [sent] = await readdir(away);
    expect(sent).toMatch(/\.dump\.age$/);
    expect(await readFile(join(away, sent ?? ''), 'latin1')).not.toContain('PGDMP');
    expect(Date.now() - Date.parse(await readFile(join(home, 'backups/last-success'), 'utf8'))).toBeLessThan(
      60_000,
    );

    const old = new Date(Date.now() - 15 * 86_400_000);
    await utimes(file, old, old);
    await backUp('y');
    expect((await readdir(join(home, 'backups'))).filter((name) => name.endsWith('-x.dump'))).toEqual([]);

    const identity = join(home, 'key.txt');
    await writeFile(identity, keys.stdout);
    await service('stop');
    await expect(restore(join(away, sent ?? ''), {})).rejects.toThrow('--identity');
    vi.stubEnv('DATABASE_URL', spare.url);
    await restore(join(away, sent ?? ''), { identity });
    expect(await sql('SELECT name FROM character', spare.url)).toEqual([{ name: 'Ana' }]);
  }, 60_000);

  it('do not count when they fail', async () => {
    await people();
    vi.stubEnv('DATABASE_URL', 'postgres://postgres:wrong@127.0.0.1:1/x');
    await expect(backUp('x')).rejects.toThrow('pg_dump');
    expect(await readdir(join(home, 'backups'))).toEqual([]);
  }, 30_000);

  it('replace what is there only when told to by name, with the game stopped, and after another copy', async () => {
    await people('Ana');
    const file = await backUp('x');
    await someone('Bia');
    const name = new URL(database.url).pathname.slice(1);
    await expect(restore(file, {})).rejects.toThrow(`--replace ${name}`);
    await expect(restore(file, { replace: 'other' })).rejects.toThrow(`--replace ${name}`);
    await expect(restore(file, { replace: name })).rejects.toThrow('the game is running');
    await service('stop');
    const cut = join(home, 'cut.dump');
    await writeFile(cut, (await readFile(file)).subarray(0, 5000));
    await expect(restore(cut, { replace: name })).rejects.toThrow();
    expect(await names()).toEqual(['Ana', 'Bia']);

    await restore(file, { replace: name });
    expect(await names()).toEqual(['Ana']);
    const kept = (await readdir(join(home, 'backups'))).find((entry) => entry.includes('before-restore'));
    await restore(join(home, 'backups', kept ?? ''), { replace: name });
    expect(await names()).toEqual(['Ana', 'Bia']);
  }, 60_000);

  it('are rehearsed on a database of their own, which ends empty', async () => {
    await expect(rehearse()).rejects.toThrow();
    await people('Ana');
    await backUp('x');
    await rehearse();
    expect(await sql("SELECT FROM pg_tables WHERE schemaname = 'public'", spare.url)).toEqual([]);
    expect(await names()).toEqual(['Ana']);
    vi.stubEnv('REHEARSAL_DATABASE_URL', database.url);
    await expect(rehearse()).rejects.toThrow('same name');

    // One that does not add up has to be found now, not on the day it is needed.
    vi.stubEnv('REHEARSAL_DATABASE_URL', spare.url);
    await sql("UPDATE item_stack SET quantity = 999 WHERE item = 'coin'");
    await backUp('z');
    await expect(rehearse()).rejects.toThrow('does not match');
  }, 60_000);
});

it('tries a packaged version with bots before anyone plays it', async () => {
  await stage(packaged(FIRST), 0.1, 3);
  const slow = '202601050000-eeeeeee';
  await variant(slow, { 'apps/server/src/main.ts': 'throw new Error("broken")' });
  await expect(stage(packaged(slow), 0.1, 3)).rejects.toThrow('did not pass');
}, 60_000);

it('packages nothing that is not committed', async () => {
  const { stdout } = spawnSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' });
  if (!stdout) await writeFile(join(ROOT, 'not-committed.tmp'), 'x');
  try {
    const { status, stderr } = spawnSync(process.execPath, ['ops/package.ts', '--out', home], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    expect([status, stderr]).toEqual([1, expect.stringContaining('not committed')]);
  } finally {
    await rm(join(ROOT, 'not-committed.tmp'), { force: true });
  }
  await chmod(home, 0o700);
});
