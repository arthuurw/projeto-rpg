import { randomUUID } from 'node:crypto';
import type { MarketOffer, ServerMessage } from '@rpg/protocol';
import type { LedgerLine, Offer } from '@rpg/rules';
import pg from 'pg';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Account } from '../../../tools/player.ts';
import { deleteAccount } from '../src/db/accounts.ts';
import type { CharacterWrite } from '../src/db/characters.ts';
import type { OffersByCharacter } from '../src/db/market.ts';
import { Writer } from '../src/db/writer.ts';
import { Keeper } from '../src/keeper.ts';
import { newPlayer, startWorld, type World } from './harness.ts';
import { type InspectedDatabase, inspect } from './inspect.ts';
import { auditOf, enter } from './person.ts';

type Person = Awaited<ReturnType<typeof enter>>;

const eventually = (check: () => unknown, timeout = 10_000) => vi.waitFor(check, { timeout, interval: 30 });

describe('the market', { timeout: 40_000 }, () => {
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

  const open = async () => {
    await database.query("UPDATE switch SET off = false WHERE name = 'market'");
    await world.restart();
  };
  const offers = (person: Person): MarketOffer[] =>
    person.messages
      .flatMap((message) =>
        (message.type === 'welcome' || message.type === 'tick') && message.you?.market
          ? [message.you.market.offers]
          : [],
      )
      .at(-1) ?? [];
  const books = (person: Person) =>
    person.messages.filter((m): m is Extract<ServerMessage, { type: 'book' }> => m.type === 'book');
  const coins = (person: Person) =>
    person.inventory().reduce((sum, line) => {
      const [quantity, item] = line.split(' ');
      return item === 'coin' ? sum + Number(quantity) : sum;
    }, 0);
  const bread = (person: Person) => person.inventory().filter((line) => line.endsWith(' bread')).length;

  async function atCounter(account?: Account) {
    const person = await enter(world.url, account ?? (await newPlayer(world.url)));
    await person.order({ action: 'use', target: 'market' });
    await eventually(() => expect(person.window()).toBe('market'));
    return person;
  }
  const sell = (quantity: number, price: number) =>
    ({ action: 'create_offer', side: 'sell', item: 'bread', quantity, price }) as const;
  const buy = (quantity: number, price: number) =>
    ({ action: 'create_offer', side: 'buy', item: 'bread', quantity, price }) as const;
  const inBox = async () =>
    database.query<{ side: string; remaining: string; items: string; coins: string }>(
      'SELECT side, remaining, items, coins FROM market_offer ORDER BY created_at',
    );

  it('is born closed: nothing can be offered, and the window says so', async () => {
    const ana = await atCounter();
    await ana.order(sell(1, 5));
    await eventually(() => expect(ana.reasons()).toContain('switched_off'));
    ana.socket.send(JSON.stringify({ type: 'intent', seq: 90, action: 'browse', item: 'bread' }));
    await eventually(() => expect(ana.reasons().filter((r) => r === 'switched_off')).toHaveLength(2));
    expect(await inBox()).toEqual([]);
  });

  it('crosses offers while their owner is away, keeping the books', async () => {
    await open();
    const seller = await atCounter();
    await seller.order(sell(2, 10));
    await eventually(() => expect(offers(seller)).toMatchObject([{ side: 'sell', remaining: 2 }]));
    expect(bread(seller)).toBe(1);
    seller.socket.close();

    const buyer = await atCounter();
    // Offers 12 for what is on sale at 10: the difference comes back.
    await buyer.order(buy(2, 12));
    await eventually(() => expect(offers(buyer)).toMatchObject([{ remaining: 0, items: 2, coins: 4 }]));
    expect(coins(buyer)).toBe(1);
    await buyer.order({ action: 'collect', offer: offers(buyer)[0]?.id as string });
    await eventually(() => expect(offers(buyer)).toEqual([]));
    await eventually(() => expect(coins(buyer)).toBe(5));
    expect(bread(buyer)).toBe(5);

    const back = await atCounter(seller.account);
    await eventually(() => expect(offers(back)).toMatchObject([{ remaining: 0, coins: 20 }]));
    await back.order({ action: 'collect', offer: offers(back)[0]?.id as string });
    await eventually(() => expect(coins(back)).toBe(45));
    expect(await auditOf(world.database.url)).toEqual([]);
  });

  it('tells whoever is at the counter when their offer crosses, and takes the tax', async () => {
    await open();
    const seller = await atCounter();
    await seller.order(sell(1, 100));
    const buyer = await atCounter();
    buyer.socket.close();
    // Once they are written down, what they carry is read again from here when they come back.
    await eventually(async () => {
      const gone = await database.query('SELECT FROM play_session WHERE ended_at IS NOT NULL');
      expect(gone).toHaveLength(1);
    });
    await database.query(
      `WITH given AS (
         UPDATE item_stack SET quantity = quantity + 200 WHERE item = 'coin'
           AND character_id = (SELECT max(id) FROM character) RETURNING character_id
       ) INSERT INTO value_ledger (change_id, reason, from_kind, to_kind, to_id, item, quantity)
         SELECT gen_random_uuid(), 'starter', 'game', 'character', character_id::text, 'coin', 200 FROM given`,
    );
    const bia = await atCounter(buyer.account);
    await bia.order(buy(1, 100));
    await eventually(() => expect(offers(seller)).toMatchObject([{ remaining: 0, coins: 98 }]));
    const taxed = await database.query("SELECT quantity FROM value_ledger WHERE reason = 'tax'");
    expect(taxed).toEqual([{ quantity: '2' }]);
    expect(await auditOf(world.database.url)).toEqual([]);
  });

  it('gives back only what is left, once, however many times it is asked', async () => {
    await open();
    const seller = await atCounter();
    await seller.order(sell(3, 5));
    const buyer = await atCounter();
    await buyer.order(buy(1, 5));
    await eventually(() => expect(offers(seller)).toMatchObject([{ remaining: 2, coins: 5 }]));
    const id = offers(seller)[0]?.id as string;
    await seller.order({ action: 'cancel_offer', offer: id });
    await eventually(() => expect(offers(seller)).toMatchObject([{ remaining: 0, items: 2 }]));
    await seller.order({ action: 'cancel_offer', offer: id });
    // Two at once: the second meets the first still being written, or an empty box.
    for (const seq of [91, 92]) {
      seller.socket.send(JSON.stringify({ type: 'intent', seq, action: 'collect', offer: id }));
    }
    await seller.order({ action: 'collect', offer: id });
    await eventually(() => expect(offers(seller)).toEqual([]));
    await eventually(() => expect(bread(seller)).toBe(2));
    expect(coins(seller)).toBe(30);
    expect(await auditOf(world.database.url)).toEqual([]);
  });

  it('cancels and collects with the market closed again', async () => {
    await open();
    const seller = await atCounter();
    await seller.order(sell(2, 5));
    await eventually(() => expect(offers(seller)).toHaveLength(1));
    await database.query("UPDATE switch SET off = true WHERE name = 'market'");
    await world.restart();
    const back = await atCounter(seller.account);
    await eventually(() => expect(offers(back)).toHaveLength(1));
    const id = offers(back)[0]?.id as string;
    await back.order({ action: 'cancel_offer', offer: id });
    await eventually(() => expect(offers(back)).toMatchObject([{ items: 2 }]));
    await back.order({ action: 'collect', offer: id });
    await eventually(() => expect(offers(back)).toEqual([]));
    expect(await auditOf(world.database.url)).toEqual([]);
  });

  it('tells the best prices, without saying whose', async () => {
    await open();
    const seller = await atCounter();
    await seller.order(sell(1, 9));
    await seller.order(sell(1, 7));
    await eventually(() => expect(offers(seller)).toHaveLength(2));
    const buyer = await atCounter();
    await buyer.order(buy(1, 3));
    await buyer.order({ action: 'browse', item: 'bread' } as never);
    await eventually(() => expect(books(buyer)).toHaveLength(1));
    expect(books(buyer)[0]).toEqual({
      type: 'book',
      item: 'bread',
      buys: [{ price: 3, quantity: 1 }],
      sells: [
        { price: 7, quantity: 1 },
        { price: 9, quantity: 1 },
      ],
    });
  });

  it('withdraws the offers of an account that is deleted, and the books still close', async () => {
    await open();
    const seller = await atCounter();
    await seller.order(sell(2, 5));
    await eventually(async () => expect(await inBox()).toHaveLength(1));
    seller.socket.close();
    const queryable = {
      query: async (sql: string, values?: unknown[]) => {
        const rows = await database.query(sql, values);
        return { rows, rowCount: rows.length } as never;
      },
    };
    const [seen] = await database.query<{ name: string }>('SELECT name FROM character');
    expect(await deleteAccount(queryable, { name: seen?.name as string })).toBe('deleted');
    expect(await inBox()).toEqual([{ side: 'sell', remaining: '0', items: '2', coins: '0' }]);
    expect(await auditOf(world.database.url)).toEqual([]);
  });
});

describe('a market write whose answer is lost', () => {
  let database: InspectedDatabase;
  let writer: Writer;
  let armed: 'before' | 'after' | null;
  beforeEach(async () => {
    database = await inspect();
    armed = null;
    writer = await Writer.open({
      connectionString: database.url,
      onLost: () => {},
      createClient: (config) => {
        const client = new pg.Client(config);
        const query = client.query.bind(client) as (...args: unknown[]) => Promise<unknown>;
        Object.assign(client, {
          query: async (...args: unknown[]) => {
            const when = armed;
            if (args[0] !== 'COMMIT' || !when) return query(...args);
            armed = null;
            if (when === 'after') await query('COMMIT');
            await database.killWriter();
            throw new Error('connection reset');
          },
        });
        return client;
      },
    });
  });
  afterEach(async () => {
    await writer.close(1000);
    await database.drop();
  });

  it.each(['before', 'after'] as const)('takes effect exactly once, lost %s committing', async (when) => {
    const keeper = new Keeper(writer);
    const [made] = await database.query<{ id: string }>(
      "INSERT INTO account (provider, provider_id) VALUES ('github', '1') RETURNING id",
    );
    const account = made?.id as string;
    await keeper.create(account, 'Vendedora', null);
    const loaded = await keeper.load(account);
    if (!loaded) throw new Error('no character');
    const { id: characterId, xp, health, style, quests } = loaded;
    const written = (bread: number): CharacterWrite => ({
      characterId,
      ledger: [],
      snapshot: {
        x: 1,
        y: 1,
        xp,
        health,
        style,
        quests,
        stacks: [{ place: 'inventory', position: 0, item: 'bread', quantity: bread }],
      },
    });
    const offer: Offer = {
      id: randomUUID(),
      side: 'sell',
      item: 'bread',
      price: 5,
      quantity: 2,
      remaining: 2,
      items: 0,
      coins: 0,
      gross: 0,
      tax: 0,
    };
    const line = (reason: 'offer' | 'collect', from: 'character' | 'offer'): LedgerLine => ({
      reason,
      item: 'bread',
      quantity: 2,
      from,
      fromId: from === 'offer' ? offer.id : `p${characterId}`,
      to: from === 'offer' ? 'character' : 'offer',
      toId: from === 'offer' ? `p${characterId}` : offer.id,
      origin: null,
    });
    const told: OffersByCharacter[] = [];
    const tell = (offers: OffersByCharacter) => void told.push(offers);
    const write = (
      bread: number,
      op: Parameters<Keeper['write']>[0]['market'] extends infer M ? M : never,
      ledger: LedgerLine,
    ) =>
      keeper.write({
        characters: [written(bread)],
        change: { id: randomUUID(), ledger: [ledger] },
        grave: null,
        ended: null,
        market: op as NonNullable<typeof op>,
      });
    armed = when;
    expect(await write(1, { op: { kind: 'create', offer }, tell }, line('offer', 'character'))).toBe(
      'written',
    );
    expect(await database.query('SELECT FROM market_offer')).toHaveLength(1);
    expect(told.at(-1)?.get(characterId)).toMatchObject([{ remaining: 2 }]);

    await keeper.write({
      characters: [written(1)],
      change: { id: randomUUID(), ledger: [] },
      grave: null,
      ended: null,
      market: { op: { kind: 'cancel', offer: offer.id }, tell },
    });
    const collect = { op: { kind: 'collect', offer: offer.id, items: 2, coins: 0 } as const, tell };
    armed = when;
    expect(await write(3, collect, line('collect', 'offer'))).toBe('written');
    expect(told.at(-1)?.get(characterId)).toEqual([]);
    // Asked again, as from a window that did not hear: nothing is left, and the backpack is not written.
    expect(await write(5, collect, line('collect', 'offer'))).toBe('refused');
    const held = await database.query('SELECT quantity FROM item_stack WHERE character_id = $1', [
      characterId,
    ]);
    expect(held).toEqual([{ quantity: '3' }]);
  });
});
