import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { connect as connectTcp } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONTENT_VERSION } from '@rpg/content';
import { encode, PROTOCOL_VERSION, type ServerMessage, type TickMessage } from '@rpg/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import type { Account } from '../../../tools/player.ts';
import { createTestDatabase } from '../../../tools/test-database.ts';
import { hello, newPlayer, open, play, startWorld, type World } from './harness.ts';

let world: World;
let port: number;
let staticDir: string;

beforeEach(async () => {
  staticDir = await mkdtemp(join(tmpdir(), 'rpg-static-'));
  await writeFile(join(staticDir, 'index.html'), '<h1>game</h1>');
  world = await startWorld({ STATIC_DIR: staticDir, ALLOWED_ORIGINS: 'https://friend.example' });
  port = world.port;
});

afterEach(async () => {
  await world.dispose();
  await rm(staticDir, { recursive: true });
});

const local = (onPort: number) => `http://127.0.0.1:${onPort}`;

/** A connection of someone logged in, with a character, that has said nothing yet. */
async function connect(onPort = port, origin = local(onPort)) {
  return open(local(onPort), (await newPlayer(local(onPort))).cookie, origin);
}

async function enter(onPort = port, tab: string = randomUUID(), account?: Account) {
  return play(local(onPort), account ?? (await newPlayer(local(onPort))), { tab });
}

describe('handshake', () => {
  it('answers hello with welcome, then consecutive ticks', async () => {
    const { messages, socket } = await enter();
    await vi.waitFor(() => expect(messages.length).toBeGreaterThanOrEqual(4), { timeout: 3000 });
    const [welcome, ...ticks] = messages;
    expect(welcome).toEqual({
      type: 'welcome',
      tick: expect.any(Number),
      tickMs: 600,
      self: 'p1',
      entities: [
        {
          id: 'p1',
          kind: 'player',
          x: expect.any(Number),
          y: expect.any(Number),
          name: expect.any(String),
          look: { weapon: null, shield: null, head: null, body: null, doing: null, appearance: null },
        },
      ],
      you: {
        inventory: expect.any(Array),
        equipment: [],
        window: null,
        skills: {},
        activity: null,
        health: { now: 10, max: 10 },
        style: 'attack',
        graves: [],
        asked: null,
        quests: [],
      },
    });
    const first = welcome?.type === 'welcome' ? welcome.tick : Number.NaN;
    expect(ticks).toEqual(
      ticks.map((_, i) => ({ type: 'tick', tick: first + 1 + i, enter: [], move: [], leave: [] })),
    );
    socket.close();
  });

  it('sends nothing before hello', async () => {
    const { messages, opened, socket } = await connect();
    await opened;
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(messages).toEqual([]);
    socket.close();
  });

  it.each([
    ['text that is not JSON', 'hello'],
    ['JSON without type', '{}'],
    ['hello without version', '{"type":"hello"}'],
    [
      'hello without tab',
      JSON.stringify({ type: 'hello', protocol: PROTOCOL_VERSION, content: CONTENT_VERSION }),
    ],
    ['an intent before hello', '{"type":"intent","seq":1,"action":"walk","target":{"x":1,"y":1}}'],
    ['a binary frame', Buffer.from(hello())],
  ])('closes with 1008 on %s', async (_name, payload) => {
    const { messages, opened, closed, socket } = await connect();
    await opened;
    socket.send(payload);
    expect(await closed).toBe(1008);
    expect(messages).toEqual([]);
  });

  it('closes with 1008 when hello never comes', async () => {
    const { messages, opened, closed } = await connect();
    await opened;
    const start = performance.now();
    expect(await closed).toBe(1008);
    expect(performance.now() - start).toBeGreaterThan(4500);
    expect(messages).toEqual([]);
  }, 8000);

  it.each([
    ['another protocol', { protocol: PROTOCOL_VERSION + 1 }],
    ['other content', { content: 'f00d' }],
  ])('tells a client with %s why it was refused', async (_name, changes) => {
    const { messages, opened, closed, socket } = await connect();
    await opened;
    socket.send(hello(changes));
    await closed;
    expect(messages).toEqual([{ type: 'closing', reason: 'version_mismatch' }]);
  });

  it('closes only the connection that sends more than 4 KiB', async () => {
    const good = await enter();
    const bad = await enter();
    bad.socket.send('x'.repeat(4097));
    expect(await bad.closed).toBe(1009);
    const seen = good.messages.length;
    await vi.waitFor(() => expect(good.messages.length).toBeGreaterThan(seen), { timeout: 2000 });
    good.socket.close();
  });
});

/** A raw upgrade request, for what a well-behaved WebSocket client would never do. */
function upgradeRequest(origin: string, path = '/ws', cookie = '') {
  return [
    `GET ${path} HTTP/1.1`,
    `Host: 127.0.0.1:${port}`,
    `Origin: ${origin}`,
    `Cookie: ${cookie}`,
    'Connection: Upgrade',
    'Upgrade: websocket',
    'Sec-WebSocket-Version: 13',
    `Sec-WebSocket-Key: ${Buffer.alloc(16).toString('base64')}`,
    '\r\n',
  ].join('\r\n');
}

function rawUpgrade(origin: string, cookie = '') {
  const socket = connectTcp(port, '127.0.0.1');
  socket.on('error', () => {});
  socket.write(upgradeRequest(origin, '/ws', cookie));
  return socket;
}

describe('hostile connections', () => {
  it('survives connections reset while being refused', async () => {
    await Promise.all(
      Array.from({ length: 100 }, async (_, index) => {
        const socket = rawUpgrade('https://evil.example');
        await new Promise((resolve) => setTimeout(resolve, index % 5));
        socket.resetAndDestroy();
      }),
    );
    (await enter()).socket.close();
  });

  it('hangs up on a refused connection whose peer never closes', async () => {
    const socket = connectTcp({ port, host: '127.0.0.1', allowHalfOpen: true });
    socket.on('error', () => {});
    let answer = '';
    socket.on('data', (chunk) => {
      answer += chunk;
    });
    socket.write(upgradeRequest('https://evil.example'));
    await new Promise((resolve) => socket.once('end', resolve));
    expect(answer).toContain('403');
    const start = performance.now();
    await world.server.stop();
    expect(performance.now() - start).toBeLessThan(1000);
    socket.destroy();
  });

  it('closes only the connection that sends an invalid frame', async () => {
    const good = await enter();
    const bad = rawUpgrade(local(port), (await newPlayer(local(port))).cookie);
    await new Promise((resolve) => bad.once('data', resolve));
    const closed = new Promise((resolve) => bad.once('close', resolve));
    bad.write(Buffer.from([0xf1, 0x80, 0, 0, 0, 0]));
    await closed;
    const seen = good.messages.length;
    await vi.waitFor(() => expect(good.messages.length).toBeGreaterThan(seen), { timeout: 2000 });
    good.socket.close();
  });

  it('drops a player that stops answering pings, and keeps the others', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      // The heartbeat is scheduled when the server starts.
      await world.restart();
      port = world.port;
      const good = await enter();
      const gone = await enter();
      gone.socket.pause();
      const ponged = new Promise((resolve) => good.socket.once('ping', resolve));
      vi.advanceTimersByTime(15_000);
      await ponged;
      await new Promise((resolve) => setTimeout(resolve, 100));
      vi.advanceTimersByTime(15_000);
      gone.socket.resume();
      expect(await gone.closed).toBe(1006);
      expect(good.socket.readyState).toBe(good.socket.OPEN);
      good.socket.close();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('expulsion', () => {
  /** Ignores the close, as a modified client would, and keeps sending. */
  function stubborn(client: Awaited<ReturnType<typeof enter>>) {
    client.socket.pause();
    const flood = setInterval(() => client.socket.send(walk(2, 45, 60)), 20);
    client.socket.once('close', () => clearInterval(flood));
  }
  const walk = (seq: number, x: number, y: number) =>
    encode({ type: 'intent', seq, action: 'walk', target: { x, y } });

  it('lets 60 messages in 3 s through and expels on the 61st', async () => {
    const { closed, socket, messages } = await enter();
    for (let seq = 1; seq < 60; seq++) socket.send(walk(seq, 45, 50));
    await vi.waitFor(() => expect(messages.at(-1)).toMatchObject({ type: 'tick', ack: 59 }), {
      timeout: 2000,
    });
    socket.send(walk(60, 45, 50));
    expect(await closed).toBe(1008);
  });

  it.each(['ping', 'pong'] as const)('expels a client that floods with %s frames', async (frame) => {
    const { closed, socket } = await enter();
    for (let i = 0; i < 61; i++) socket[frame]();
    expect(await closed).toBe(1008);
  });

  it.each([
    ['breaks the protocol', '{"type":"intent"}'],
    ['says hello twice', hello()],
  ])(
    'takes out at once a client that %s, even if it ignores the close',
    async (_name, text) => {
      const witness = await enter();
      const rogue = await enter();
      await vi.waitFor(() => expect(entered(witness.messages)).toEqual(['p2']), { timeout: 2000 });
      rogue.socket.send(text);
      stubborn(rogue);
      const start = performance.now();
      await vi.waitFor(() => expect(left(witness.messages)).toEqual(['p2']), { timeout: 1500 });
      const seen = witness.messages.length;
      await vi
        .waitFor(() => expect(rogue.socket.readyState).toBe(rogue.socket.CLOSED), { timeout: 4000 })
        .catch(() => {});
      rogue.socket.resume();
      await rogue.closed;
      expect(performance.now() - start).toBeLessThan(5000);
      expect(moved(witness.messages.slice(seen))).toEqual([]);
    },
    10_000,
  );
});

const ticks = (messages: ServerMessage[]) => messages.filter((m): m is TickMessage => m.type === 'tick');
const entered = (messages: ServerMessage[]) => ticks(messages).flatMap((m) => m.enter.map(({ id }) => id));
const moved = (messages: ServerMessage[]) => ticks(messages).flatMap((m) => m.move.map(({ id }) => id));
const left = (messages: ServerMessage[]) => ticks(messages).flatMap((m) => m.leave);

describe('coming back', () => {
  it('gives a tab its own player back when the old connection has not died yet', async () => {
    const tab = randomUUID();
    const witness = await enter();
    const account = await newPlayer(local(port));
    const before = await enter(port, tab, account);
    await vi.waitFor(() => expect(entered(witness.messages)).toEqual(['p2']), { timeout: 2000 });
    const after = await enter(port, tab, account);
    expect(after.messages[0]).toMatchObject({ self: 'p2' });
    await before.closed;
    expect(before.messages.at(-1)).toEqual({ type: 'closing', reason: 'session_taken' });
    await vi.waitFor(() => expect(ticks(after.messages).length).toBeGreaterThan(1), { timeout: 3000 });
    expect(entered(witness.messages)).toEqual(['p2']);
    expect(left(witness.messages)).toEqual([]);
  });
});

describe('origin', () => {
  it.each([
    ['another site', 'https://evil.example'],
    ['another port', 'http://127.0.0.1:1'],
    ['an opaque origin', 'null'],
  ])('refuses %s with 403', async (_name, origin) => {
    await expect((await connect(port, origin)).opened).rejects.toThrow('403');
  });

  it('refuses a request without origin with 403', async () => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await expect(new Promise((_, reject) => socket.once('error', reject))).rejects.toThrow('403');
  });

  it('accepts a listed origin', async () => {
    const { opened, socket } = await connect(port, 'https://friend.example');
    await opened;
    socket.close();
  });
});

describe('http', () => {
  const get = (path: string, init?: RequestInit) => fetch(`http://127.0.0.1:${port}${path}`, init);

  it('reports health with the current tick', async () => {
    const response = await get('/health');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok', tick: expect.any(Number), version: 'dev' });
  });

  it('answers requests that offer an upgrade they do not need', async () => {
    const socket = connectTcp(port, '127.0.0.1');
    socket.write(upgradeRequest(`http://127.0.0.1:${port}`, '/health'));
    expect(String(await new Promise((resolve) => socket.once('data', resolve)))).toContain('200 OK');
    socket.destroy();
  });

  it('reports 503 when ticks stopped more than 3 s ago', async () => {
    const real = performance.now.bind(performance);
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => real() + 3700);
    try {
      const response = await get('/health');
      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({ status: 'stalled' });
    } finally {
      clock.mockRestore();
    }
  });

  it('serves the page and refuses what is outside it', async () => {
    const page = await get('/');
    expect(page.status).toBe(200);
    expect(page.headers.get('content-type')).toContain('text/html');
    expect(await page.text()).toBe('<h1>game</h1>');
    expect((await get('/missing.js')).status).toBe(404);
    expect((await get('/%2e%2e%2f%2e%2e%2fetc/passwd')).status).toBe(404);
    expect((await get('/%E0%A4%A')).status).toBe(404);
    const raw = connectTcp(port, '127.0.0.1');
    raw.write('GET /../server.ts HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n');
    expect(String(await new Promise((resolve) => raw.once('data', resolve)))).toContain('404');
    expect((await get('/', { method: 'POST' })).status).toBe(405);
  });
});

describe('shutdown', () => {
  it.each(['SIGTERM', 'SIGINT'] as const)('on %s warns players and exits with 0', async (signal) => {
    const main = fileURLToPath(new URL('../src/main.ts', import.meta.url));
    // The server of this test already holds its database.
    const database = await createTestDatabase();
    const child = spawn(process.execPath, [main], {
      env: { ...process.env, ...world.env, DATABASE_URL: database.url },
    });
    const exited = new Promise<number | null>((resolve) => child.once('exit', resolve));
    const childPort = await new Promise<number>((resolve) => {
      child.stdout.on('data', (chunk: Buffer) => {
        const match = /"port":(\d+)/.exec(chunk.toString());
        if (match) resolve(Number(match[1]));
      });
    });
    const { closed, messages } = await enter(childPort);
    const start = performance.now();
    child.kill(signal);
    await closed;
    expect(messages.at(-1)).toEqual({ type: 'closing', reason: 'maintenance' });
    expect(await exited).toBe(0);
    expect(performance.now() - start).toBeLessThan(5000);
    await database.drop();
  });
});
