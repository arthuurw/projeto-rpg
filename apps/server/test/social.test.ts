import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Account } from '../../../tools/player.ts';
import { startServer } from '../../../tools/server-process.ts';
import { ChatLog } from '../src/chat-log.ts';
import { deleteAccount } from '../src/db/accounts.ts';
import { eraseOldMessages } from '../src/db/moderation.ts';
import { newPlayer, startWorld, type World } from './harness.ts';
import { type InspectedDatabase, inspect } from './inspect.ts';
import { auditOf, enter } from './person.ts';

type Person = Awaited<ReturnType<typeof enter>>;

let world: World;
let database: InspectedDatabase;
beforeEach(async () => {
  world = await startWorld();
  database = await inspect(world.database.url);
});
afterEach(async () => {
  await database.drop();
  await world.dispose();
});

const eventually = (check: () => unknown, timeout = 5000) => vi.waitFor(check, { timeout, interval: 30 });
const send = (person: Person, message: object) => person.socket.send(JSON.stringify(message));
const say = (person: Person, text: string) => send(person, { type: 'say', text });
const heard = ({ messages }: Person) =>
  messages.flatMap((message) => (message.type === 'tick' ? (message.said ?? []) : []));
const told = ({ messages }: Person) => messages.filter((message) => message.type === 'rejected');
const queryable = {
  query: async (sql: string, values?: unknown[]) => {
    const rows = await database.query(sql, values);
    return { rows, rowCount: rows.length } as never;
  },
};

function operator(...args: string[]) {
  return new Promise<{ code: number | null; output: string }>((resolve) => {
    const script = fileURLToPath(new URL('../src/operator.ts', import.meta.url));
    const child = spawn(process.execPath, [script, ...args], {
      env: { ...process.env, DATABASE_URL: world.database.url },
    });
    let output = '';
    for (const stream of [child.stdout, child.stderr]) {
      stream.on('data', (chunk) => {
        output += chunk;
      });
    }
    child.once('close', (code) => resolve({ code, output }));
  });
}

/** Two people with the window open between them. */
async function trading(url = world.url, accounts?: readonly [Account, Account]) {
  const [first, second] = accounts ?? [await newPlayer(url), await newPlayer(url)];
  const ana = await enter(url, first);
  const bia = await enter(url, second);
  await meet(ana, bia);
  return { ana, bia };
}
const idOf = ({ messages: [first] }: Person) => (first?.type === 'welcome' ? first.self : '');
async function meet(ana: Person, bia: Person) {
  await ana.order({ action: 'trade', target: idOf(bia) });
  await eventually(() => expect(bia.asked()?.id).toBe(idOf(ana)));
  await bia.order({ action: 'trade', target: idOf(ana) });
  await eventually(() => expect(ana.trade()?.state).toBe('open'));
}
async function confirm(person: Person) {
  const trade = person.trade();
  await person.order({ action: 'confirm', revision: trade?.state === 'open' ? trade.revision : 0 });
}

describe('trading', () => {
  it('moves both sides in one go, on the books', async () => {
    const { ana, bia } = await trading();
    await ana.order({ action: 'offer', item: 'coin', quantity: 20 });
    await bia.order({ action: 'offer', item: 'deck_knife', quantity: 1 });
    await eventually(() =>
      expect(ana.trade()).toMatchObject({ theirs: [{ item: 'deck_knife' }], changed: true }),
    );
    for (const person of [ana, bia, ana, bia]) await confirm(person);
    await eventually(() => expect([ana.trade()?.state, bia.trade()?.state]).toEqual(['done', 'done']));
    expect(ana.inventory()).toContain('5 coin');
    expect(ana.inventory().filter((held) => held === '1 deck_knife')).toHaveLength(2);
    expect(bia.inventory()).toContain('45 coin');
    const lines = await database.query(
      "SELECT item, quantity::int, count(*) OVER (PARTITION BY change_id)::int AS together FROM value_ledger WHERE reason = 'trade' ORDER BY item",
    );
    expect(lines).toEqual([
      { item: 'coin', quantity: 20, together: 2 },
      { item: 'deck_knife', quantity: 1, together: 2 },
    ]);
    expect(await auditOf(world.database.url)).toEqual([]);
  }, 30_000);

  it('goes on when one is gone after both agreed, and ends when one opens another page before', async () => {
    const { ana, bia } = await trading();
    await ana.order({ action: 'offer', item: 'coin', quantity: 25 });
    for (const person of [ana, bia, ana]) await confirm(person);
    const again = await enter(world.url, ana.account);
    await eventually(() => expect(bia.trade()?.state).toBe('cancelled'));
    expect(again.trade()).toBeUndefined();
    expect(again.inventory()).toContain('25 coin');

    await meet(again, bia);
    await again.order({ action: 'offer', item: 'coin', quantity: 25 });
    for (const person of [again, bia, again, bia]) await confirm(person);
    again.socket.terminate();
    await eventually(() => expect(bia.inventory()).toContain('50 coin'));
    expect(await world.server.stop()).toBe(true);
    expect(await auditOf(world.database.url)).toEqual([]);
  }, 40_000);

  it('ends when one is put out of the world, instead of giving away what stays with them', async () => {
    const { ana, bia } = await trading();
    await ana.order({ action: 'offer', item: 'coin', quantity: 25 });
    for (const person of [ana, bia, ana]) await confirm(person);
    // Somebody else wrote the character: what the server remembers of it is worth nothing.
    await database.query('UPDATE character SET version = version + 1 WHERE id = 1');
    await eventually(() => expect(ana.messages.at(-1)).toMatchObject({ type: 'closing' }), 40_000);
    await eventually(() => expect(bia.trade()?.state).toBe('cancelled'));
    await confirm(bia);
    expect(bia.reasons()).toEqual(['not_there']);
    expect(bia.inventory()).toContain('25 coin');
    await world.server.stop();
    expect(await auditOf(world.database.url)).toEqual([]);
  }, 60_000);

  it('leaves each thing with one of them when the server is killed around it', async () => {
    await world.server.stop();
    const env = { ...world.env, PORT: '0' };
    let server = await startServer({ env });
    const accounts = [await newPlayer(server.url), await newPlayer(server.url)] as const;
    const total = async () =>
      (
        await database.query<{ sum: number }>("SELECT sum(quantity)::int FROM item_stack WHERE item = 'coin'")
      )[0]?.sum;
    for (let round = 0; round < 6; round++) {
      const { ana, bia } = await trading(server.url, round % 2 ? [accounts[1], accounts[0]] : accounts);
      await ana.order({ action: 'offer', item: 'coin', quantity: 7 });
      await bia.order({ action: 'offer', item: 'bread', quantity: 1 });
      for (const person of [ana, bia, ana]) await confirm(person);
      const last = confirm(bia).catch(() => {});
      await new Promise((resolve) => setTimeout(resolve, 300 + Math.random() * 700));
      await server.kill();
      for (const { socket } of [ana, bia]) socket.terminate();
      await last;
      expect(await auditOf(world.database.url)).toEqual([]);
      expect(await total()).toBe(50);
      server = await startServer({ env });
    }
    await server.stop();
  }, 120_000);
});

describe('talking', () => {
  it('reaches whoever has the speaker in sight, covered where it has to be, and is kept as written', async () => {
    const ana = await enter(world.url, await newPlayer(world.url, 'Ana'));
    const far = await newPlayer(world.url, 'Longe');
    await database.query("UPDATE character SET x = 71, y = 23 WHERE name = 'Longe'");
    const bia = await enter(world.url, await newPlayer(world.url, 'Bia'));
    const cid = await enter(world.url, far);
    say(ana, ' <i>oi</i>, que merda\u202e ');
    const line = { id: idOf(ana), name: 'Ana', text: '<i>oi</i>, que *****' };
    await eventually(() => expect(heard(bia)).toEqual([line]));
    expect(heard(ana)).toEqual([line]);
    expect(heard(cid)).toEqual([]);
    await eventually(async () =>
      expect(await database.query('SELECT text FROM chat_message')).toEqual([
        { text: '<i>oi</i>, que merda' },
      ]),
    );
    say(ana, '\u200b');
    say(ana, 'x'.repeat(121));
    await ana.order({ action: 'close' });
    expect(heard(ana)).toHaveLength(1);
  }, 20_000);

  it('has a pace, whatever connection it comes from', async () => {
    const ana = await enter(world.url, await newPlayer(world.url));
    for (let i = 0; i < 6; i++) say(ana, `${i}`);
    await eventually(() => expect(told(ana)).toEqual([{ type: 'rejected', seq: 0, reason: 'too_fast' }]));
    await eventually(() => expect(heard(ana)).toHaveLength(5));
    const again = await enter(world.url, ana.account);
    say(again, 'mais');
    await eventually(() => expect(told(again)).toMatchObject([{ reason: 'too_fast' }]));
  }, 20_000);

  it('is erased after 30 days, and with the account, also what is said until the connection ends', async () => {
    const ana = await enter(world.url, await newPlayer(world.url, 'Ana'));
    say(ana, 'antiga');
    say(ana, 'recente');
    await eventually(async () => expect(await database.query('SELECT FROM chat_message')).toHaveLength(2));
    await database.query("UPDATE chat_message SET at = now() - interval '31 days' WHERE text = 'antiga'");
    await eraseOldMessages(queryable);
    expect(await database.query('SELECT text FROM chat_message')).toEqual([{ text: 'recente' }]);
    expect(await deleteAccount(queryable, { name: 'Ana' })).toBe('deleted');
    say(ana, 'depois');
    await eventually(() => expect(heard(ana)).toHaveLength(3));
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(await database.query('SELECT FROM chat_message')).toEqual([]);
  }, 20_000);

  it('waits for a database that is away, in order, and says when it has waited too long', async () => {
    const written: unknown[] = [];
    let away = true;
    const log = new ChatLog({
      async query(_sql: string, values?: unknown[]) {
        if (away) throw new Error('connection refused');
        written.push([values?.[3], values?.[4]]);
        return { rows: [], rowCount: 1 } as never;
      },
    });
    const said = new Date('2026-12-27T12:00:00Z');
    const line = (text: string) => ({ characterId: '1', x: 0, y: 0, text, at: said });
    for (const text of ['a', 'b']) log.add(line(text));
    expect(log.keepsUp).toBe(true);
    const clock = vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 11_000);
    expect(log.keepsUp).toBe(false);
    clock.mockRestore();
    away = false;
    await eventually(() =>
      expect(written).toEqual([
        ['a', said],
        ['b', said],
      ]),
    );
    expect(log.keepsUp).toBe(true);
    await log.close();
  });

  it('never puts what was said in the logs, and goes on after something the database refuses', async () => {
    await world.server.stop();
    const server = await startServer({ env: { ...world.env, PORT: '0' } });
    const ana = await enter(server.url, await newPlayer(server.url));
    await database.query("ALTER TABLE chat_message ADD CHECK (text <> 'segredo-um')");
    for (const text of ['segredo-um', 'segredo-dois']) say(ana, text);
    await eventually(async () =>
      expect(await database.query('SELECT text FROM chat_message')).toEqual([{ text: 'segredo-dois' }]),
    );
    const lines = await server.stop();
    expect(lines.map(({ event }) => event)).toContain('chat.not_stored');
    expect(JSON.stringify(lines)).not.toContain('segredo');
  }, 30_000);
});

describe('reporting', () => {
  it('is written down, also about whoever has already left, and shown with what they said', async () => {
    const ana = await enter(world.url, await newPlayer(world.url, 'Ana'));
    const bia = await enter(world.url, await newPlayer(world.url, 'Bia'));
    say(bia, 'passa o ouro');
    await eventually(() => expect(heard(ana)).toHaveLength(1));
    const target = idOf(bia);
    bia.socket.close();
    await bia.closed;
    send(ana, { type: 'report', target, reason: 'scam' });
    await eventually(() => expect(told(ana)).toMatchObject([{ reason: 'reported' }]));
    for (const wrong of [idOf(ana), 'p999999', 'm1', "p1'--"]) {
      send(ana, { type: 'report', target: wrong, reason: 'abuse' });
    }
    await eventually(() =>
      expect(told(ana).map(({ reason }) => reason)).toEqual(['reported', ...Array(4).fill('not_there')]),
    );

    const { code, output } = await operator('reports');
    expect(code).toBe(0);
    expect(output).toMatch(/scam: "Bia", reported by "Ana"\n {4}\S+ passa o ouro\n/);
    for (let i = 0; i < 5; i++) send(ana, { type: 'report', target, reason: 'abuse' });
    await eventually(() => expect(told(ana).some(({ reason }) => reason === 'too_fast')).toBe(true));
  }, 20_000);
});

describe('sanctions', () => {
  it('silence someone until the time comes or it is lifted, also after they come back', async () => {
    const ana = await enter(world.url, await newPlayer(world.url, 'Ana'));
    expect(await operator('mute', 'Ana', '--hours', '2')).toMatchObject({ code: 0 });
    // The running server looks every 15 s; a new connection, at once.
    const again = await enter(world.url, ana.account);
    say(again, 'oi');
    await eventually(() => expect(told(again)).toMatchObject([{ reason: 'muted' }]));
    const { until } = told(again)[0] as { until: number };
    expect(until - Date.now()).toBeGreaterThan(1.9 * 3_600_000);
    expect(heard(again)).toEqual([]);

    expect(await operator('unmute', 'Ana')).toMatchObject({ code: 0 });
    // Not so often as to be taken for a flood.
    await vi.waitFor(
      () => {
        say(again, 'voltei');
        expect(heard(again).length).toBeGreaterThan(0);
      },
      { timeout: 20_000, interval: 700 },
    );
  }, 40_000);

  it('take someone out of the world and keep them out', async () => {
    const ana = await enter(world.url, await newPlayer(world.url, 'Ana'));
    expect(await operator('ban', 'Ana')).toMatchObject({ code: 0 });
    await eventually(
      () => expect(ana.messages.at(-1)).toEqual({ type: 'closing', reason: 'banned', until: null }),
      20_000,
    );
    await expect(enter(world.url, ana.account)).rejects.toThrow();
    await eventually(async () =>
      expect(await database.query('SELECT FROM play_session WHERE ended_at IS NULL')).toEqual([]),
    );
    const refused = await operator('delete-account', 'Ana');
    expect([refused.code, refused.output]).toEqual([1, expect.stringContaining('--lift-sanctions')]);
    expect(await operator('unban', 'Ana')).toMatchObject({ code: 0 });
    expect(await operator('unban', 'Ana')).toMatchObject({ code: 1 });
    await enter(world.url, ana.account);
    await operator('ban', 'Ana', '--hours', '1');
    expect(await operator('delete-account', 'Ana', '--lift-sanctions')).toMatchObject({ code: 0 });
  }, 60_000);

  it('are not given by mistake', async () => {
    for (const args of [
      ['ban'],
      ['ban', 'Ana', 'Clara'],
      ['ban', 'Ana', '--hours', 'dois'],
      ['ban', 'Ana', '--hours=-1'],
      ['ban', 'Ana', '--account', 'github:1'],
      ['reports', 'Ana'],
      ['silence', 'Ana'],
      [],
    ])
      expect([args, (await operator(...args)).code]).toEqual([args, 2]);
    expect(await operator('mute', 'Ninguem')).toMatchObject({ code: 1, output: 'no such account\n' });
  }, 30_000);
});
