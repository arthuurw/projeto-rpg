import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { worldMap } from '@rpg/content';
import type { Held, Intent, PrivateState, ServerMessage, TickMessage } from '@rpg/protocol';
import type { Action } from '@rpg/rules';
import pg from 'pg';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Account } from '../../../tools/player.ts';
import { type RunningServer, startServer } from '../../../tools/server-process.ts';
import { audit } from '../src/db/characters.ts';
import { newPlayer, play, startWorld, type World } from './harness.ts';
import { type InspectedDatabase, inspect } from './inspect.ts';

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

/** Someone in the world, with what a browser would keep about them. */
async function someone(url = world.url, account?: Account) {
  const who = account ?? (await newPlayer(url));
  const client = await play(url, who);
  let seq = 0;
  const latest = <Part extends keyof PrivateState>(part: Part) =>
    client.messages
      .flatMap((message) => {
        const you = message.type === 'welcome' || message.type === 'tick' ? message.you : undefined;
        return you?.[part] === undefined ? [] : [you[part]];
      })
      .at(-1);
  const self = {
    ...client,
    account: who,
    inventory: () => list(latest('inventory')),
    equipment: () => list(latest('equipment')),
    bank: () => list(latest('bank')),
    window: () => latest('window'),
    ground: () => onGround(client.messages),
    reasons: () =>
      client.messages.flatMap((message) => (message.type === 'rejected' ? [message.reason] : [])),
    /** Gives an order and waits for the tick that took it. */
    async order(action: Action): Promise<void> {
      const number = ++seq;
      client.socket.send(JSON.stringify({ type: 'intent', seq: number, ...action } satisfies Intent));
      await vi.waitFor(() => expect(ticksOf(client.messages).some(({ ack }) => ack === number)).toBe(true), {
        timeout: 5000,
        interval: 20,
      });
    },
  };
  return self;
}

const ticksOf = (messages: ServerMessage[]) => messages.filter((m): m is TickMessage => m.type === 'tick');
const list = (held: Held[] | undefined) =>
  (held ?? []).map(({ quantity, item, locked }) => `${quantity} ${item}${locked ? ' (locked)' : ''}`);

/** Items the person can see lying around. */
function onGround(messages: ServerMessage[]) {
  const seen = new Map<string, string>();
  for (const message of messages) {
    if (message.type !== 'tick' && message.type !== 'welcome') continue;
    for (const thing of message.type === 'tick' ? message.enter : message.entities) {
      if (thing.kind === 'item') seen.set(thing.id, thing.item);
    }
    if (message.type === 'tick') for (const id of message.leave) seen.delete(id);
  }
  return [...seen].map(([id, item]) => ({ id, item }));
}

const eventually = (check: () => unknown, timeout = 5000) => vi.waitFor(check, { timeout, interval: 30 });
const reasons = () =>
  database.query(
    "SELECT reason, item, quantity::int FROM value_ledger WHERE reason <> 'starter' ORDER BY id",
  );
const differences = async () => {
  const client = new pg.Client(world.database.url);
  await client.connect();
  try {
    return await audit(client);
  } finally {
    await client.end();
  }
};

const KIT = ['1 deck_knife', '1 bread', '1 bread', '1 bread', '25 coin'];

describe('having things', () => {
  it('gives a newcomer the starter kit, on the books', async () => {
    const ana = await someone();
    expect(ana.inventory()).toEqual(KIT);
    expect(
      await database.query('SELECT reason, from_kind, to_id, item, quantity::int FROM value_ledger'),
    ).toHaveLength(5);
    expect(await differences()).toEqual([]);
  });

  it('keeps what one wears, carries and stores, also after a restart', async () => {
    const ana = await someone();
    await ana.order({ action: 'equip', slot: 0 });
    await ana.order({ action: 'use', target: 'bank' });
    await eventually(() => expect(ana.window()).toBe('bank'), 15_000);
    await ana.order({ action: 'deposit', slot: 1, quantity: 2 });
    expect([ana.equipment(), ana.bank(), ana.inventory()]).toEqual([
      ['1 deck_knife'],
      ['2 bread'],
      ['1 bread', '25 coin'],
    ]);
    await world.restart();
    const back = await someone(world.url, ana.account);
    expect([back.equipment(), back.inventory()]).toEqual([['1 deck_knife'], ['1 bread', '25 coin']]);
    await back.order({ action: 'use', target: 'bank' });
    await eventually(() => expect(back.bank()).toEqual(['2 bread']));
    expect(await differences()).toEqual([]);
  }, 30_000);

  it('refuses to load what it does not understand, touching nothing', async () => {
    const account = await newPlayer(world.url);
    await database.query("UPDATE item_stack SET item = 'relic' WHERE position = 0");
    await expect(play(world.url, account)).rejects.toThrow();
    expect(await database.query('SELECT version::int FROM character')).toEqual([{ version: 0 }]);
    expect(await database.query('SELECT FROM item_stack')).toHaveLength(5);
  });
});

describe('buying and selling', () => {
  it('trades at the shop, and the books match', async () => {
    const ana = await someone();
    await ana.order({ action: 'buy', item: 'bread', quantity: 1 });
    expect(ana.reasons()).toEqual(['not_there']);
    await ana.order({ action: 'use', target: 'general_store' });
    await eventually(() => expect(ana.window()).toBe('general_store'), 15_000);
    await ana.order({ action: 'buy', item: 'hammer', quantity: 1 });
    await ana.order({ action: 'sell', slot: 0, quantity: 1 });
    await ana.order({ action: 'buy', item: 'pickaxe', quantity: 1 });
    expect(ana.reasons()).toEqual(['not_there', 'not_enough_coins']);
    // 25 paid 15 for the hammer, which took the first free space, and got 3 for the knife.
    expect(ana.inventory()).toEqual(['1 bread', '1 bread', '1 bread', '13 coin', '1 hammer']);
    ana.socket.close();
    await eventually(async () => expect(await reasons()).toHaveLength(4));
    expect(await differences()).toEqual([]);
  }, 30_000);
});

describe('from hand to hand', () => {
  it('goes from one person to another over the ground, never being in both', async () => {
    const ana = await someone();
    const bia = await someone();
    await ana.order({ action: 'drop', slot: 4 });
    await eventually(() => expect(ana.ground()).toMatchObject([{ item: 'coin' }]));
    expect(ana.inventory()).toEqual(KIT.slice(0, 4));
    expect(bia.ground()).toEqual([]);
    const [coins] = ana.ground();
    await bia.order({ action: 'pick_up', target: coins?.id ?? '' });
    expect(bia.reasons()).toEqual(['not_there']);
    expect(await reasons()).toEqual([{ reason: 'drop', item: 'coin', quantity: 25 }]);
    expect(await differences()).toEqual([]);

    await eventually(() => expect(bia.ground()).toMatchObject([{ item: 'coin' }]), 65_000);
    await bia.order({ action: 'pick_up', target: coins?.id ?? '' });
    await eventually(() => expect(bia.inventory()).toContain('50 coin'), 10_000);
    await eventually(() => expect(ana.ground()).toEqual([]));
    const lines = await database.query(
      "SELECT reason, change_id, origin FROM value_ledger WHERE reason <> 'starter' ORDER BY id",
    );
    expect(lines).toHaveLength(2);
    expect(lines[1]?.origin).toBe(lines[0]?.change_id);
    expect(await differences()).toEqual([]);
  }, 90_000);

  it('cannot be picked up twice, even if the server were wrong', async () => {
    const insert = `INSERT INTO value_ledger (change_id, reason, from_kind, to_kind, to_id, item, quantity, origin)
      VALUES (gen_random_uuid(), 'pick_up', 'ground', 'character', '1', 'coin', 1, '6f1f8a52-6c1e-4f0e-9c80-0f6d3d1f6a11')`;
    await database.query(insert);
    await expect(database.query(insert)).rejects.toThrow('value_ledger_picked_once');
    await expect(database.query('UPDATE value_ledger SET quantity = 2')).rejects.toThrow('never edited');
    await expect(database.query('DELETE FROM value_ledger')).rejects.toThrow('never edited');
  });

  it('waits for a database that is away, and writes the drop once', async () => {
    const ana = await someone();
    const blocker = new pg.Client(world.database.url);
    await blocker.connect();
    await blocker.query('BEGIN; LOCK TABLE value_ledger IN EXCLUSIVE MODE');
    await ana.order({ action: 'drop', slot: 4 });
    await eventually(() => expect(ana.inventory()).toContain('25 coin (locked)'));
    await database.killWriter();
    await ana.order({ action: 'equip', slot: 0 });
    expect(ana.equipment()).toEqual(['1 deck_knife']);
    expect(ana.ground()).toEqual([]);
    await blocker.query('COMMIT');
    await blocker.end();
    await eventually(() => expect(ana.ground()).toMatchObject([{ item: 'coin' }]), 15_000);
    expect(await reasons()).toEqual([{ reason: 'drop', item: 'coin', quantity: 25 }]);
    expect(await differences()).toEqual([]);
  }, 30_000);
});

describe('when the database refuses a write for good', () => {
  /** The next save of a character takes a while and is then refused, once. */
  const refuseNextSave = () =>
    database.query(`
      CREATE SEQUENCE saves;
      CREATE FUNCTION refuse_once() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF nextval('saves') = 1 THEN
          PERFORM pg_sleep(1);
          RAISE EXCEPTION 'no' USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER refuse_once BEFORE UPDATE ON character FOR EACH ROW EXECUTE FUNCTION refuse_once();`);

  async function sellsTheKnife() {
    const ana = await someone();
    await ana.order({ action: 'use', target: 'general_store' });
    await eventually(() => expect(ana.window()).toBe('general_store'), 15_000);
    await ana.order({ action: 'sell', slot: 0, quantity: 1 });
    expect(ana.inventory()).toContain('28 coin');
    return ana;
  }

  it('keeps what the books say with what everyone has, whatever is written next', async () => {
    const ana = await sellsTheKnife();
    await refuseNextSave();
    await eventually(async () => {
      const [saves] = await database.query<{ called: boolean }>('SELECT is_called AS called FROM saves');
      expect(saves?.called).toBe(true);
    }, 35_000);
    await ana.order({ action: 'drop', slot: 1 });
    await eventually(() => expect(ana.ground()).toHaveLength(1), 10_000);
    expect(await differences()).toEqual([]);
    const stored = await database.query("SELECT quantity::int FROM item_stack WHERE item = 'coin'");
    expect(stored).toEqual([{ quantity: 28 }]);
  }, 70_000);

  it('does not lose what someone did before leaving', async () => {
    const ana = await sellsTheKnife();
    await refuseNextSave();
    ana.socket.close();
    await ana.closed;
    await new Promise((resolve) => setTimeout(resolve, 2500));
    const back = await someone(world.url, ana.account);
    expect(back.inventory()).toContain('28 coin');
    expect(await world.server.stop()).toBe(true);
    expect(await differences()).toEqual([]);
    const stored = await database.query("SELECT quantity::int FROM item_stack WHERE item = 'coin'");
    expect(stored).toEqual([{ quantity: 28 }]);
  }, 40_000);
});

describe('when the server is killed', () => {
  it('never leaves more than there was, whatever it was doing', async () => {
    await world.server.stop();
    const env = { ...world.env, PORT: '0' };
    let server: RunningServer = await startServer({ env });
    const accounts = await Promise.all(Array.from({ length: 4 }, () => newPlayer(server.url)));
    const total = async () => {
      const sums = await database.query<{ item: string; quantity: number }>(
        'SELECT item, sum(quantity)::int AS quantity FROM item_stack GROUP BY item ORDER BY item',
      );
      return Object.fromEntries(sums.map(({ item, quantity }) => [item, quantity]));
    };
    let before = await total();
    expect(before).toEqual({ bread: 12, coin: 100, deck_knife: 4 });

    for (let round = 0; round < 8; round++) {
      const people = await Promise.all(accounts.map((account) => someone(server.url, account)));
      let going = true;
      const busy = people.map(async (person) => {
        while (going) {
          const [thing] = person.ground();
          const slot = Math.floor(Math.random() * 6);
          const action: Action = thing ? { action: 'pick_up', target: thing.id } : { action: 'drop', slot };
          await person.order(action).catch(() => {});
        }
      });
      // Anywhere within a few ticks, so that some fall before, during and after a write.
      await new Promise((resolve) => setTimeout(resolve, 1200 + Math.random() * 1500));
      await server.kill();
      going = false;
      for (const { socket } of people) socket.terminate();
      await Promise.all(busy);
      expect(await differences()).toEqual([]);
      const after = await total();
      for (const [item, quantity] of Object.entries(after))
        expect(quantity).toBeLessThanOrEqual(before[item] ?? 0);
      before = after;
      server = await startServer({ env });
    }
    const written = await reasons();
    expect(written.some(({ reason }) => reason === 'drop')).toBe(true);
    expect(written.some(({ reason }) => reason === 'pick_up')).toBe(true);
    await server.stop();
  }, 120_000);

  it('stops with 1, writing nothing more, when another server took over', async () => {
    await world.server.stop();
    const server = await startServer({ env: { ...world.env, PORT: '0' } });
    const ana = await someone(server.url, await newPlayer(server.url));
    await database.query('UPDATE server_epoch SET epoch = epoch + 1');
    await database.killWriter();
    expect(await server.exited).toBe(1);
    ana.socket.terminate();
    expect(await database.query('SELECT version::int FROM character')).toEqual([{ version: 0 }]);
  }, 20_000);
});

describe('the audit command', () => {
  const run = () =>
    new Promise<{ code: number | null; output: string }>((resolve) => {
      const script = fileURLToPath(new URL('../src/operator.ts', import.meta.url));
      const child = spawn(process.execPath, [script, 'audit'], {
        env: { ...process.env, DATABASE_URL: world.database.url },
      });
      let output = '';
      child.stdout.on('data', (chunk) => {
        output += chunk;
      });
      child.once('close', (code) => resolve({ code, output }));
    });

  it('finds what appeared or vanished off the books', async () => {
    await newPlayer(world.url);
    expect(await run()).toEqual({ code: 0, output: 'every item is accounted for\n' });
    await database.query("UPDATE item_stack SET quantity = 26 WHERE item = 'coin'");
    await database.query("DELETE FROM item_stack WHERE item = 'deck_knife'");
    const { code, output } = await run();
    expect(code).toBe(1);
    expect(output).toContain('coin: has 26, the ledger says 25');
    expect(output).toContain('deck_knife: has 0, the ledger says 1');
  });
});

it('has a bank and a shop within reach of the plaza', () => {
  for (const { x, y } of worldMap.stations) {
    expect(Math.hypot(x - worldMap.spawn.x, y - worldMap.spawn.y)).toBeLessThan(12);
  }
});
