import { items, recipes, resources, SKILLS } from '@rpg/content';
import { describe, expect, it } from 'vitest';
import {
  burnChance,
  gatherChance,
  levelAt,
  MAX_LEVEL,
  STARTER_KIT,
  snapshotOf,
  xpForLevel,
} from '../src/index.ts';
import { Arena, carrying, contents, sketch } from './arena.ts';
import { minerProgress } from './progress.ts';

const { map } = sketch('SM.I.', '.....', 'F.O..', '.....', 'W....');
const VEIN = 'copper_vein_1';
const SHOAL = 'sardine_shoal_0';
const gather = (target: string) => ({ action: 'gather', target }) as const;
const make = (recipe: string, quantity = 1) => ({ action: 'produce', recipe, quantity }) as const;

/** Someone beside the copper, with a pickaxe; the draw always succeeds unless told otherwise. */
function miner(...things: string[]) {
  const arena = new Arena(map);
  arena.random = () => 0;
  const ana = arena.add('ana', undefined, carrying('1 pickaxe', ...things));
  return { arena, ana };
}

/** Someone at the anvil or the oven. */
function at(station: 'forge' | 'stove', ...things: string[]) {
  const arena = new Arena(map);
  arena.random = () => 0.99;
  const ana = arena.add('ana', { x: 1, y: 2 }, carrying(...things));
  arena.tick({ ana: { action: 'use', target: station } });
  expect(ana.window).toBe(station);
  return { arena, ana };
}
const ticks = (arena: Arena, count: number) => Array.from({ length: count }, () => arena.tick());

describe('levels', () => {
  it('come from experience alone, up to 50', () => {
    expect([levelAt(0), levelAt(xpForLevel(2) - 1), levelAt(xpForLevel(2))]).toEqual([1, 1, 2]);
    expect([levelAt(xpForLevel(30) - 1), levelAt(xpForLevel(30))]).toEqual([29, 30]);
    expect(levelAt(xpForLevel(MAX_LEVEL) * 100)).toBe(50);
    for (let level = 1; level < 50; level++) expect(xpForLevel(level + 1)).toBeGreaterThan(xpForLevel(level));
  });

  it('take less than 10 hours of mining and forging to make the whole third set', () => {
    let state = 11;
    const random = () => {
      state = (state * 16807) % 2147483647;
      return state / 2147483647;
    };
    const { hours, reached } = minerProgress(random);
    expect(hours).toBeGreaterThan(5);
    expect(hours).toBeLessThan(10);
    expect(reached.iron).toBeLessThan(5);
  }, 60_000);
});

describe('gathering', () => {
  it('tries every 4 ticks, and gives ore, experience and a line in the ledger', () => {
    const { arena, ana } = miner();
    arena.tick({ ana: gather(VEIN) });
    ticks(arena, 3);
    expect(contents(ana.inventory)).toEqual(['0: 1 pickaxe']);
    arena.tick();
    expect(contents(ana.inventory)).toEqual(['0: 1 pickaxe', '1: 1 copper_ore']);
    expect(ana.xp).toEqual({ mining: resources.copper_vein?.xp });
    expect(ana.ledger).toMatchObject([
      { reason: 'gather', from: 'game', toId: 'ana', item: 'copper_ore', quantity: 1 },
    ]);
    expect(snapshotOf(ana).xp).toEqual(ana.xp);
  });

  it('succeeds more often the higher the level', () => {
    const vein = resources.copper_vein;
    if (!vein) throw new Error('no copper');
    expect([gatherChance(vein, 1), gatherChance(vein, 50)]).toEqual(vein.chance);
    const { arena, ana } = miner();
    arena.random = () => gatherChance(vein, 1);
    arena.tick({ ana: gather(VEIN) });
    ticks(arena, 20);
    expect(contents(ana.inventory)).toHaveLength(1);
  });

  it('goes no faster, and no slower, however often it is asked for', () => {
    let tries = 0;
    const count = (orders: Array<ReturnType<typeof gather> | null>) => {
      const { arena } = miner();
      tries = 0;
      arena.tick();
      arena.random = () => {
        tries += 1;
        return 0.999;
      };
      const drawsForOrder = 0;
      for (const order of orders) arena.tick(order ? { ana: order } : {});
      return tries - drawsForOrder;
    };
    const honest = count([gather(VEIN), ...Array(19).fill(null)]);
    expect(honest).toBeLessThanOrEqual(5);
    expect(honest).toBeGreaterThanOrEqual(4);
    expect(count(Array(20).fill(gather(VEIN)))).toBe(honest);
  });

  it('is spent for both by the first of two, who then carry on by themselves', () => {
    const { arena, ana } = miner();
    const bia = arena.add('bia', undefined, carrying('1 pickaxe'));
    arena.tick({ ana: gather(VEIN), bia: gather(VEIN) });
    ticks(arena, 4);
    const ore = () => [ana, bia].map(({ inventory }) => contents(inventory).length - 1);
    expect(ore().sort()).toEqual([0, 1]);
    expect(arena.world.spent.has(VEIN)).toBe(true);
    ticks(arena, 11);
    expect(ore().sort()).toEqual([0, 1]);
    ticks(arena, 5);
    expect(arena.world.spent.has(VEIN)).toBe(true);
    expect((ore()[0] ?? 0) + (ore()[1] ?? 0)).toBe(2);
  });

  it('does not run out in the sea', () => {
    const arena = new Arena(map);
    arena.random = () => 0;
    const people = ['ana', 'bia'].map((id) => arena.add(id, { x: 1, y: 4 }, carrying('1 fishing_line')));
    arena.tick({ ana: gather(SHOAL), bia: gather(SHOAL) });
    ticks(arena, 10);
    for (const { inventory } of people) expect(contents(inventory)).toHaveLength(3);
  });

  it('does not begin without the level, the tool or the room', () => {
    const { arena, ana } = miner();
    expect(arena.reasonFor('ana', gather('iron_vein_3'))).toBe('level_too_low');
    expect(arena.reasonFor('ana', gather(SHOAL))).toBe('no_tool');
    expect(arena.reasonFor('ana', gather('gold_vein'))).toBe('not_there');
    ana.inventory.slots.fill({ item: 'bread', quantity: 1 }, 1);
    expect(arena.reasonFor('ana', gather(VEIN))).toBe('inventory_full');
    expect([ana.activity, ana.path]).toEqual([null, []]);
  });

  it('ends when the bag fills, the tool goes away or the person does', () => {
    const { arena, ana } = miner();
    ana.inventory.slots.fill({ item: 'bread', quantity: 1 }, 2);
    arena.tick({ ana: gather(VEIN) });
    const reasons = ticks(arena, 4).flatMap(({ rejections }) => rejections.map(({ reason }) => reason));
    expect(reasons).toEqual(['inventory_full']);
    expect(ana.activity).toBeNull();
    expect(contents(ana.inventory)).toHaveLength(28);

    const second = miner();
    second.arena.tick({ ana: gather(VEIN) });
    second.arena.tick({ ana: { action: 'drop', slot: 0 } });
    second.arena.settle();
    const why = ticks(second.arena, 4).flatMap(({ rejections }) => rejections.map(({ reason }) => reason));
    expect(why).toEqual(['no_tool']);

    const third = miner();
    third.arena.tick({ ana: gather(VEIN) });
    third.arena.tick({ ana: { action: 'walk', target: { x: 4, y: 4 } } });
    ticks(third.arena, 8);
    expect(contents(third.ana.inventory)).toHaveLength(1);
  });

  it('offers something to whoever has neither tool nor money', () => {
    const tool = items.pickaxe?.value ?? 0;
    const bareHanded = Object.values(resources).filter(({ level, tool: needed }) => level === 1 && !needed);
    expect(bareHanded.map(({ item }) => item)).toEqual(['seaweed']);
    expect(Math.floor((items.seaweed?.value ?? 0) * 0.4)).toBeGreaterThan(0);
    expect(tool).toBeLessThan(28);
  });
});

describe('producing', () => {
  it('makes one unit every 4 ticks until the material ends, spending and giving at once', () => {
    const { arena, ana } = at('forge', '1 hammer', ...Array(7).fill('1 copper_ore'));
    arena.tick({ ana: make('copper_bar', 10) });
    ticks(arena, 3);
    expect(contents(ana.inventory)).toHaveLength(8);
    arena.tick();
    expect(ana.activity).toMatchObject({ done: 1, total: 10 });
    ticks(arena, 30);
    expect(ana.activity).toBeNull();
    const held = contents(ana.inventory).map((line) => line.split(' ').at(-1));
    expect(held.filter((item) => item === 'copper_bar')).toHaveLength(3);
    expect(held.filter((item) => item === 'copper_ore')).toHaveLength(1);
    expect(ana.xp.smithing).toBe(3 * (recipes.copper_bar?.xp ?? 0));
    expect(ana.ledger.slice(0, 2)).toMatchObject([
      { reason: 'produce', from: 'character', to: 'game', item: 'copper_ore', quantity: 2 },
      { reason: 'produce', from: 'game', to: 'character', item: 'copper_bar', quantity: 1 },
    ]);
  });

  it('stops where it is when the person walks away', () => {
    const { arena, ana } = at('forge', ...Array(6).fill('1 copper_ore'));
    arena.tick({ ana: make('copper_bar', 3) });
    ticks(arena, 5);
    arena.tick({ ana: { action: 'walk', target: { x: 4, y: 4 } } });
    ticks(arena, 10);
    const held = contents(ana.inventory).map((line) => line.split(' ').at(-1));
    expect(held.sort()).toEqual(['copper_bar', ...Array(4).fill('copper_ore')]);
  });

  it('makes no more in less time by asking for one at a time', () => {
    const { arena, ana } = at('forge', ...Array(12).fill('1 copper_ore'));
    for (let i = 0; i < 12; i++) arena.tick({ ana: make('copper_bar', 1) });
    expect(ana.ledger.filter(({ item }) => item === 'copper_bar').length).toBeLessThanOrEqual(3);
  });

  it('needs no free space when it spends more than it gives', () => {
    const { arena, ana } = at('forge', '1 copper_ore', '1 copper_ore', ...Array(26).fill('1 bread'));
    arena.tick({ ana: make('copper_bar') });
    ticks(arena, 4);
    expect(contents(ana.inventory)).toHaveLength(27);
  });

  it('refuses without the level, the material, the tool or the place, changing nothing', () => {
    const { arena, ana } = at(
      'forge',
      '1 iron_ore',
      '1 iron_ore',
      '1 iron_ore',
      '1 copper_bar',
      '1 copper_bar',
    );
    const before = contents(ana.inventory);
    expect(arena.reasonFor('ana', make('iron_bar'))).toBe('level_too_low');
    expect(arena.reasonFor('ana', make('copper_bar'))).toBe('no_materials');
    expect(arena.reasonFor('ana', make('copper_sword'))).toBe('no_tool');
    expect(arena.reasonFor('ana', make('cooked_sardine'))).toBe('not_there');
    expect(arena.reasonFor('ana', make('constructor'))).toBe('not_there');
    expect(contents(ana.inventory)).toEqual(before);
    expect(ana.ledger).toEqual([]);
  });
});

describe('cooking', () => {
  const sardine = recipes.cooked_sardine;
  if (!sardine) throw new Error('no sardine');

  it('burns half the time at first and never 20 levels later', () => {
    expect([1, 11, 21, 50].map((level) => burnChance(sardine, level))).toEqual([0.5, 0.25, 0, 0]);
  });

  it('spends the fish either way, and says when it burned', () => {
    const { arena, ana } = at('stove', '1 raw_sardine', '1 raw_sardine');
    arena.random = () => 0.499;
    arena.tick({ ana: make('cooked_sardine', 5) });
    const said = ticks(arena, 4).flatMap(({ rejections }) => rejections.map(({ reason }) => reason));
    expect(said).toEqual(['burnt']);
    expect(ana.xp).toEqual({});
    arena.random = () => 0.5;
    ticks(arena, 4);
    expect(
      contents(ana.inventory)
        .map((line) => line.split(' ').at(-1))
        .sort(),
    ).toEqual(['burnt_fish', 'cooked_sardine']);
    expect(ana.xp.cooking).toBe(sardine.xp);
  });

  it('gives nothing worth selling when burned', () => {
    const { arena } = (() => {
      const shop = sketch('SG...', '.....', '.....', '.....', '.....');
      const created = new Arena(shop.map);
      created.add('ana', undefined, carrying('1 burnt_fish'));
      created.tick({ ana: { action: 'use', target: 'general_store' } });
      return { arena: created };
    })();
    expect(arena.reasonFor('ana', { action: 'sell', slot: 0, quantity: 1 })).toBe('worthless');
  });
});

describe('wearing by level', () => {
  it('asks for the level of the piece', () => {
    const arena = new Arena(map);
    const ana = arena.add('ana', undefined, carrying('1 copper_sword', '1 iron_sword', '1 iron_helm'), {
      attack: xpForLevel(14),
    });
    expect(arena.reasonFor('ana', { action: 'equip', slot: 0 })).toBeNull();
    expect(arena.reasonFor('ana', { action: 'equip', slot: 1 })).toBe('level_too_low');
    ana.xp.attack = xpForLevel(15);
    expect(arena.reasonFor('ana', { action: 'equip', slot: 1 })).toBeNull();
    expect(arena.reasonFor('ana', { action: 'equip', slot: 2 })).toBe('level_too_low');
  });
});

describe('a newcomer', () => {
  it('gets from the starter kit to wearing a copper sword without selling anything', () => {
    const town = sketch('SG...', '.....', 'M....', '.F...', '.....');
    const arena = new Arena(town.map);
    arena.random = () => 0.3;
    const ana = arena.add('ana', undefined, [...STARTER_KIT]);
    arena.tick({ ana: { action: 'use', target: 'general_store' } });
    for (const item of ['pickaxe', 'hammer']) {
      expect(arena.reasonFor('ana', { action: 'buy', item, quantity: 1 })).toBeNull();
    }
    arena.tick({ ana: gather('copper_vein_0') });
    ticks(arena, 80);
    arena.tick({ ana: { action: 'use', target: 'forge' } });
    arena.rest();
    arena.tick({ ana: make('copper_bar', 2) });
    ticks(arena, 12);
    arena.tick({ ana: make('copper_sword') });
    ticks(arena, 5);
    const slot = ana.inventory.slots.findIndex((stack) => stack?.item === 'copper_sword');
    expect(arena.reasonFor('ana', { action: 'equip', slot })).toBeNull();
    expect(ana.equipment.slots[0]?.item).toBe('copper_sword');
  });
});

describe('things from another version', () => {
  it('are kept aside untouched, and come back to the bank once they are known', () => {
    const arena = new Arena(map);
    const relic = { place: 'inventory', position: 2, item: 'relic', quantity: 3 } as const;
    const ana = arena.add('ana', undefined, [...carrying('1 bread'), relic]);
    expect(contents(ana.inventory)).toEqual(['0: 1 bread']);
    const { stacks } = snapshotOf(ana);
    expect(stacks).toContainEqual({ place: 'shelved', position: 0, item: 'relic', quantity: 3 });
    const bia = arena.add('bia', undefined, stacks);
    expect(snapshotOf(bia).stacks).toEqual(stacks);
    const cid = arena.add('cid', undefined, [{ place: 'shelved', position: 0, item: 'hammer', quantity: 2 }]);
    expect(contents(cid.bank)).toEqual(['0: 2 hammer']);
    expect(cid.shelved).toEqual([]);
  });
});

it('has all eight skills', () => {
  expect(SKILLS).toHaveLength(8);
});
