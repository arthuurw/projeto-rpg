import { spawnSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteAccount } from '../../apps/server/src/db/accounts.ts';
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
  await run('npm', ['run', 'build']);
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
    const stop = process.env.RPG_STOP;
    vi.stubEnv('RPG_STOP', stop?.replace(/stop$/, 'kill'));
    await expect(deploy(packaged(SECOND), now)).rejects.toThrow('did not write everyone down');
    expect(await health()).toMatchObject({ status: 'ok', version: FIRST });
    vi.stubEnv('RPG_STOP', stop);
    await deploy(packaged(SECOND), now);
    expect(await health()).toMatchObject({ version: SECOND });
  }, 60_000);

  it('cures a version that fell by itself', async () => {
    await deploy(packaged(FIRST), now);
    await service('kill');
    // Told nobody, and did not wait to: there is nobody there.
    await deploy(packaged(SECOND), { noticeMinutes: 5, untested: true });
    expect(await health()).toMatchObject({ version: SECOND });
  }, 60_000);

  it('does not go on without a copy', async () => {
    await deploy(packaged(FIRST), now);
    vi.stubEnv('BACKUP_UPLOAD', 'false');
    await expect(deploy(packaged(SECOND), now)).rejects.toThrow('BACKUP_RECIPIENT');
    expect(await health()).toMatchObject({ status: 'ok', version: FIRST });
  }, 60_000);

  it('keeps what people did when the new version took over before failing', async () => {
    await deploy(packaged(FIRST), now);
    await someone('Ana');
    const late = '202601060000-fffffff';
    // It works, but never says that it is the version it should be.
    await variant(late, {
      VERSION: 'another',
      'apps/server/migrations/900-good.sql': 'CREATE TABLE extra (id int);',
    });
    const deploying = deploy(packaged(late), now);
    const failed = expect(deploying).rejects.toThrow(`did not answer as ${late}`);
    await vi.waitFor(async () => expect(await health()).toMatchObject({ version: 'another' }), 30_000);
    await someone('Bia');
    await failed;
    expect(await health()).toMatchObject({ status: 'ok', version: FIRST });
    expect(await names()).toEqual(['Ana', 'Bia']);
  }, 120_000);

  it('leaves the first one stopped when it does not work, without touching what there is', async () => {
    const broken = '202601070000-1111111';
    await variant(broken, { 'apps/server/migrations/901-bad.sql': 'SELECT * FROM nothing_like_it;' });
    await expect(deploy(packaged(broken), now)).rejects.toThrow('did not answer as');
    await expect(health()).rejects.toThrow();
    await deploy(packaged(FIRST), now);
    expect(await health()).toMatchObject({ version: FIRST });
  }, 120_000);

  it('picks up after a deploy that was cut short', async () => {
    await expect(recover()).rejects.toThrow('no deploy was cut short');
    await deploy(packaged(FIRST), now);
    await someone('Ana');
    // The machine went down with the game stopped, the notice up and the new version pointed at.
    await sql('UPDATE maintenance SET at = now()');
    await service('stop');
    await writeFile(join(home, '.deploying'), FIRST);
    await run('ln', ['-sfn', 'releases/gone', join(home, 'current')]);
    await expect(deploy(packaged(SECOND), now)).rejects.toThrow('--recover');
    await expect(rollBack()).rejects.toThrow();
    await recover();
    expect(await health()).toMatchObject({ status: 'ok', version: FIRST });
    expect(await sql('SELECT at FROM maintenance')).toEqual([{ at: null }]);
    await deploy(packaged(SECOND), now);
    expect(await names()).toEqual(['Ana']);
  }, 60_000);

  it('picks up after the first one was cut short', async () => {
    const releases = join(home, 'releases');
    await run('tar', ['-xzf', packaged(FIRST), '-C', releases]);
    await run('ln', ['-sfn', `releases/${FIRST}`, join(home, 'current')]);
    await writeFile(join(home, '.deploying'), '');
    await expect(deploy(packaged(FIRST), now)).rejects.toThrow('--recover');
    await recover();
    await deploy(packaged(FIRST), now);
    expect(await health()).toMatchObject({ version: FIRST });
  }, 60_000);

  it('can be given up on while the players are being told', async () => {
    await deploy(packaged(FIRST), now);
    const deploying = deploy(packaged(SECOND), { noticeMinutes: 5, untested: true });
    const refused = expect(deploying).rejects.toThrow('called off');
    await vi.waitFor(async () =>
      expect((await sql<{ at: Date }>('SELECT at FROM maintenance'))[0]?.at).toBeTruthy(),
    );
    process.emit('SIGINT');
    await refused;
    expect(await health()).toMatchObject({ version: FIRST });
    expect(await sql('SELECT at FROM maintenance')).toEqual([{ at: null }]);
    await deploy(packaged(SECOND), now);
  }, 60_000);

  it('takes only what was tried with bots, byte for byte', async () => {
    await expect(deploy(packaged(FIRST), { noticeMinutes: 0 })).rejects.toThrow('was not tried');
    await writeFile(`${packaged(FIRST)}.passed`, 'of something else');
    await expect(deploy(packaged(FIRST), { noticeMinutes: 0 })).rejects.toThrow('was not tried');
    await stage(packaged(FIRST), 0.1, 3);
    await deploy(packaged(FIRST), { noticeMinutes: 0 });
    expect(await health()).toMatchObject({ version: FIRST });
  }, 60_000);

  it('tells the players before stopping', async () => {
    await deploy(packaged(FIRST), now);
    const deploying = deploy(packaged(SECOND), { noticeMinutes: 0.03, untested: true });
    await vi.waitFor(async () =>
      expect((await sql<{ at: Date }>('SELECT at FROM maintenance'))[0]?.at).toBeTruthy(),
    );
    expect(await health()).toMatchObject({ version: FIRST });
    await deploying;
    expect(await sql('SELECT at FROM maintenance')).toEqual([{ at: null }]);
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
    // Programs newer than the server write what it does not understand.
    const old = join(home, 'old');
    await mkdir(old);
    await writeFile(join(old, 'pg_dump'), '#!/bin/sh\necho "pg_dump (PostgreSQL) 18.1"\n', { mode: 0o755 });
    vi.stubEnv('PATH', `${old}:${process.env.PATH}`);
    await expect(backUp('x')).rejects.toThrow('install the same');
    vi.stubEnv('PATH', process.env.PATH?.replace(`${old}:`, ''));
    vi.stubEnv('DATABASE_URL', 'postgres://postgres:wrong@127.0.0.1:1/x');
    await expect(backUp('x')).rejects.toThrow();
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

    // Decided after the copy was made: going back must not undo it.
    await sql(
      `INSERT INTO sanction (account_id, kind) SELECT account_id, 'ban' FROM character WHERE name = 'Ana'`,
    );
    await sql("UPDATE switch SET off = true WHERE name = 'trades'");
    await restore(file, { replace: name });
    expect(await names()).toEqual(['Ana']);
    expect(await sql('SELECT kind FROM sanction')).toEqual([{ kind: 'ban' }]);
    expect(await sql('SELECT FROM login_session')).toEqual([]);
    expect(await sql("SELECT off FROM switch WHERE name = 'entrance'")).toEqual([{ off: true }]);
    const kept = (await readdir(join(home, 'backups'))).find((entry) => entry.includes('before-restore'));
    await restore(join(home, 'backups', kept ?? ''), { replace: name });
    expect(await names()).toEqual(['Ana', 'Bia']);
  }, 60_000);

  it('bring back every letter as it was, and do not erase themselves for being old', async () => {
    await people('Ana');
    // Enough for the output of the programs to come in many pieces.
    await sql(`INSERT INTO chat_message (character_id, x, y, text)
      SELECT 1, 1, 1, 'ação não é maçã ' || n FROM generate_series(1, 60000) AS n`);
    const file = await backUp('x');
    const old = new Date(Date.now() - 15 * 86_400_000);
    await utimes(file, old, old);
    await service('stop');
    await restore(file, { replace: new URL(database.url).pathname.slice(1) });
    expect(await sql("SELECT count(*)::int FROM chat_message WHERE text = 'ação não é maçã ' || id")).toEqual(
      [{ count: 60_000 }],
    );
  }, 60_000);

  it('do not let back in someone banned since, even with an account from after them', async () => {
    await people('Ana');
    const file = await backUp('x');
    const villain = await logIn(url, 'vilao');
    expect((await createCharacter(url, villain, 'Vilao')).status).toBe(201);
    await sql(
      `INSERT INTO sanction (account_id, kind) SELECT account_id, 'ban' FROM character WHERE name = 'Vilao'`,
    );
    await service('stop');
    await restore(file, { replace: new URL(database.url).pathname.slice(1) });
    expect(await names()).toEqual(['Ana']);
    expect(
      await sql('SELECT provider, provider_id, kind FROM sanction JOIN account a ON a.id = account_id'),
    ).toEqual([{ provider: 'github', provider_id: expect.any(String), kind: 'ban' }]);
  }, 60_000);

  it('from before this version are brought up to it', async () => {
    await people('Ana');
    await sql(
      "DROP TABLE daily_stat, switch, maintenance; DELETE FROM migration WHERE name = '007-operation.sql'",
    );
    await sql('ALTER TABLE server_epoch DROP COLUMN stopped_clean');
    const file = await backUp('x');
    await service('kill');
    vi.stubEnv('DATABASE_URL', spare.url);
    await restore(file, {});
    expect(await sql("SELECT off FROM switch WHERE name = 'entrance'", spare.url)).toEqual([{ off: true }]);
  }, 60_000);

  it('can be made to undo what comes next with nothing outside answering', async () => {
    await people('Ana');
    vi.stubEnv('BACKUP_RECIPIENT', 'age1nonsense');
    vi.stubEnv('BACKUP_UPLOAD', 'false');
    await expect(backUp('x')).rejects.toThrow();
    const file = await backUp('y', { urgent: true });
    expect((await stat(file)).size).toBeGreaterThan(0);
    await expect(stat(join(home, 'backups/last-success'))).rejects.toThrow();
  }, 60_000);

  it('do not bring back someone who left', async () => {
    await people('Ana', 'Bia');
    const file = await backUp('x');
    await withDatabase(database.url, (client) =>
      deleteAccount({ query: (text, values) => client.query(text, values) as never }, { name: 'Ana' }),
    );
    await service('stop');
    await restore(file, { replace: new URL(database.url).pathname.slice(1) });
    expect(await names()).toEqual(['Jogador#1', 'Bia']);
    expect(await sql("SELECT FROM account WHERE provider = 'deleted'")).toHaveLength(1);
  }, 60_000);

  it('restore as the owner of the database, without being the master of the server', async () => {
    await people('Ana');
    const file = await backUp('x');
    const role = `rpg_owner_${process.pid}`;
    const { pathname } = new URL(spare.url);
    await sql(`CREATE ROLE ${role} LOGIN PASSWORD 'x'; ALTER DATABASE ${pathname.slice(1)} OWNER TO ${role}`);
    try {
      const owned = new URL(spare.url);
      owned.username = role;
      owned.password = 'x';
      vi.stubEnv('DATABASE_URL', owned.href);
      await restore(file, {});
      await backUp('y');
      expect(await sql('SELECT name FROM character', spare.url)).toEqual([{ name: 'Ana' }]);
    } finally {
      vi.stubEnv('DATABASE_URL', database.url);
      await spare.drop();
      await sql(`DROP ROLE ${role}`);
    }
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

    // Never used to rehearse, and with something in it: it could be anybody's.
    vi.stubEnv('DATABASE_URL', '');
    await expect(rehearse()).rejects.toThrow('never used to rehearse');
    vi.stubEnv('DATABASE_URL', database.url);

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
