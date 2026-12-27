import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Account } from '../../../tools/player.ts';
import { startServer } from '../../../tools/server-process.ts';
import { resumeGraves } from '../src/db/graves.ts';
import { Writer } from '../src/db/writer.ts';
import { Keeper } from '../src/keeper.ts';
import { newPlayer, startWorld, type World } from './harness.ts';
import { type InspectedDatabase, inspect } from './inspect.ts';
import { auditOf, enter } from './person.ts';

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

const eventually = (check: () => unknown, timeout = 20_000) => vi.waitFor(check, { timeout, interval: 30 });
const place = (x: number, y: number, health: number | null) =>
  database.query('UPDATE character SET x = $1, y = $2, health = $3', [x, y, health]);
const buried = () =>
  database.query<{ item: string; quantity: number }>(
    'SELECT item, quantity::int FROM grave_item ORDER BY position',
  );
const minutesLeft = async () => {
  const [row] = await database.query<{ left: number }>(
    'SELECT extract(epoch FROM expires_at - now())::int / 60.0 AS left FROM grave',
  );
  return Number(row?.left);
};

/** Someone whose character was left with no health in the plaza: the death is seen to on arrival. */
async function dying(url = world.url): Promise<Account> {
  const account = await newPlayer(url);
  await place(45, 47, 0);
  return account;
}

describe('fighting', () => {
  it('beats a monster, keeps what it left, and is as hurt and as skilled on coming back', async () => {
    const account = await newPlayer(world.url);
    await place(66, 47, null);
    const ana = await enter(world.url, account);
    await ana.order({ action: 'equip', slot: 0 });
    await ana.order({ action: 'attack', target: 'mdrowned_deckhand_1' });
    await eventually(() => expect(ana.ground().length).toBeGreaterThan(0), 120_000);
    const [loot] = ana.ground();
    await ana.order({ action: 'style', style: 'strength' });
    await ana.order({ action: 'pick_up', target: loot?.id ?? '' });
    await eventually(async () => {
      const lines = await database.query("SELECT origin FROM value_ledger WHERE reason = 'pick_up'");
      expect(lines).toHaveLength(1);
    });
    const { skills, health } = ana;
    expect(skills().attack).toBe(6 * 20);
    await new Promise((resolve) => setTimeout(resolve, 11_000));
    const hurt = health();
    await world.restart();
    const back = await enter(world.url, account);
    expect([back.skills(), back.health(), back.style()]).toEqual([skills(), hurt, 'strength']);
    expect(await auditOf(world.database.url)).toEqual([]);
  }, 180_000);
});

describe('dying', () => {
  it('buries what is lost with the character, and gives it back once', async () => {
    const ana = await enter(world.url, await dying());
    await eventually(() => expect(ana.graves()).toHaveLength(1));
    expect(ana.health()).toEqual({ now: 10, max: 10 });
    // A knife and two of the breads stay; the rest is worth less.
    expect(ana.inventory()).toHaveLength(3);
    expect(await buried()).toEqual([
      { item: 'bread', quantity: 1 },
      { item: 'coin', quantity: 25 },
    ]);
    expect(await minutesLeft()).toBeGreaterThan(14);
    expect(await auditOf(world.database.url)).toEqual([]);

    const bia = await enter(world.url, await newPlayer(world.url));
    const [grave] = ana.graves();
    const open = { action: 'open_grave', target: grave?.id ?? '' } as const;
    await bia.order(open);
    expect([bia.reasons(), bia.graves()]).toEqual([['not_there'], []]);

    await ana.order(open);
    await eventually(() => expect(ana.graves()).toEqual([]));
    expect(ana.inventory()).toHaveLength(5);
    expect(await database.query('SELECT FROM grave')).toEqual([]);
    expect(await auditOf(world.database.url)).toEqual([]);
  }, 60_000);

  it('is tried again when the database refuses it, with nothing lost meanwhile', async () => {
    await database.query(`
      CREATE SEQUENCE graves;
      CREATE FUNCTION refuse_once() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF nextval('graves') = 1 THEN RAISE EXCEPTION 'no' USING ERRCODE = '23514'; END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER refuse_once BEFORE INSERT ON grave FOR EACH ROW EXECUTE FUNCTION refuse_once();`);
    const ana = await enter(world.url, await dying());
    await ana.order({ action: 'walk', target: { x: 40, y: 47 } });
    expect(ana.reasons()).toEqual(['dead']);
    expect([ana.inventory().length, ana.health()?.now]).toEqual([5, 0]);
    await eventually(() => expect(ana.graves()).toHaveLength(1), 45_000);
    expect(await auditOf(world.database.url)).toEqual([]);
  }, 60_000);
});

describe('graves', () => {
  it('do not lose the time during which there was no server', async () => {
    await enter(world.url, await dying());
    await eventually(async () => expect(await buried()).toHaveLength(2));
    await world.server.stop();
    await database.query("UPDATE grave SET expires_at = now() - interval '50 minutes'");
    await database.query("UPDATE server_epoch SET seen_at = now() - interval '1 hour'");
    await world.restart();
    expect(await minutesLeft()).toBeGreaterThan(9);
    expect(await minutesLeft()).toBeLessThan(11);
    // Starting again right away gives nothing more.
    await world.restart();
    expect(await minutesLeft()).toBeLessThan(11);
  }, 30_000);

  it('keep, through a restart, the time given back after an outage of the database', async () => {
    await enter(world.url, await dying());
    await eventually(async () => expect(await buried()).toHaveLength(2));
    await world.server.stop();
    const [grave] = await database.query<{ id: string }>('SELECT id FROM grave');
    // As it is after an outage of 16 minutes that the running server gave back in its memory.
    await database.query("UPDATE grave SET expires_at = now() - interval '1 minute'");
    const writer = await Writer.open({ connectionString: world.database.url, onLost() {} });
    const keeper = new Keeper(writer);
    keeper.extendGraves([{ id: grave?.id ?? '', lastsMs: 14 * 60_000 }]);
    keeper.extendGraves([{ id: grave?.id ?? '', lastsMs: 60_000 }]);
    await keeper.markSeen();
    const [resumed] = await keeper.resumeGraves();
    expect(resumed?.lastsMs).toBeGreaterThan(13 * 60_000);
    expect(resumed?.lastsMs).toBeLessThan(15 * 60_000);
    await writer.close(1000);
  }, 30_000);

  it('go away on time even if their owner is not there, on the books', async () => {
    const ana = await enter(world.url, await dying());
    await eventually(() => expect(ana.graves()).toHaveLength(1));
    await world.server.stop();
    await database.query("UPDATE grave SET expires_at = now() + interval '3 seconds'");
    await world.restart();
    await eventually(async () => expect(await database.query('SELECT FROM grave')).toEqual([]));
    const lines = await database.query(
      "SELECT item, quantity::int FROM value_ledger WHERE reason = 'grave_expired' ORDER BY item",
    );
    expect(lines).toEqual([
      { item: 'bread', quantity: 1 },
      { item: 'coin', quantity: 25 },
    ]);
    expect(await auditOf(world.database.url)).toEqual([]);
  }, 30_000);

  it('are written once when the answer to a change with nobody in it is lost', async () => {
    await world.server.stop();
    let armed = false;
    const writer = await Writer.open({
      connectionString: world.database.url,
      onLost() {},
      createClient(config) {
        const client = new pg.Client(config);
        const query = client.query.bind(client) as (...args: unknown[]) => Promise<unknown>;
        Object.assign(client, {
          query: async (...args: unknown[]) => {
            if (args[0] !== 'COMMIT' || !armed) return query(...args);
            armed = false;
            await query('COMMIT');
            await database.killWriter();
            throw new Error('connection reset');
          },
        });
        return client;
      },
    });
    const keeper = new Keeper(writer);
    const loot = (id: string) =>
      keeper.write({
        characters: [],
        change: {
          id,
          ledger: [
            {
              reason: 'loot',
              item: 'coin',
              quantity: 3,
              from: 'game',
              fromId: null,
              to: 'ground',
              toId: null,
              origin: null,
            },
          ],
        },
        grave: null,
        ended: null,
      });
    armed = true;
    expect(await loot(randomUUID())).toBe('written');
    expect(await loot(randomUUID())).toBe('written');
    expect(await database.query("SELECT FROM value_ledger WHERE reason = 'loot'")).toHaveLength(2);
    expect(await writer.enqueue(resumeGraves)).toEqual([]);
    await writer.close(1000);
  });
});

it('tells whoever was away that they fell, once', async () => {
  const account = await newPlayer(world.url);
  await database.query("DELETE FROM item_stack WHERE item = 'coin' OR position > 1");
  // Beside where a sailor appears.
  await place(80, 46, 6);
  const ana = await enter(world.url, account);
  await eventually(() =>
    expect(
      ana.messages.some(
        (message) => message.type === 'tick' && message.hits?.some(({ by }) => by.startsWith('m')),
      ),
    ).toBe(true),
  );
  ana.socket.close();
  await eventually(async () => {
    expect(await database.query('SELECT fell_away FROM character')).toEqual([{ fell_away: 'nothing' }]);
    expect(await database.query('SELECT FROM play_session WHERE ended_at IS NULL')).toEqual([]);
  }, 70_000);
  const told = async () => {
    const back = await enter(world.url, account);
    const [welcome] = back.messages;
    back.socket.close();
    await eventually(async () =>
      expect(await database.query('SELECT FROM play_session WHERE ended_at IS NULL')).toEqual([]),
    );
    return welcome?.type === 'welcome' && welcome.you.fell;
  };
  expect(await told()).toBe('nothing');
  expect(await told()).toBeUndefined();
}, 90_000);

it('leaves each thing in one place when the server is killed around a death', async () => {
  await world.server.stop();
  const env = { ...world.env, PORT: '0' };
  let server = await startServer({ env });
  const accounts = await Promise.all(Array.from({ length: 4 }, () => newPlayer(server.url)));
  const total = async () => {
    const sums = await database.query<{ item: string; quantity: number }>(
      `SELECT item, sum(quantity)::int AS quantity
       FROM (SELECT item, quantity FROM item_stack UNION ALL SELECT item, quantity FROM grave_item) AS every
       GROUP BY item ORDER BY item`,
    );
    return Object.fromEntries(sums.map(({ item, quantity }) => [item, quantity]));
  };
  const before = await total();
  expect(before).toEqual({ bread: 12, coin: 100, deck_knife: 4 });
  await server.kill();

  for (let round = 0; round < 9; round++) {
    await place(45, 47, 0);
    server = await startServer({ env });
    const people = await Promise.all(accounts.map((account) => enter(server.url, account)));
    let going = true;
    const busy = people.map(async (person) => {
      while (going) {
        const [grave] = person.graves();
        await person.order({ action: 'open_grave', target: grave?.id ?? 'none' }).catch(() => {});
      }
    });
    // At any moment around the writes, and at the end surely after somebody has fetched their things.
    if (round < 8) await new Promise((resolve) => setTimeout(resolve, 300 + Math.random() * 2500));
    else {
      await eventually(async () =>
        expect(
          await database.query("SELECT FROM value_ledger WHERE reason = 'reclaim' LIMIT 1"),
        ).toHaveLength(1),
      );
    }
    await server.kill();
    going = false;
    for (const { socket } of people) socket.terminate();
    await Promise.all(busy);
    expect(await auditOf(world.database.url)).toEqual([]);
    // Neither death nor its way back takes anything out of the world.
    expect(await total()).toEqual(before);
  }
  const reasons = await database.query<{ reason: string }>(
    'SELECT DISTINCT reason FROM value_ledger ORDER BY 1',
  );
  expect(reasons.map(({ reason }) => reason)).toEqual(['death', 'reclaim', 'starter']);
}, 180_000);
