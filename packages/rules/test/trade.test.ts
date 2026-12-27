import { describe, expect, it } from 'vitest';
import { sellPrice } from '../src/index.ts';
import { Arena, carrying, contents, sketch } from './arena.ts';

const { map } = sketch('SB...', '.G...', '.....', '.....', '.....');

/** Someone at the counter of the bank or of the shop. */
function at(station: 'bank' | 'general_store', ...things: string[]) {
  const arena = new Arena(map);
  const ana = arena.add('ana', undefined, carrying(...things));
  arena.tick({ ana: { action: 'use', target: station } });
  expect(ana.window).toBe(station);
  return { arena, ana };
}
const full = (count: number) => Array(count).fill('1 bread');

describe('wearing', () => {
  it('swaps with what is there, even with no room left', () => {
    const arena = new Arena(map);
    const ana = arena.add('ana', undefined, carrying('1 deck_knife', ...full(27)));
    expect(arena.reasonFor('ana', { action: 'equip', slot: 0 })).toBeNull();
    ana.inventory.slots[0] = { item: 'deck_knife', quantity: 1 };
    expect(arena.reasonFor('ana', { action: 'equip', slot: 0 })).toBeNull();
    expect(contents(ana.equipment)).toEqual(['0: 1 deck_knife']);
    expect(ana.inventory.slots[0]?.item).toBe('deck_knife');
    expect(arena.reasonFor('ana', { action: 'unequip', slot: 'weapon' })).toBe('inventory_full');
    expect(contents(ana.equipment)).toEqual(['0: 1 deck_knife']);
  });

  it('refuses what cannot be worn and what is not there', () => {
    const arena = new Arena(map);
    arena.add('ana', undefined, carrying('1 bread'));
    expect(arena.reasonFor('ana', { action: 'equip', slot: 0 })).toBe('cannot_equip');
    expect(arena.reasonFor('ana', { action: 'equip', slot: 1 })).toBe('empty_slot');
    expect(arena.reasonFor('ana', { action: 'equip', slot: 9999 })).toBe('empty_slot');
    expect(arena.reasonFor('ana', { action: 'unequip', slot: 'head' })).toBe('empty_slot');
  });

  it('rearranges the inventory', () => {
    const arena = new Arena(map);
    const ana = arena.add('ana', undefined, carrying('1 bread', '1 hammer'));
    expect(arena.reasonFor('ana', { action: 'move', from: 0, to: 1 })).toBeNull();
    expect(arena.reasonFor('ana', { action: 'move', from: 0, to: 27 })).toBeNull();
    expect(contents(ana.inventory)).toEqual(['1: 1 bread', '27: 1 hammer']);
    expect(arena.reasonFor('ana', { action: 'move', from: 1, to: 28 })).toBe('empty_slot');
  });
});

describe('at the counter', () => {
  it('opens on arrival and closes on leaving', () => {
    const arena = new Arena(map);
    const ana = arena.add('ana', { x: 4, y: 4 });
    arena.tick({ ana: { action: 'use', target: 'bank' } });
    expect(ana.window).toBeNull();
    arena.rest();
    expect(ana.window).toBe('bank');
    expect(Math.max(Math.abs(ana.x - 1), Math.abs(ana.y))).toBe(1);
    arena.tick({ ana: { action: 'walk', target: { x: 4, y: 4 } } });
    expect(ana.window).toBeNull();
    expect(arena.reasonFor('ana', { action: 'use', target: 'casino' })).toBe('not_there');
  });

  it('serves only through the window that is open', () => {
    const { arena, ana } = at('bank', '1 bread', '100 coin');
    expect(arena.reasonFor('ana', { action: 'buy', item: 'bread', quantity: 1 })).toBe('not_there');
    expect(arena.reasonFor('ana', { action: 'sell', slot: 0, quantity: 1 })).toBe('not_there');
    arena.tick({ ana: { action: 'close' } });
    expect(ana.window).toBeNull();
    expect(arena.reasonFor('ana', { action: 'deposit', slot: 0, quantity: 1 })).toBe('not_there');
    expect(arena.reasonFor('ana', { action: 'withdraw', slot: 0, quantity: 1 })).toBe('not_there');
  });
});

describe('the bank', () => {
  it('gathers the same item in one space and gives back what fits', () => {
    const { arena, ana } = at('bank', ...full(5));
    arena.tick({ ana: { action: 'deposit', slot: 2, quantity: 3 } });
    expect(contents(ana.inventory)).toHaveLength(2);
    expect(contents(ana.bank)).toEqual(['0: 3 bread']);
    arena.tick({ ana: { action: 'deposit', slot: ana.inventory.slots.findIndex(Boolean), quantity: 99 } });
    expect(contents(ana.inventory)).toEqual([]);
    expect(contents(ana.bank)).toEqual(['0: 5 bread']);

    ana.bank.slots[0] = { item: 'bread', quantity: 10 };
    for (let slot = 4; slot < 28; slot++) ana.inventory.slots[slot] = { item: 'hammer', quantity: 1 };
    arena.tick({ ana: { action: 'withdraw', slot: 0, quantity: 10 } });
    expect(contents(ana.inventory).filter((line) => line.endsWith('bread'))).toHaveLength(4);
    expect(contents(ana.bank)).toEqual(['0: 6 bread']);
    expect(arena.reasonFor('ana', { action: 'withdraw', slot: 0, quantity: 1 })).toBe('inventory_full');
  });

  it('refuses a new item when its 200 spaces are taken, but adds to one it has', () => {
    const { arena, ana } = at('bank', '1 hammer', '1 bread');
    ana.bank.slots.fill({ item: 'x', quantity: 1 });
    ana.bank.slots[150] = { item: 'bread', quantity: 7 };
    expect(arena.reasonFor('ana', { action: 'deposit', slot: 0, quantity: 1 })).toBe('bank_full');
    expect(arena.reasonFor('ana', { action: 'deposit', slot: 1, quantity: 1 })).toBeNull();
    expect(ana.bank.slots[150]).toEqual({ item: 'bread', quantity: 8 });
    expect(contents(ana.inventory)).toEqual(['0: 1 hammer']);
  });

  it('writes nothing in the ledger: the things have the same owner', () => {
    const { arena, ana } = at('bank', '10 coin');
    arena.tick({ ana: { action: 'deposit', slot: 0, quantity: 4 } });
    arena.tick({ ana: { action: 'withdraw', slot: 0, quantity: 1 } });
    expect(contents(ana.inventory)).toEqual(['0: 7 coin']);
    expect(ana.ledger).toEqual([]);
  });
});

describe('the shop', () => {
  it('sells at the reference value and pays 40% of it per unit, rounded down', () => {
    const { arena, ana } = at('general_store', '30 coin');
    arena.tick({ ana: { action: 'buy', item: 'deck_knife', quantity: 3 } });
    expect(contents(ana.inventory)).toEqual([
      '0: 6 coin',
      '1: 1 deck_knife',
      '2: 1 deck_knife',
      '3: 1 deck_knife',
    ]);
    expect(ana.ledger.map(({ from, to, item, quantity }) => [from, to, item, quantity])).toEqual([
      ['character', 'shop', 'coin', 24],
      ['shop', 'character', 'deck_knife', 3],
    ]);
    arena.tick({ ana: { action: 'sell', slot: 2, quantity: 10 } });
    expect(contents(ana.inventory)).toEqual(['0: 15 coin']);
    expect(ana.ledger.slice(2).map(({ from, to, item, quantity }) => [from, to, item, quantity])).toEqual([
      ['character', 'shop', 'deck_knife', 3],
      ['shop', 'character', 'coin', 9],
    ]);
  });

  it('never pays more than it charges', () => {
    expect([sellPrice('bread'), sellPrice('deck_knife'), sellPrice('coin')]).toEqual([1, 3, 0]);
  });

  it('refuses a purchase that cannot be paid or carried in full, changing nothing', () => {
    const { arena, ana } = at('general_store', '9 coin', ...full(26));
    const before = contents(ana.inventory);
    expect(arena.reasonFor('ana', { action: 'buy', item: 'bread', quantity: 3 })).toBe('not_enough_coins');
    expect(arena.reasonFor('ana', { action: 'buy', item: 'bread', quantity: 2 })).toBe('inventory_full');
    expect(contents(ana.inventory)).toEqual(before);
    expect(ana.ledger).toEqual([]);
  });

  it('lets the goods take the space of the last coins', () => {
    const { arena, ana } = at('general_store', '4 coin', ...full(27));
    expect(arena.reasonFor('ana', { action: 'buy', item: 'bread', quantity: 1 })).toBeNull();
    expect(ana.inventory.slots[0]).toEqual({ item: 'bread', quantity: 1 });
  });

  it('deals only in what it lists, and never in coins', () => {
    const { arena } = at('general_store', '99 coin');
    for (const item of ['coin', 'constructor', 'nonsense']) {
      expect(arena.reasonFor('ana', { action: 'buy', item, quantity: 1 })).toBe('not_sold');
    }
    expect(arena.reasonFor('ana', { action: 'sell', slot: 0, quantity: 1 })).toBe('not_sold');
  });
});
