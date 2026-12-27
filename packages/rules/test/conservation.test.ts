import { COIN, items, shops } from '@rpg/content';
import { expect, it } from 'vitest';
import { type Action, type LedgerLine, type Player, type Snapshot, snapshotOf } from '../src/index.ts';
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

/** What the database would hold: the last whole character written, and every line of the ledger. */
class Records {
  readonly characters = new Map<string, Snapshot>();
  readonly ledger: LedgerLine[] = [];

  write(player: Player, lines: readonly LedgerLine[]): void {
    this.characters.set(player.id, snapshotOf(player));
    this.ledger.push(...player.ledger.splice(0), ...lines);
  }

  /** For each character, what is left of what came in after what went out. */
  check(): void {
    for (const [id, { stacks }] of this.characters) {
      const held: Totals = {};
      for (const { item, quantity } of stacks) count(held, item, quantity);
      const balance: Totals = {};
      for (const { item, quantity, from, fromId, to, toId } of this.ledger) {
        if (to === 'character' && toId === id) count(balance, item, quantity);
        if (from === 'character' && fromId === id) count(balance, item, -quantity);
      }
      const left = Object.fromEntries(Object.entries(balance).filter(([, quantity]) => quantity !== 0));
      expect(left).toEqual(held);
    }
    const origins = this.ledger.flatMap(({ reason, origin }) => (reason === 'pick_up' ? [origin] : []));
    expect(new Set(origins).size).toBe(origins.length);
  }
}

it.each(Array.from({ length: 40 }, (_, seed) => seed))(
  'nothing appears or vanishes off the books (seed %i)',
  (seed) => {
    const random = randomFrom(seed);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
    const below = (limit: number) => Math.floor(random() * limit);
    const { map } = sketch('SB....', '.G.M..', '......', 'F..O..', '......', '...W..');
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
    );
    // Two piles of coins on purpose: nothing may assume there is one.
    const players = ['ana', 'bia', 'cid'].map((id) => arena.add(id, undefined, kit));
    for (const player of players) {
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
        () => ({
          action: 'produce',
          recipe: pick(['copper_bar', 'copper_sword', 'cooked_sardine']),
          quantity,
        }),
      ])();
    };

    for (let tick = 0; tick < 900; tick++) {
      const orders = Object.fromEntries(players.filter(() => random() < 0.35).map(({ id }) => [id, order()]));
      for (const change of arena.tick(orders).changes) {
        // One in five is never written down; the others at once, though the game hears of it later.
        const written = random() < 0.8;
        if (written) for (const player of change.players) records.write(player, change.ledger);
        Object.assign(change, { written });
      }
      if (random() < 0.5) {
        for (const change of arena.pending.splice(0)) arena.settleOne(change, Reflect.get(change, 'written'));
      }
      for (const player of players) if (!player.change && random() < 0.05) records.write(player, []);
      records.check();
      for (const { inventory, equipment, bank } of players) {
        for (const { slots } of [inventory, equipment, bank]) {
          for (const stack of slots) if (stack) expect(stack.quantity).toBeGreaterThan(0);
        }
      }
    }
    expect(records.ledger.some(({ reason }) => reason === 'gather')).toBe(true);
    expect(Object.keys(items)).toContain(COIN);
  },
);
