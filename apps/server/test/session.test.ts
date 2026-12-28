import { spawn } from 'node:child_process';
import { createServer as createHttpServer } from 'node:http';
import { type AddressInfo, connect as connectTcp, createServer, type Socket } from 'node:net';
import { fileURLToPath } from 'node:url';
import type { ServerMessage } from '@rpg/protocol';
import pg from 'pg';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCharacter, logIn } from '../../../tools/player.ts';
import { startServer } from '../../../tools/server-process.ts';
import { readConfig } from '../src/config.ts';
import { deleteAccount } from '../src/db/accounts.ts';
import { createAttempts, identify } from '../src/oauth.ts';
import { createGameServer } from '../src/server.ts';
import { hello, newPlayer, open, play, startWorld, type World } from './harness.ts';

let world: World;
let clients: pg.Client[] = [];
afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(clients.map((client) => client.end()));
  clients = [];
  await world?.dispose();
});

async function database(url = world.database.url): Promise<pg.Client> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  clients.push(client);
  return client;
}

const rows = async (sql: string) => (await (await database()).query(sql)).rows;

const manual = { redirect: 'manual' } as const;
const cookieFrom = (response: Response, name: string) =>
  response.headers.getSetCookie().find((cookie) => cookie.startsWith(`${name}=`)) ?? '';

/** Goes to the provider and stops just before coming back. */
async function startLogin(user?: string) {
  const start = await fetch(`${world.url}/auth/github`, manual);
  const state = cookieFrom(start, 'oauth_state').split(';', 1)[0] ?? '';
  const toProvider = new URL(start.headers.get('location') ?? '');
  const authorize = await fetch(toProvider, {
    ...manual,
    headers: user ? { cookie: `fake_user=${user}` } : {},
  });
  return { state, toProvider, back: authorize.headers.get('location') ?? '' };
}

const finish = (back: string, cookie: string) => fetch(back, { ...manual, headers: { cookie } });

const welcomeOf = (messages: ServerMessage[]) => {
  const first = messages[0];
  if (first?.type !== 'welcome') throw new Error('no welcome');
  const self = first.entities.find(({ id }) => id === first.self);
  if (!self) throw new Error('no self');
  return self;
};

const walkTo = (x: number, y: number) =>
  JSON.stringify({ type: 'intent', seq: 1, action: 'walk', target: { x, y } });

/** Where the player's own character last went; monsters in sight walk too. */
function lastStepOf(messages: ServerMessage[]) {
  const [welcome] = messages;
  const self = welcome?.type === 'welcome' ? welcome.self : '';
  const moves = messages.flatMap((m) => (m.type === 'tick' ? m.move : []));
  return moves
    .filter(({ id }) => id === self)
    .at(-1)
    ?.steps.at(-1);
}

describe('login', () => {
  it('sends a PKCE challenge and a state tied to the browser', async () => {
    world = await startWorld();
    const { toProvider, state } = await startLogin();
    expect(toProvider.searchParams.get('code_challenge_method')).toBe('S256');
    expect(toProvider.searchParams.get('code_challenge')).toMatch(/^[\w-]{43}$/);
    expect(state).toBe(`oauth_state=${toProvider.searchParams.get('state')}`);
  });

  it.each([
    ['without the cookie of this browser', () => ''],
    ['with the cookie of another browser', async () => (await startLogin()).state],
  ])('creates no session %s', async (_name, cookie) => {
    world = await startWorld();
    const { back } = await startLogin();
    const response = await finish(back, await cookie());
    expect(response.headers.get('location')).toBe('/?login=failed');
    expect(cookieFrom(response, 'session')).toBe('');
    expect(await rows('SELECT * FROM login_session')).toEqual([]);
  });

  it('takes each state once', async () => {
    world = await startWorld();
    const { back, state } = await startLogin();
    expect((await finish(back, state)).headers.get('location')).toBe('/');
    expect((await finish(back, state)).headers.get('location')).toBe('/?login=failed');
  });

  it('forgets a state after 10 minutes', () => {
    let time = 0;
    const attempts = createAttempts(() => time);
    const first = attempts.start('github').state;
    const second = attempts.start('github').state;
    time = 10 * 60_000 - 1;
    expect(attempts.take(first)).not.toBeNull();
    time = 10 * 60_000;
    expect(attempts.take(second)).toBeNull();
  });

  it('keeps of an account only who it is, and of a session only a digest', async () => {
    world = await startWorld();
    const { state, back } = await startLogin('ana');
    const response = await finish(back, state);
    const session = cookieFrom(response, 'session');
    expect(session).toContain('HttpOnly');
    expect(session).toContain('SameSite=Lax');
    expect(session).toContain('Max-Age=2592000');
    const token = session.split(';', 1)[0]?.slice('session='.length) ?? '';
    expect(token.length).toBeGreaterThan(30);
    const stored = JSON.stringify([
      await rows('SELECT provider, provider_id FROM account'),
      await rows('SELECT * FROM login_session'),
    ]);
    expect(stored).toContain('"provider_id":"ana"');
    expect(stored).not.toContain(token);
    expect(stored).not.toContain('fake-token');
  });

  it.each([
    ['refuses', 'deny', 'denied'],
    ['fails', 'broken', 'failed'],
  ])('comes back to the page when the provider %s', async (_name, how, reason) => {
    world = await startWorld();
    const { state, back } = await startLogin(how === 'deny' ? 'deny' : 'ana');
    const url = new URL(back);
    if (how === 'broken') url.searchParams.set('code', 'wrong');
    expect((await finish(url.href, state)).headers.get('location')).toBe(`/?login=${reason}`);
    expect(await rows('SELECT * FROM account')).toEqual([]);
  });

  it('lets only invited accounts be created, and keeps letting them in', async () => {
    world = await startWorld({ INVITES: 'github:ana, discord:bia' });
    await logIn(world.url, 'ana');
    await logIn(world.url, 'bia', 'discord');
    await expect(logIn(world.url, 'bia')).rejects.toThrow('/?login=closed');
    await world.restart({ INVITES: '' });
    await logIn(world.url, 'ana');
    await expect(logIn(world.url, 'eva')).rejects.toThrow('/?login=closed');
    expect(await rows('SELECT * FROM account')).toHaveLength(2);
  });

  it('knows who is logged in while the provider is down', async () => {
    world = await startWorld();
    const account = await newPlayer(world.url, 'Ana');
    await world.provider.close();
    const me = await fetch(`${world.url}/me`, { headers: { cookie: account.cookie } });
    expect(await me.json()).toEqual({ character: { name: 'Ana' } });
    (await play(world.url, account)).socket.close();
  });

  it('logs no token, secret or code', async () => {
    world = await startWorld();
    const written: string[] = [];
    const spy = vi.spyOn(process.stdout, 'write').mockImplementation((text) => {
      written.push(String(text));
      return true;
    });
    try {
      const { state, back } = await startLogin('ana');
      const response = await finish(back, state);
      const token = cookieFrom(response, 'session').split(/[=;]/)[1] ?? 'none';
      const output = written.join('');
      expect(output).toContain('auth.logged_in');
      for (const secret of [
        token,
        new URL(back).searchParams.get('code') ?? 'none',
        'fake-secret',
        'fake-token',
      ]) {
        expect(output).not.toContain(secret);
      }
    } finally {
      spy.mockRestore();
    }
  });
});

describe('characters', () => {
  it('asks for a name, refuses a bad one and a second character', async () => {
    world = await startWorld();
    const account = await logIn(world.url);
    const me = () => fetch(`${world.url}/me`, { headers: { cookie: account.cookie } }).then((r) => r.json());
    expect(await me()).toEqual({ character: null });
    const bad = await createCharacter(world.url, account, 'Jo');
    expect([bad.status, await bad.json()]).toEqual([400, { error: 'invalid_name' }]);
    expect((await createCharacter(world.url, account, 'Caralho 2')).status).toBe(400);
    expect((await createCharacter(world.url, account, 'João 2')).status).toBe(201);
    const second = await createCharacter(world.url, account, 'Outro');
    expect([second.status, await second.json()]).toEqual([409, { error: 'has_character' }]);
    expect(await me()).toEqual({ character: { name: 'João 2' } });
  });

  it('keeps the looks that were chosen, refuses the ones that do not exist, and lets nobody be without', async () => {
    world = await startWorld();
    const looks = { body: 'regular_b', hair: 'buns_red', skin: 'tone_3' };
    const account = await logIn(world.url);
    for (const wrong of [
      { ...looks, hair: 'buns_green' },
      { ...looks, wings: 'two' },
      { body: 'regular_b', skin: 'tone_3' },
      { ...looks, skin: 3 },
      [looks],
      'regular_b',
      7,
    ]) {
      const refused = await createCharacter(world.url, account, 'Ana', wrong);
      expect([wrong, refused.status, await refused.json()]).toEqual([
        wrong,
        400,
        { error: 'invalid_appearance' },
      ]);
    }
    expect((await createCharacter(world.url, account, 'Ana', looks)).status).toBe(201);

    // From a page opened before there was a choice.
    const other = await logIn(world.url);
    expect((await createCharacter(world.url, other, 'Bia')).status).toBe(201);
    const [, bia] = [await play(world.url, account), await play(world.url, other)];
    const seen = () => {
      const [welcome] = bia.messages;
      return welcome?.type === 'welcome' ? welcome.entities : [];
    };
    const lookOf = (name: string) => seen().find((one) => one.kind === 'player' && one.name === name);
    expect(lookOf('Ana')).toMatchObject({ look: { appearance: looks } });
    expect(lookOf('Bia')).toMatchObject({ look: { appearance: null } });

    // An option from a version ahead of this one: it is not shown, and it is not lost either.
    const client = new pg.Client(world.database.url);
    await client.connect();
    const third = await newPlayer(world.url, 'Cora');
    await client.query(`UPDATE character SET appearance = '{"body":"giant"}' WHERE name = 'Cora'`);
    const cora = await play(world.url, third);
    expect(cora.messages[0]).toMatchObject({
      entities: expect.arrayContaining([
        expect.objectContaining({ name: 'Cora', look: expect.objectContaining({ appearance: null }) }),
      ]),
    });
    cora.socket.close();
    await vi.waitFor(
      async () => {
        const { rows } = await client.query(
          "SELECT appearance, x IS NOT NULL AS saved FROM character WHERE name = 'Cora'",
        );
        expect(rows).toEqual([{ appearance: { body: 'giant' }, saved: true }]);
      },
      { timeout: 10_000 },
    );
    await client.end();
  });

  it('gives a name to one person only, whatever the case and accents', async () => {
    world = await startWorld();
    const [a, b, c] = await Promise.all([logIn(world.url), logIn(world.url), logIn(world.url)]);
    const both = await Promise.all([
      createCharacter(world.url, a, 'Bruna'),
      createCharacter(world.url, b, 'bruna'),
    ]);
    expect(both.map(({ status }) => status).sort()).toEqual([201, 409]);
    await createCharacter(world.url, c, 'ana');
    const taken = await createCharacter(world.url, await logIn(world.url), 'Ána');
    expect([taken.status, await taken.json()]).toEqual([409, { error: 'name_taken' }]);
  });
});

describe('doors', () => {
  it('refuses other sites on POST and on the socket, and the socket without a login', async () => {
    world = await startWorld();
    const account = await newPlayer(world.url);
    for (const path of ['/characters', '/auth/logout']) {
      const response = await fetch(`${world.url}${path}`, {
        method: 'POST',
        headers: { cookie: account.cookie, origin: 'https://evil.example' },
        body: '{"name":"Eva"}',
      });
      expect(response.status).toBe(403);
    }
    await expect(open(world.url, account.cookie, 'https://evil.example').opened).rejects.toThrow('403');
    await expect(open(world.url, '').opened).rejects.toThrow('401');
    await expect(open(world.url, 'session=made-up').opened).rejects.toThrow('401');
  });

  it('limits login requests by address', async () => {
    world = await startWorld({ AUTH_REQUESTS_PER_MINUTE: '3' });
    const statuses = [];
    for (let i = 0; i < 4; i++) statuses.push((await fetch(`${world.url}/auth/github`, manual)).status);
    expect(statuses).toEqual([302, 302, 302, 429]);
    const logout = await fetch(`${world.url}/auth/logout`, {
      method: 'POST',
      headers: { origin: world.url },
    });
    expect(logout.status).toBe(429);
  });

  it('limits open connections by address, and frees the place when one closes', async () => {
    world = await startWorld({ MAX_CONNECTIONS_PER_ADDRESS: '2' });
    const account = await newPlayer(world.url);
    const [first, second] = [open(world.url, account.cookie), open(world.url, account.cookie)];
    await Promise.all([first.opened, second.opened]);
    await expect(open(world.url, account.cookie).opened).rejects.toThrow('429');
    second.socket.close();
    await second.closed;
    await vi.waitFor(async () => {
      const third = open(world.url, account.cookie);
      await third.opened;
      third.socket.close();
    });
  });

  it('marks the cookie for HTTPS only, under a name other sites cannot set, behind a proxy', async () => {
    world = await startWorld({ PUBLIC_URL: 'https://game.example', AUTH_REQUESTS_PER_MINUTE: '1' });
    const through = (address: string) =>
      new Promise<string>((resolve) => {
        // `fetch` does not let a test choose the Host header.
        const socket = connectTcp(world.port, '127.0.0.1');
        let answer = '';
        socket.on('data', (chunk) => {
          answer += chunk;
        });
        socket.on('end', () => resolve(answer));
        socket.write(
          `GET /auth/github HTTP/1.1\r\nHost: game.example\r\nX-Forwarded-For: 9.9.9.9, ${address}\r\nConnection: close\r\n\r\n`,
        );
      });
    const answer = await through('1.1.1.1');
    expect(answer).toContain('302');
    expect(answer).toContain('Secure');
    expect(answer).toContain(encodeURIComponent('https://game.example/auth/github/callback'));
    expect(await through('1.1.1.1')).toContain('429');
    expect(await through('2.2.2.2')).toContain('302');
  });

  it.each(['http://game.example', 'http://192.168.0.10:3000', 'ftp://localhost'])(
    'does not start with PUBLIC_URL %s',
    (url) => {
      expect(() => readConfig({ DATABASE_URL: 'postgres://x', PUBLIC_URL: url })).toThrow('PUBLIC_URL');
    },
  );
});

describe('leaving and coming back', () => {
  /** Walks to the tile and leaves from it. */
  async function walkAndLeave(account: { cookie: string }, x: number, y: number) {
    const client = await play(world.url, account);
    client.socket.send(walkTo(x, y));
    await vi.waitFor(
      () => {
        expect(lastStepOf(client.messages)).toEqual([x, y]);
      },
      { timeout: 8000, interval: 100 },
    );
    client.socket.terminate();
    await client.closed;
  }

  it('puts the character where it was, also after the server restarts', async () => {
    world = await startWorld();
    const account = await newPlayer(world.url);
    await walkAndLeave(account, 41, 49);
    const again = await play(world.url, account);
    expect(welcomeOf(again.messages)).toMatchObject({ x: 41, y: 49 });
    again.socket.close();
    await world.restart();
    expect(welcomeOf((await play(world.url, account)).messages)).toMatchObject({ x: 41, y: 49 });
    const sessions = await rows('SELECT ended_at FROM play_session ORDER BY started_at');
    expect(sessions.slice(0, 2).every(({ ended_at }) => ended_at !== null)).toBe(true);
  }, 20_000);

  it('uses the spawn when the map no longer lets anyone stand there', async () => {
    world = await startWorld();
    const account = await newPlayer(world.url);
    // A tile inside the sea, as one a newer map would have closed.
    await (await database()).query('UPDATE character SET x = 0, y = 0');
    const self = welcomeOf((await play(world.url, account)).messages);
    expect([self.x, self.y]).not.toEqual([0, 0]);
  });

  it('keeps ticking while the database is stuck, and hands over the newest state', async () => {
    world = await startWorld();
    const account = await newPlayer(world.url);
    const blocker = await database();
    await walkAndLeave(account, 41, 49);
    await vi.waitFor(async () => expect(await rows('SELECT x FROM character')).toEqual([{ x: 41 }]));
    const witness = await play(world.url, await newPlayer(world.url));
    await blocker.query('BEGIN');
    // Positions can be read but not written, as with a database that stopped answering writes.
    await blocker.query('LOCK TABLE character IN EXCLUSIVE MODE');
    await walkAndLeave(account, 43, 49);
    const seen = witness.messages.length;
    await vi.waitFor(() => expect(witness.messages.length).toBeGreaterThan(seen + 3), { timeout: 5000 });
    const again = await play(world.url, account);
    expect(welcomeOf(again.messages)).toMatchObject({ x: 43, y: 49 });
    await blocker.query('COMMIT');
    again.socket.close();
    await vi.waitFor(async () =>
      expect((await rows('SELECT x FROM character ORDER BY id'))[0]).toEqual({ x: 43 }),
    );
  }, 25_000);

  it('lets go of a character somebody else wrote, instead of writing over it', async () => {
    world = await startWorld();
    const account = await newPlayer(world.url);
    const client = await play(world.url, account);
    await (await database()).query('UPDATE character SET x = 41, y = 49, version = 100');
    client.socket.close();
    await client.closed;
    await vi.waitFor(async () => {
      const again = await play(world.url, account);
      expect(welcomeOf(again.messages)).toMatchObject({ x: 41, y: 49 });
    });
    expect(await rows('SELECT x, version FROM character')).toEqual([{ x: 41, version: '100' }]);
  });

  it('lets only one server at a time use a database', async () => {
    world = await startWorld();
    await expect(createGameServer(readConfig(world.env), { lockWaitMs: 300 }).start()).rejects.toThrow(
      'another server',
    );
  });

  it('stops writing when it loses the lock, and takes it again', async () => {
    world = await startWorld();
    const account = await newPlayer(world.url);
    await walkAndLeave(account, 41, 49);
    // Taking the lock back is a matter of milliseconds, too short to be seen from outside. Somebody next in
    // line for it keeps the server without it for as long as the test needs.
    const admin = await database();
    const rival = await database();
    const lock =
      "FROM pg_locks WHERE locktype = 'advisory' AND database = (SELECT oid FROM pg_database WHERE datname = current_database())";
    const { rows: held } = await admin.query(`SELECT pid, objid::bigint AS key ${lock} AND granted`);
    expect(held).toHaveLength(1);
    const taken = rival.query('SELECT pg_advisory_lock($1)', [held[0].key]);
    await vi.waitFor(async () =>
      expect((await admin.query(`SELECT ${lock} AND NOT granted`)).rowCount).toBe(1),
    );
    await admin.query('SELECT pg_terminate_backend($1)', [held[0].pid]);
    await taken;

    const health = async () => (await fetch(`${world.url}/health`)).status;
    await vi.waitFor(async () => expect(await health()).toBe(503), { timeout: 2000, interval: 20 });
    await rival.query('SELECT pg_advisory_unlock($1)', [held[0].key]);
    await vi.waitFor(async () => expect(await health()).toBe(200), { timeout: 5000 });
    expect(welcomeOf((await play(world.url, account)).messages)).toMatchObject({ x: 41, y: 49 });
  }, 20_000);

  it('answers 503 when the database is gone', async () => {
    world = await startWorld();
    const account = await newPlayer(world.url);
    await world.database.drop();
    const me = await fetch(`${world.url}/me`, { headers: { cookie: account.cookie } });
    expect(me.status).toBe(503);
    expect((await fetch(`${world.url}/health`)).status).toBe(503);
    await expect(open(world.url, account.cookie).opened).rejects.toThrow('503');
  });

  it('saves every 30 s, so that a crash loses no more than that', async () => {
    world = await startWorld();
    const account = await newPlayer(world.url);
    await world.server.stop();
    const env = { ...world.env, PORT: '0' };
    const server = await startServer({ env });
    const client = await play(server.url, account);
    client.socket.send(walkTo(41, 49));
    await new Promise((resolve) => setTimeout(resolve, 33_000));
    await server.kill();
    const restarted = await startServer({ env });
    try {
      expect(await rows('SELECT x, y FROM character')).toEqual([{ x: 41, y: 49 }]);
      const [session] = await rows('SELECT started_at, ended_at FROM play_session');
      expect(session.ended_at.getTime() - session.started_at.getTime()).toBeGreaterThan(28_000);
    } finally {
      await restarted.stop();
    }
  }, 60_000);

  it('writes everyone down before stopping on SIGTERM', async () => {
    world = await startWorld();
    const account = await newPlayer(world.url);
    await world.server.stop();
    const server = await startServer({ env: { ...world.env, PORT: '0' } });
    await play(server.url, account);
    await server.stop();
    const [row] = await rows('SELECT x, version FROM character');
    expect(row.x).not.toBeNull();
    expect(await rows('SELECT * FROM play_session WHERE ended_at IS NULL')).toEqual([]);
  });

  it('gives the character to the newest tab, and not back to one that only reconnects', async () => {
    world = await startWorld();
    const account = await newPlayer(world.url);
    const [a, b] = ['0b6c4b86-6b8e-4a3f-9a2c-6f4f2d8a1a11', '0b6c4b86-6b8e-4a3f-9a2c-6f4f2d8a1a22'];
    const first = await play(world.url, account, { tab: a });
    const second = await play(world.url, account, { tab: b });
    await first.closed;
    expect(first.messages.at(-1)).toEqual({ type: 'closing', reason: 'session_taken' });
    const back = open(world.url, account.cookie);
    await back.opened;
    back.socket.send(hello({ tab: a, resume: true }));
    await back.closed;
    expect(back.messages).toEqual([{ type: 'closing', reason: 'session_taken' }]);
    expect(second.socket.readyState).toBe(second.socket.OPEN);
    expect(await rows('SELECT * FROM play_session')).toHaveLength(1);
  });

  it('leaves nobody behind when the connection drops while the character loads', async () => {
    world = await startWorld();
    const account = await newPlayer(world.url);
    const witness = await play(world.url, await newPlayer(world.url));
    const client = open(world.url, account.cookie);
    await client.opened;
    client.socket.send(hello());
    client.socket.close();
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(witness.messages.flatMap((m) => (m.type === 'tick' ? m.enter : []))).toEqual([]);
    expect(await rows('SELECT * FROM play_session WHERE ended_at IS NULL')).toHaveLength(1);
  });

  it('hangs up on a second hello sent while the character loads', async () => {
    world = await startWorld();
    const client = open(world.url, (await newPlayer(world.url)).cookie);
    await client.opened;
    client.socket.send(hello());
    client.socket.send(hello());
    expect(await client.closed).toBe(1008);
  });

  it('says there is no character to an account without one', async () => {
    world = await startWorld();
    const client = open(world.url, (await logIn(world.url)).cookie);
    await client.opened;
    client.socket.send(hello());
    await client.closed;
    expect(client.messages).toEqual([{ type: 'closing', reason: 'no_character' }]);
  });

  it('ends the session and its connections on logout', async () => {
    world = await startWorld();
    const account = await newPlayer(world.url);
    const client = await play(world.url, account);
    const response = await fetch(`${world.url}/auth/logout`, {
      method: 'POST',
      headers: { cookie: account.cookie, origin: world.url },
    });
    expect(response.status).toBe(204);
    expect(cookieFrom(response, 'session')).toContain('Max-Age=0');
    await client.closed;
    expect(client.messages.at(-1)).toEqual({ type: 'closing', reason: 'signed_out' });
    await expect(open(world.url, account.cookie).opened).rejects.toThrow('401');
  });

  it('drops within 15 s a connection whose session expired', async () => {
    world = await startWorld();
    const account = await newPlayer(world.url);
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    await world.restart();
    const client = await play(world.url, account);
    await (await database()).query('UPDATE login_session SET expires_at = now()');
    vi.advanceTimersByTime(15_000);
    await client.closed;
    expect(client.messages.at(-1)).toEqual({ type: 'closing', reason: 'signed_out' });
  });

  it('erases who an account was, and keeps the character under a name nobody can take', async () => {
    world = await startWorld();
    const ana = await logIn(world.url, 'ana');
    await createCharacter(world.url, ana, 'Ana', {
      body: 'regular_a',
      hair: 'long_grey',
      skin: 'tone_1',
    });
    await logIn(world.url, 'sem-personagem');
    const client = await database();
    const run = { query: (sql: string, values?: unknown[]) => client.query(sql, values) };
    expect(await deleteAccount(run, { name: 'ANA' })).toBe('deleted');
    expect(await deleteAccount(run, { provider: 'github', providerId: 'sem-personagem' })).toBe('deleted');
    expect(await deleteAccount(run, { name: 'Ana' })).toBe('not_found');
    expect(await rows('SELECT name, appearance FROM character')).toEqual([
      { name: 'Jogador#1', appearance: null },
    ]);
    expect(await rows("SELECT * FROM account WHERE provider <> 'deleted'")).toEqual([]);
    expect(await rows('SELECT * FROM login_session')).toEqual([]);
    expect((await createCharacter(world.url, await logIn(world.url, 'ana'), 'Ana')).status).toBe(201);
  });

  it('runs the operator command against the database', async () => {
    world = await startWorld();
    await newPlayer(world.url, 'Ana');
    const run = (args: string[]) =>
      new Promise<number | null>((resolve) => {
        const script = fileURLToPath(new URL('../src/operator.ts', import.meta.url));
        spawn(process.execPath, [script, ...args], {
          env: { ...process.env, DATABASE_URL: world.database.url },
        }).once('exit', resolve);
      });
    expect(await run(['delete-account', 'Ana'])).toBe(0);
    expect(await run(['delete-account', 'Ana'])).toBe(1);
    expect(await run(['delete-account'])).toBe(2);
    await newPlayer(world.url, 'Bia');
    await newPlayer(world.url, 'Bia Maria');
    // Unquoted, this would otherwise erase `Bia`.
    expect(await run(['delete-account', 'Bia', 'Maria'])).toBe(2);
    expect(await rows("SELECT name FROM character WHERE name LIKE 'Bia%' ORDER BY id")).toEqual([
      { name: 'Bia' },
      { name: 'Bia Maria' },
    ]);
  });
});

/**
 * A way to the database that can hold back the answer to the next read of a character, as a slow one
 * would: the row is read at once and arrives late.
 */
async function slowDatabase(url: string) {
  const target = new URL(url);
  let delayMs = 0;
  const sockets = new Set<Socket>();
  const proxy = createServer((client) => {
    const server = connectTcp(Number(target.port || 5432), target.hostname);
    let holding = 0;
    let order = Promise.resolve();
    client.on('data', (chunk) => {
      if (delayMs > 0 && chunk.includes('FROM character WHERE account_id')) {
        holding = delayMs;
        delayMs = 0;
      }
      server.write(chunk);
    });
    server.on('data', (chunk) => {
      const wait = holding;
      holding = 0;
      order = order.then(async () => {
        if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
        client.write(chunk);
      });
    });
    for (const socket of [client, server]) {
      sockets.add(socket);
      socket.on('error', () => {});
      socket.on('close', () => {
        client.destroy();
        server.destroy();
      });
    }
  });
  await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve));
  const through = new URL(url);
  through.port = String((proxy.address() as AddressInfo).port);
  return {
    url: through.href,
    delayNextRead(ms: number) {
      delayMs = ms;
    },
    close() {
      for (const socket of sockets) socket.destroy();
      proxy.close();
    },
  };
}

describe('a slow database', () => {
  const tabs = ['0b6c4b86-6b8e-4a3f-9a2c-6f4f2d8a1a11', '0b6c4b86-6b8e-4a3f-9a2c-6f4f2d8a1a22'] as const;

  async function behindSlowDatabase() {
    world = await startWorld();
    const proxy = await slowDatabase(world.database.url);
    await world.restart({ DATABASE_URL: proxy.url });
    const account = await newPlayer(world.url);
    return { proxy, account };
  }

  it('does not bring back an old position when the save ends while the character is read', async () => {
    const { proxy, account } = await behindSlowDatabase();
    const first = await play(world.url, account, { tab: tabs[0] });
    first.socket.send(walkTo(52, 49));
    await vi.waitFor(
      () => {
        expect(lastStepOf(first.messages)).toEqual([52, 49]);
      },
      { timeout: 8000 },
    );
    proxy.delayNextRead(1500);
    const second = open(world.url, account.cookie);
    await second.opened;
    second.socket.send(hello({ tab: tabs[1] }));
    await new Promise((resolve) => setTimeout(resolve, 300));
    first.socket.close();
    await vi.waitFor(() => expect(second.messages[0]?.type).toBe('welcome'), { timeout: 4000 });
    expect(welcomeOf(second.messages)).toMatchObject({ x: 52, y: 49 });
    second.socket.close();
    await world.server.stop();
    proxy.close();
  }, 20_000);

  it('does not let a reconnecting tab pass in front of a new one still loading', async () => {
    const { proxy, account } = await behindSlowDatabase();
    proxy.delayNextRead(1500);
    const fresh = open(world.url, account.cookie);
    await fresh.opened;
    fresh.socket.send(hello({ tab: tabs[1] }));
    await new Promise((resolve) => setTimeout(resolve, 300));
    const old = open(world.url, account.cookie);
    await old.opened;
    old.socket.send(hello({ tab: tabs[0], resume: true }));
    await old.closed;
    expect(old.messages).toEqual([{ type: 'closing', reason: 'session_taken' }]);
    await vi.waitFor(() => expect(fresh.messages[0]?.type).toBe('welcome'), { timeout: 4000 });
    fresh.socket.close();
    await world.server.stop();
    proxy.close();
  }, 20_000);
});

describe('a provider answering nonsense', () => {
  it('keeps the body, and any token in it, out of the log', async () => {
    const provider = { id: 'github' as const, clientId: 'c', clientSecret: 's', scope: '' };
    const server = createHttpServer((_request, response) => response.end('secret-token-123 oops'));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const failure = await identify(
      { ...provider, authorizeUrl: url, tokenUrl: url, userUrl: url },
      { code: 'x', verifier: 'y', redirectUri: url },
    ).catch((error: Error) => error.message);
    expect(failure).toBe('no token, status 200');
    server.close();
  });
});
