import { spawn } from 'node:child_process';
import { request as httpRequest } from 'node:http';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import type { ServerMessage } from '@rpg/protocol';
import pg from 'pg';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestDatabase } from '../../../tools/test-database.ts';
import { deleteAccount } from '../src/db/accounts.ts';
import { migrate } from '../src/db/migrate.ts';
import { addToToday, gameNumbers, planMaintenance, turn } from '../src/db/operation.ts';
import { hello, newPlayer, open, play, startWorld, type World } from './harness.ts';

const ZONE = 'America/Sao_Paulo';

describe('orders', () => {
  let world: World;
  let client: pg.Client;
  beforeEach(async () => {
    world = await startWorld();
    client = new pg.Client({ connectionString: world.database.url });
    await client.connect();
  });
  afterEach(async () => {
    await client.end();
    await world.dispose();
  });
  const maintenance = (messages: ServerMessage[]) =>
    messages.flatMap((message) => (message.type === 'maintenance' ? [message.inMs] : []));

  it('a planned stop is told to who is in, to who comes in later, and called off', async () => {
    const ana = await play(world.url, await newPlayer(world.url));
    await planMaintenance(client, 5);
    await vi.waitFor(() => expect(maintenance(ana.messages)).toHaveLength(1), 20_000);
    expect(maintenance(ana.messages)[0]).toBeGreaterThan(4 * 60_000);
    const bia = await play(world.url, await newPlayer(world.url));
    await vi.waitFor(() => expect(maintenance(bia.messages)).toHaveLength(1));
    await planMaintenance(client, null);
    await vi.waitFor(() => expect(maintenance(ana.messages).at(-1)).toBeNull(), 20_000);
  }, 60_000);

  it('with the entrance closed nobody new comes in, and who is in the world can reconnect', async () => {
    const inside = await newPlayer(world.url);
    const outside = await newPlayer(world.url);
    const ana = await play(world.url, inside);
    await turn(client, 'entrance', true);
    await world.restart();
    const refused = open(world.url, outside.cookie);
    await refused.opened;
    refused.socket.send(hello());
    await refused.closed;
    expect(refused.messages).toEqual([{ type: 'closing', reason: 'closed' }]);
    ana.socket.close();

    await turn(client, 'entrance', false);
    await world.restart();
    const again = await play(world.url, inside);
    await turn(client, 'entrance', true);
    await vi.waitFor(async () => {
      // Someone else each time: whoever got in before it closed is in the world.
      const other = open(world.url, (await newPlayer(world.url)).cookie);
      await other.opened;
      other.socket.send(hello());
      await vi.waitFor(() => expect(other.messages).not.toEqual([]));
      other.socket.close();
      expect(other.messages).toEqual([{ type: 'closing', reason: 'closed' }]);
    }, 25_000);
    again.socket.close();
    await again.closed;
    await play(world.url, inside);
  }, 60_000);

  it('a clean stop is written down, and a new start takes it back', async () => {
    const clean = async () =>
      (await client.query('SELECT stopped_clean FROM server_epoch')).rows[0]?.stopped_clean;
    expect(await clean()).toBe(false);
    await world.server.stop();
    expect(await clean()).toBe(true);
    await world.restart();
    expect(await clean()).toBe(false);
  });
});

describe('the panel', () => {
  it('shows the game to this machine only, and names nobody', async () => {
    const port = await new Promise<number>((resolve) => {
      const server = createServer().listen(0, '127.0.0.1', () => {
        const { port: free } = server.address() as { port: number };
        server.close(() => resolve(free));
      });
    });
    const world = await startWorld({ OPS_PORT: String(port) });
    try {
      await play(world.url, await newPlayer(world.url, 'Fulana'));
      const get = (path: string, host = `127.0.0.1:${port}`) =>
        new Promise<{ status: number; body: string }>((resolve, reject) => {
          httpRequest({ port, path, headers: { host } }, (response) => {
            let body = '';
            response.on('data', (chunk) => {
              body += chunk;
            });
            response.on('end', () => resolve({ status: response.statusCode ?? 0, body }));
          })
            .once('error', reject)
            .end();
        });
      const { status, body } = await get('/');
      expect(status).toBe(200);
      expect(body).toContain('Jogaram em 3 dias distintos da 2ª semana');
      expect(body).toContain('Vinténs criados');
      expect(body).not.toContain('Fulana');
      expect((await get('/', 'evil.example')).status).toBe(421);
      expect((await get('/other')).status).toBe(404);
      expect((await fetch(`${world.url}/panel`)).status).toBe(404);
      expect(await (await fetch(`${world.url}/health`)).json()).toMatchObject({ version: 'dev' });
    } finally {
      await world.dispose();
    }
  }, 30_000);
});

describe('numbers', () => {
  let client: pg.Client;
  let drop: () => Promise<void>;
  beforeEach(async () => {
    const database = await createTestDatabase();
    drop = database.drop;
    client = new pg.Client({ connectionString: database.url });
    await client.connect();
    await migrate(client);
  });
  afterEach(async () => {
    await client.end();
    await drop();
  });

  /** Someone who played for an hour on each of these days, the first being `ago` days ago, at 21:30 there. */
  async function person(name: string, ago: number, ...days: number[]): Promise<void> {
    await client.query(
      `WITH account AS (INSERT INTO account (provider, provider_id) VALUES ('github', $1) RETURNING id),
       someone AS (
         INSERT INTO character (account_id, name, name_key, x, y) SELECT id, $1, lower($1), 1, 1 FROM account RETURNING id
       ), at AS (
         SELECT (((now() AT TIME ZONE $2)::date - $3::int + day + time '21:30') AT TIME ZONE $2) AS start
         FROM unnest($4::int[]) AS day
       )
       INSERT INTO play_session (id, character_id, started_at, ended_at)
       SELECT gen_random_uuid(), someone.id, start, start + interval '1 hour' FROM someone, at`,
      [name, ZONE, ago, days],
    );
  }

  it('add up over the day, and the peak only grows', async () => {
    await addToToday(client, ZONE, [{ kind: 'death', key: 'crab', value: 2 }], 5);
    await addToToday(client, ZONE, [{ kind: 'death', key: 'crab', value: 1 }], 3);
    const numbers = await gameNumbers(client, ZONE);
    expect(numbers.deaths).toEqual([{ key: 'crab', value: 3 }]);
    expect(numbers.days).toHaveLength(14);
    expect(numbers.days[0]).toMatchObject({ peak: 5 });
  });

  it('count the return by days where the players are, not by days in UTC', async () => {
    // 21:30 to 22:30 is on both sides of midnight in UTC.
    await person('Ana', 20, 0, 7, 8, 9);
    await person('Bia', 20, 0, 8, 9);
    await person('Caio', 20, 0, 1, 2, 3);
    await person('Duda', 3, 0, 1);
    const { secondWeek, seventhDay } = await gameNumbers(client, ZONE);
    expect(secondWeek).toEqual({ accounts: 3, playedOnThreeDays: 1 });
    expect(seventhDay).toEqual({ accounts: 3, returned: 1 });
  });

  it('do not change on the day someone new asks to be forgotten, and count them when their time comes', async () => {
    await person('Ana', 2, 0, 1);
    await person('Bia', 2, 0, 1, 2);
    const before = await gameNumbers(client, ZONE);
    expect(before.secondWeek.accounts).toBe(0);
    await deleteAccount(client as never, { name: 'Ana' });
    expect(await gameNumbers(client, ZONE)).toEqual(before);
    // Five days go by.
    await client.query("UPDATE daily_stat SET day = day - 5 WHERE kind = 'gone'");
    await client.query(
      "UPDATE play_session SET started_at = started_at - interval '5 days', ended_at = ended_at - interval '5 days'",
    );
    const { secondWeek, seventhDay } = await gameNumbers(client, ZONE);
    expect([secondWeek.accounts, seventhDay.accounts]).toEqual([2, 0]);
  });

  it('go on counting who played today and then asked to be forgotten', async () => {
    const today = async () => (await gameNumbers(client, ZONE)).days[0]?.active;
    const plays = async (name: string) => {
      await person(name, 0, 0);
      await client.query(
        "UPDATE play_session SET started_at = now() - interval '1 minute', ended_at = now() WHERE ended_at > now() - interval '1 day'",
      );
    };
    await plays('Ana');
    await plays('Bia');
    await addToToday(client, ZONE, [], 2);
    expect(await today()).toBe(2);
    await deleteAccount(client as never, { name: 'Ana' });
    await plays('Caio');
    await addToToday(client, ZONE, [], 2);
    expect(await today()).toBe(3);
  });

  it('do not change when someone who came back asks to be forgotten', async () => {
    await person('Ana', 20, 0, 7, 8, 9);
    await person('Bia', 20, 0, 1);
    const before = await gameNumbers(client, ZONE);
    expect(await deleteAccount(client as never, { name: 'Ana' })).toBe('deleted');
    expect(await deleteAccount(client as never, { name: 'Bia' })).toBe('deleted');
    expect((await client.query('SELECT FROM play_session')).rowCount).toBe(0);
    const after = await gameNumbers(client, ZONE);
    expect(after.secondWeek).toEqual(before.secondWeek);
    expect(after.seventhDay).toEqual(before.seventhDay);
  });
});

it('a fall is told, once, and a stop that was asked for is not', async () => {
  const received: string[] = [];
  const { createServer: createHttp } = await import('node:http');
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const folder = await mkdtemp(join(tmpdir(), 'rpg-notify-'));
  const server = createHttp((request, response) => {
    request.on('data', (chunk) => received.push(String(chunk)));
    request.on('end', () => response.writeHead(204).end());
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  const end = (result: string) =>
    new Promise((resolve) =>
      spawn(process.execPath, [fileURLToPath(new URL('../../../ops/notify.ts', import.meta.url))], {
        env: {
          ...process.env,
          ALERT_WEBHOOK_URL: `http://127.0.0.1:${port}/x`,
          SERVICE_RESULT: result,
          EXIT_STATUS: '1',
          RUNTIME_DIRECTORY: folder,
        },
      }).once('exit', resolve),
    );
  await end('success');
  expect(received).toEqual([]);
  await end('exit-code');
  await end('exit-code');
  expect(received).toHaveLength(1);
  expect(received[0]).toContain('exit-code');
  server.close();
  await rm(folder, { recursive: true });
}, 20_000);
