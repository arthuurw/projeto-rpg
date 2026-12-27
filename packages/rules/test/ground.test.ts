import { describe, expect, it } from 'vitest';
import { canSeeItem, type Player, snapshotOf } from '../src/index.ts';
import { Arena, carrying, contents, sketch } from './arena.ts';

const { map } = sketch('S....', 'B....', '.....', '.....', '.....');
const drop = (slot: number) => ({ action: 'drop', slot }) as const;
const pickUp = (target: string) => ({ action: 'pick_up', target }) as const;

/** Someone who has just dropped what was in the first space, with it lying on the ground. */
function dropped(...things: string[]) {
  const arena = new Arena(map);
  const ana = arena.add('ana', undefined, carrying(...things));
  arena.tick({ ana: drop(0) });
  arena.settle();
  const [item] = arena.world.ground.values();
  if (!item) throw new Error('nothing on the ground');
  return { arena, ana, item };
}

describe('dropping', () => {
  it('puts the item on the ground only once it is written down', () => {
    const arena = new Arena(map);
    const ana = arena.add('ana', undefined, carrying('1 bread', '30 coin'));
    const [change] = arena.tick({ ana: drop(1) }).changes;
    expect(arena.world.ground.size).toBe(0);
    expect(contents(ana.inventory)).toEqual(['0: 1 bread', '1: 30 coin']);
    expect(snapshotOf(ana).stacks).toEqual(carrying('1 bread'));
    expect(change?.ledger).toEqual([
      {
        reason: 'drop',
        from: 'character',
        fromId: 'ana',
        to: 'ground',
        toId: null,
        item: 'coin',
        quantity: 30,
        origin: null,
      },
    ]);
    arena.settle();
    expect(contents(ana.inventory)).toEqual(['0: 1 bread']);
    expect([...arena.world.ground.values()]).toMatchObject([
      { item: 'coin', quantity: 30, x: 0, y: 0, owner: 'ana', origin: change?.id },
    ]);
  });

  it('gives it back to the same space when it could not be written down', () => {
    const arena = new Arena(map);
    const ana = arena.add('ana', undefined, carrying('1 bread', '1 hammer'));
    arena.tick({ ana: drop(1) });
    expect(arena.settle(false)).toEqual([{ player: 'ana', seq: 1, reason: 'not_saved' }]);
    expect(contents(ana.inventory)).toEqual(['0: 1 bread', '1: 1 hammer']);
    expect(arena.world.ground.size).toBe(0);
    arena.tick({ ana: drop(1) });
    arena.settle();
    expect(arena.world.ground.size).toBe(1);
  });

  it('locks the space meanwhile, against every way of using it', () => {
    const arena = new Arena(sketch('SB...', '.....', '.....', '.....', '.....').map);
    arena.add('ana', undefined, carrying('1 deck_knife', '1 bread'));
    arena.tick({ ana: { action: 'use', target: 'bank' } });
    arena.tick({ ana: drop(0) });
    expect(arena.reasonFor('ana', { action: 'equip', slot: 0 })).toBe('in_transit');
    expect(arena.reasonFor('ana', { action: 'move', from: 0, to: 5 })).toBe('in_transit');
    expect(arena.reasonFor('ana', { action: 'move', from: 1, to: 0 })).toBe('in_transit');
    expect(arena.reasonFor('ana', { action: 'deposit', slot: 0, quantity: 1 })).toBe('in_transit');
    expect(arena.reasonFor('ana', { action: 'move', from: 1, to: 2 })).toBeNull();
  });

  it('waits for the change under way before starting another', () => {
    const arena = new Arena(map);
    const ana = arena.add('ana', undefined, carrying('1 bread', '1 hammer'));
    arena.tick({ ana: drop(0) });
    const second = arena.tick({ ana: drop(1) });
    expect([...second.postponed]).toEqual(['ana']);
    expect(second.changes).toEqual([]);
    arena.settle();
    expect(arena.tick({ ana: drop(1) }).changes).toHaveLength(1);
    arena.settle();
    expect(contents(ana.inventory)).toEqual([]);
  });

  it('refuses an empty space, and everything while nothing can be written down', () => {
    const arena = new Arena(map);
    arena.add('ana', undefined, carrying('1 bread'));
    expect(arena.reasonFor('ana', drop(7))).toBe('empty_slot');
    arena.canChange = false;
    expect(arena.reasonFor('ana', drop(0))).toBe('busy');
  });
});

describe('on the ground', () => {
  it('is the secret of who dropped it for 100 ticks, and is gone after 300', () => {
    const { arena, ana, item } = dropped('1 hammer');
    const bia = arena.add('bia');
    const seenAfter = (ticks: number) => {
      while (arena.world.now < item.publicAt - 100 + ticks) arena.tick();
      const lying = arena.world.ground.get(item.id);
      return [ana, bia].map((viewer) => lying !== undefined && canSeeItem(arena.world, viewer, lying));
    };
    expect(seenAfter(0)).toEqual([true, false]);
    expect(seenAfter(99)).toEqual([true, false]);
    expect(seenAfter(100)).toEqual([true, true]);
    expect(seenAfter(299)).toEqual([true, true]);
    expect(seenAfter(300)).toEqual([false, false]);
  });

  it('answers the same about a secret item and one that never was', () => {
    const { arena, item } = dropped('1 hammer');
    const bia = arena.add('bia', { x: 3, y: 0 });
    expect(arena.reasonFor('bia', pickUp(item.id))).toBe('not_there');
    expect(arena.reasonFor('bia', pickUp('g999'))).toBe('not_there');
    expect(bia.path).toEqual([]);
  });
});

describe('picking up', () => {
  it('walks there, and has it once it is written down', () => {
    const { arena, ana, item } = dropped('1 hammer');
    ana.x = 4;
    expect(arena.tick({ ana: pickUp(item.id) }).changes).toEqual([]);
    const [change] = arena.tick().changes;
    expect(change?.ledger).toEqual([
      {
        reason: 'pick_up',
        from: 'ground',
        fromId: null,
        to: 'character',
        toId: 'ana',
        item: 'hammer',
        quantity: 1,
        origin: item.origin,
      },
    ]);
    expect(arena.world.ground.size).toBe(0);
    expect(contents(ana.inventory)).toEqual([]);
    expect(snapshotOf(ana).stacks).toEqual(carrying('1 hammer'));
    arena.settle();
    expect(contents(ana.inventory)).toEqual(['0: 1 hammer']);
  });

  it('goes back to the ground with the same deadlines when it could not be written down', () => {
    const { arena, ana, item } = dropped('1 hammer');
    arena.tick({ ana: pickUp(item.id) });
    arena.settle(false);
    expect(arena.world.ground.get(item.id)).toEqual(item);
    expect(contents(ana.inventory)).toEqual([]);
  });

  it('keeps the room for what is coming', () => {
    const { arena, ana, item } = dropped('1 hammer', ...Array(27).fill('1 bread'));
    ana.bank.slots[0] = { item: 'bread', quantity: 5 };
    arena.tick({ ana: pickUp(item.id) });
    ana.window = 'bank';
    expect(arena.reasonFor('ana', { action: 'withdraw', slot: 0, quantity: 1 })).toBe('inventory_full');
    expect(arena.reasonFor('ana', { action: 'move', from: 5, to: 0 })).toBe('in_transit');
    arena.settle();
    expect(ana.inventory.slots.every((stack) => stack)).toBe(true);
    expect(ana.inventory.slots[0]).toEqual({ item: 'hammer', quantity: 1 });
  });

  it('adds to a pile, which nothing else may touch meanwhile', () => {
    const { arena, ana, item } = dropped('30 coin');
    ana.inventory.slots[3] = { item: 'coin', quantity: 5 };
    arena.tick({ ana: pickUp(item.id) });
    expect(snapshotOf(ana).stacks).toEqual([{ place: 'inventory', position: 3, item: 'coin', quantity: 35 }]);
    expect(arena.reasonFor('ana', { action: 'move', from: 3, to: 4 })).toBe('in_transit');
    arena.settle(false);
    expect(contents(ana.inventory)).toEqual(['3: 5 coin']);
    arena.tick({ ana: pickUp(item.id) });
    arena.settle();
    expect(contents(ana.inventory)).toEqual(['3: 35 coin']);
  });

  it('refuses without room and leaves the item where it was', () => {
    const { arena, ana, item } = dropped('1 hammer');
    ana.inventory.slots.fill({ item: 'bread', quantity: 1 });
    expect(arena.reasonFor('ana', pickUp(item.id))).toBe('inventory_full');
    expect(arena.world.ground.get(item.id)).toEqual(item);
  });

  it('says it cannot be written down instead of waiting for a change that is stuck', () => {
    const { arena, ana, item } = dropped('1 hammer', '1 bread');
    arena.tick({ ana: drop(1) });
    arena.canChange = false;
    expect(arena.reasonFor('ana', pickUp(item.id))).toBe('busy');
    expect(ana.goal).toBeNull();
    expect(arena.world.ground.has(item.id)).toBe(true);
  });

  it('does not even set out when there is no room', () => {
    const { arena, ana, item } = dropped('1 hammer');
    ana.x = 4;
    ana.inventory.slots.fill({ item: 'bread', quantity: 1 });
    expect(arena.reasonFor('ana', pickUp(item.id))).toBe('inventory_full');
    expect(ana.x).toBe(4);
  });

  it('comes too late on the tick the item vanishes', () => {
    const { arena, item } = dropped('1 hammer');
    while (arena.world.now < item.expiresAt - 1) arena.tick();
    expect(arena.reasonFor('ana', pickUp(item.id))).toBe('not_there');
  });

  it('gives up on another order', () => {
    const { arena, ana, item } = dropped('1 hammer');
    ana.x = 4;
    arena.tick({ ana: pickUp(item.id) });
    arena.tick({ ana: { action: 'walk', target: { x: 4, y: 4 } } });
    arena.rest();
    expect(arena.world.ground.has(item.id)).toBe(true);
    expect(ana).toMatchObject({ x: 4, y: 4 });
  });

  it('goes to one of two who reach it on the same tick, as the draw says', () => {
    const winner = (draw: number): Player['id'] => {
      const { arena, ana, item } = dropped('1 hammer');
      const bia = arena.add('bia');
      while (arena.world.now < item.publicAt) arena.tick();
      arena.random = () => draw;
      const { changes, rejections } = arena.tick({ ana: pickUp(item.id), bia: pickUp(item.id) });
      expect(changes).toHaveLength(1);
      expect(rejections).toEqual([]);
      arena.settle();
      const owners = [ana, bia].filter(({ inventory }) => contents(inventory).length > 0);
      expect(owners).toHaveLength(1);
      return owners[0]?.id ?? '';
    };
    expect([winner(0), winner(0.99)].sort()).toEqual(['ana', 'bia']);
  });
});
