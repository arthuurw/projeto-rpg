import { COIN, items, shops } from '@rpg/content';
import { expect, it } from 'vitest';
import {
  type Action,
  type Change,
  isLive,
  type LedgerLine,
  type MarketOp,
  matchOffers,
  type Offer,
  outcome,
  type Player,
  type Snapshot,
  type Stack,
  snapshotOf,
} from '../src/index.ts';
import { Arena, carrying, sketch } from './arena.ts';

/** Repeatable numbers in [0, 1), so that a failure can be run again. */
function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Totals = Record<string, number>;
const count = (totals: Totals, item: string, quantity: number) => {
  totals[item] = (totals[item] ?? 0) + quantity;
};

/** What the database would hold: the last whole character and grave written, and every line of the ledger. */
class Records {
  readonly characters = new Map<string, Snapshot>();
  readonly graves = new Map<string, Stack[]>();
  readonly ledger: LedgerLine[] = [];

  write(player: Player, lines: readonly LedgerLine[] = []): void {
    this.characters.set(player.id, snapshotOf(player));
    this.ledger.push(...player.ledger.splice(0), ...lines);
  }

  /** What the database does to the offers, without the database. */
  readonly offers = new Map<string, { owner: string; offer: Offer }>();

  writeMarket(owner: string, op: MarketOp): void {
    if (op.kind === 'create') {
      const others = [...this.offers.values()].filter((other) => other.owner !== owner);
      const { offer, executions } = matchOffers(
        op.offer,
        others.map((other) => other.offer),
      );
      this.offers.set(offer.id, { owner, offer });
      for (const { resting, ledger } of executions) {
        (this.offers.get(resting.id) as { offer: Offer }).offer = resting;
        this.ledger.push(...ledger);
      }
      return;
    }
    const held = (this.offers.get(op.offer) as { offer: Offer }).offer;
    if (op.kind === 'collect') {
      // The server refuses the whole write otherwise.
      expect(held.items >= op.items && held.coins >= op.coins).toBe(true);
      held.items -= op.items;
      held.coins -= op.coins;
      return;
    }
    if (held.side === 'sell') held.items += held.remaining;
    else held.coins += held.remaining * held.price;
    held.remaining = 0;
  }

  offersOf(player: string): Offer[] {
    return [...this.offers.values()]
      .filter(({ owner, offer }) => owner === player && isLive(offer))
      .map(({ offer }) => ({ ...offer }));
  }

  writeChange({ players, grave, ledger, market }: Change): void {
    if (market) this.writeMarket((players[0] as Player).id, market);
    for (const player of players) this.write(player);
    if (grave)
      this.graves.set(
        grave.id,
        outcome(grave.contents).flatMap((stack) => stack ?? []),
      );
    this.ledger.push(...ledger);
  }

  /** For each character and grave, what is left of what came in after what went out. */
  check(): void {
    for (const [id, { stacks }] of this.characters) this.checkOwner('character', id, stacks);
    for (const [id, stacks] of this.graves) this.checkOwner('grave', id, stacks);
    for (const [id, { offer }] of this.offers) {
      const { side, item, price, remaining, items: waiting, coins } = offer;
      const held: Stack[] = [
        { item, quantity: waiting + (side === 'sell' ? remaining : 0) },
        { item: COIN, quantity: coins + (side === 'buy' ? remaining * price : 0) },
      ].filter(({ quantity }) => quantity !== 0);
      this.checkOwner('offer', id, held);
    }
    const origins = this.ledger.flatMap(({ reason, origin }) => (reason === 'pick_up' ? [origin] : []));
    expect(new Set(origins).size).toBe(origins.length);
  }

  private checkOwner(kind: LedgerLine['from'], id: string, stacks: readonly Stack[]): void {
    const held: Totals = {};
    for (const { item, quantity } of stacks) count(held, item, quantity);
    const balance: Totals = {};
    for (const { item, quantity, from, fromId, to, toId } of this.ledger) {
      if (to === kind && toId === id) count(balance, item, quantity);
      if (from === kind && fromId === id) count(balance, item, -quantity);
    }
    const left = Object.fromEntries(Object.entries(balance).filter(([, quantity]) => quantity !== 0));
    expect(left, `${kind} ${id}`).toEqual(held);
  }
}

const seen = new Set<string>();
it.each(Array.from({ length: 40 }, (_, seed) => seed))(
  'nothing appears or vanishes off the books (seed %i)',
  (seed) => {
    const random = randomFrom(seed);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
    const below = (limit: number) => Math.floor(random() * limit);
    const { map } = sketch('SBQK..', '.G.M..', '......', 'F..O..', '......', 's..W.d');
    const arena = new Arena(map);
    arena.random = random;
    const records = new Records();
    const kit = carrying(
      '3 coin',
      '1 deck_knife',
      '1 bread',
      '400 coin',
      '1 plank_shield',
      '1 pickaxe',
      '1 hammer',
      '1 fishing_line',
      '1 lantern',
    );
    // Two piles of coins on purpose: nothing may assume there is one.
    const players = ['ana', 'bia', 'cid'].map((id) => arena.add(id, undefined, kit));
    for (const player of players) {
      player.quests.last_lamp = { step: 'lantern', count: 0 };
      const lines = kit.map(
        ({ item, quantity }): LedgerLine => ({
          item,
          quantity,
          reason: 'starter',
          from: 'game',
          fromId: null,
          to: 'character',
          toId: player.id,
          origin: null,
        }),
      );
      records.write(player, lines);
    }

    /** Those in a trade mostly get on with it; left to chance it would hardly ever be finished. */
    const orderOf = (player: Player): Action => {
      const { exchange, asked } = player;
      if (asked && random() < 0.7) return { action: 'trade', target: asked.by };
      // Whoever is at the counter of the market mostly stays to use it; offers would hardly ever cross.
      if (!exchange && player.window === 'market' && random() < 0.6) return atMarket();
      if (!exchange || random() < 0.05) return order();
      if (exchange.stage === 'offer' && random() < 0.5) {
        const item = pick(['coin', 'bread', 'copper_ore', 'deck_knife', 'plank_shield', 'hammer']);
        return { action: 'offer', item, quantity: pick([0, 1, 5, 1_000_000]) };
      }
      if (random() < 0.1) return { action: 'reopen_trade' };
      return { action: 'confirm', revision: exchange.revision };
    };

    const atMarket = (): Action => {
      const offer = () => pick([...records.offers.keys(), 'none']);
      return pick<() => Action>([
        () => ({
          action: 'create_offer',
          side: pick(['buy', 'sell'] as const),
          item: pick(['bread', 'bread', 'deck_knife']),
          quantity: pick([1, 2, 5]),
          price: pick([3, 60, 60, 120]),
        }),
        () => ({ action: 'collect', offer: offer() }),
        () => ({ action: 'collect', offer: offer() }),
        () => ({ action: 'cancel_offer', offer: offer() }),
      ])();
    };

    const order = (): Action => {
      const slot = below(30);
      const quantity = pick([1, 5, 10, 1_000_000]);
      return pick<() => Action>([
        () => ({ action: 'walk', target: { x: below(6), y: below(6) } }),
        () => ({ action: 'drop', slot }),
        () => ({ action: 'drop', slot: below(6) }),
        () => ({ action: 'pick_up', target: pick([...arena.world.ground.keys(), 'g0']) }),
        () => ({ action: 'pick_up', target: pick([...arena.world.ground.keys(), 'g0']) }),
        () => ({ action: 'use', target: pick(['bank', 'general_store']) }),
        () => ({ action: 'move', from: slot, to: below(30) }),
        () => ({ action: 'equip', slot }),
        () => ({ action: 'unequip', slot: pick(['weapon', 'shield', 'head', 'body']) }),
        () => ({ action: 'deposit', slot, quantity }),
        () => ({ action: 'withdraw', slot: below(5), quantity }),
        () => ({ action: 'buy', item: pick([...(shops.general_store?.sells ?? []), COIN]), quantity }),
        () => ({ action: 'sell', slot, quantity }),
        () => ({ action: 'gather', target: pick(['copper_vein_3', 'sardine_shoal_3']) }),
        () => ({ action: 'gather', target: pick(['copper_vein_3', 'sardine_shoal_3']) }),
        () => ({ action: 'use', target: pick(['forge', 'stove']) }),
        () => ({ action: 'attack', target: pick([...arena.world.monsters.keys()]) }),
        () => ({ action: 'attack', target: pick([...arena.world.monsters.keys()]) }),
        () => ({ action: 'eat', slot: below(8) }),
        () => ({ action: 'use', target: 'quiteria' }),
        () => ({ action: 'use', target: 'market' }),
        () => ({ action: 'quest', quest: 'last_lamp' }),
        () => ({ action: 'quest', quest: 'last_lamp' }),
        () => ({ action: 'use', target: 'forge' }),
        () => ({ action: 'produce', recipe: 'copper_bar', quantity: pick([1, 5]) }),
        () => ({ action: 'trade', target: pick(['ana', 'bia', 'cid']) }),
        () => ({ action: 'open_grave', target: pick([...arena.world.graves.keys(), 'none']) }),
        () => ({ action: 'open_grave', target: pick([...arena.world.graves.keys(), 'none']) }),
        () => ({
          action: 'produce',
          recipe: pick(['copper_bar', 'copper_sword', 'cooked_sardine', 'lantern']),
          quantity,
        }),
      ])();
    };

    for (let tick = 0; tick < 1500; tick++) {
      const orders = Object.fromEntries(
        players.filter(() => random() < 0.35).map((player) => [player.id, orderOf(player)]),
      );
      for (const change of arena.tick(orders).changes) {
        // One in five is never written down; the others at once, though the game hears of it later.
        const written = random() < 0.8;
        if (written) records.writeChange(change);
        Object.assign(change, { written });
      }
      if (random() < 0.5) {
        for (const change of arena.pending.splice(0)) arena.settleOne(change, Reflect.get(change, 'written'));
      }
      // Heard from the database, sooner or later.
      for (const player of players) player.offers = records.offersOf(player.id);
      for (const player of players) if (!player.change && random() < 0.05) records.write(player);
      // Few would last long enough to run out by themselves.
      for (const grave of arena.world.graves.values()) if (random() < 0.01) grave.expiresAt = 0;
      records.check();
      for (const { inventory, equipment, bank } of players) {
        for (const { slots } of [inventory, equipment, bank]) {
          for (const stack of slots) if (stack) expect(stack.quantity).toBeGreaterThan(0);
        }
      }
    }
    for (const { reason } of records.ledger) seen.add(reason);
    expect(Object.keys(items)).toContain(COIN);
  },
);

it('went through every way things have of changing hands', () => {
  expect([...seen].sort()).toEqual([
    'buy',
    'collect',
    'death',
    'drop',
    'eat',
    'gather',
    'grave_expired',
    'loot',
    'match',
    'offer',
    'pick_up',
    'produce',
    'quest',
    'reclaim',
    'sell',
    'starter',
    'tax',
    'trade',
  ]);
});
