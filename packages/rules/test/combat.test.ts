import { items, monsters, worldMap } from '@rpg/content';
import { describe, expect, it } from 'vitest';
import {
  combatLevel,
  fighterOf,
  GRAVE_TICKS,
  hitChance,
  maxHealth,
  maxHit,
  monsterLevel,
  outcome,
  type Player,
  SIGHT,
  snapshotOf,
  WANDER,
  xpForLevel,
} from '../src/index.ts';
import { Arena, carrying, contents, sketch } from './arena.ts';
import { fighterProgress, minerProgress } from './progress.ts';

const attack = (target: string) => ({ action: 'attack', target }) as const;
const walk = (x: number, y: number) => ({ action: 'walk', target: { x, y } }) as const;
const ticks = (arena: Arena, count: number) => Array.from({ length: count }, () => arena.tick());

/** Someone at `S` and a deckhand, `md<x>`, at `d`; nobody misses, and every blow does as little as it can. */
function ring(...rows: string[]) {
  const { map, mark } = sketch(...rows);
  const arena = new Arena(map);
  arena.random = () => 0;
  return { arena, mark, map };
}
function duel(...things: string[]) {
  const { arena } = ring('S.d.', '....', '....', '....');
  const ana = arena.add('ana', undefined, carrying(...things));
  const [monster] = arena.world.monsters.values();
  if (!monster) throw new Error('no monster');
  return { arena, ana, monster };
}
const hitsOf = (results: ReturnType<typeof ticks>, by: string) =>
  results.flatMap(({ hits }) => hits.filter((hit) => hit.by === by));

describe('numbers', () => {
  it('grow with level and gear, within bounds', () => {
    const novice = { attack: 1, strength: 1, defence: 1, accuracy: 0, power: 0, armour: 0 };
    expect(hitChance(novice, novice)).toBeCloseTo(0.55);
    expect(hitChance({ attack: 50, accuracy: 22 }, novice)).toBe(0.95);
    expect(hitChance(novice, { defence: 50, armour: 44 })).toBe(0.1);
    expect([maxHit(novice), maxHit({ strength: 30, power: 18 })]).toEqual([1, 10]);
    expect([maxHealth({}), maxHealth({ vitality: xpForLevel(50) })]).toEqual([10, 108]);
    expect(combatLevel({ attack: xpForLevel(9) })).toBe(3);
    const levels = Object.values(monsters).map(monsterLevel);
    expect(levels).toEqual([...levels].sort((a, b) => a - b));
  });

  it('count what is worn', () => {
    const { ana } = duel();
    ana.equipment.slots[0] = { item: 'iron_sword', quantity: 1 };
    ana.equipment.slots[1] = { item: 'plank_shield', quantity: 1 };
    ana.equipment.slots[3] = { item: 'padded_vest', quantity: 1 };
    expect(fighterOf(ana)).toMatchObject({ accuracy: 12, power: 10, speed: 4, armour: 4 });
  });

  it('take 10 to 15 hours from nothing to wearing the whole third set', () => {
    let state = 11;
    const random = () => {
      state = (state * 16807) % 2147483647;
      return state / 2147483647;
    };
    const total = minerProgress(random).hours + fighterProgress(random).hours;
    expect(total).toBeGreaterThan(10);
    expect(total).toBeLessThan(15);
  }, 60_000);
});

describe('fighting', () => {
  it('walks up to the monster, follows it, and strikes at the pace of the weapon', () => {
    const { arena, ana, monster } = duel();
    monster.health = 100;
    const [first] = ticks(arena, 1);
    expect(first?.hits).toEqual([]);
    arena.tick({ ana: attack(monster.id) });
    expect([ana.x, ana.y]).toEqual([1, 0]);
    const blows = hitsOf(ticks(arena, 12), 'ana');
    expect(blows).toHaveLength(3);
    monster.x = 3;
    monster.y = 3;
    monster.home.x = 3;
    ticks(arena, 2);
    expect(Math.max(Math.abs(ana.x - monster.x), Math.abs(ana.y - monster.y))).toBeLessThanOrEqual(1);
  });

  it('strikes no more often for being asked more often, or for changing targets', () => {
    const count = (repeat: boolean) => {
      const { arena } = ring('S.d.d', '.....', '.....', '.....', '.....');
      arena.add('ana', { x: 3, y: 1 });
      for (const monster of arena.world.monsters.values()) monster.health = 100;
      let hits = 0;
      for (let i = 0; i < 20; i++) {
        const target = i % 2 && repeat ? 'md2' : 'md4';
        const orders = i === 0 || repeat ? { ana: attack(target) } : {};
        hits += arena.tick(orders).hits.filter(({ by }) => by === 'ana').length;
      }
      return hits;
    };
    expect(count(false)).toBe(5);
    expect(count(true)).toBeLessThanOrEqual(5);
  });

  it('belongs to one person at a time', () => {
    const { arena, monster } = duel();
    monster.health = 100;
    const bia = arena.add('bia');
    arena.tick({ ana: attack(monster.id) });
    arena.tick();
    expect(monster.target).toBe('ana');
    expect(arena.reasonFor('bia', attack(monster.id))).toBe('in_combat');
    expect(bia.fight).toBeNull();
    expect(arena.reasonFor('bia', attack('mnothing'))).toBe('not_there');
  });

  it('refuses whoever set out for a monster that somebody else reached first', () => {
    const { arena } = ring('....d', 'S....', '.....', '.....', '.....');
    arena.add('ana', { x: 3, y: 1 });
    arena.add('bia', { x: 0, y: 4 });
    const both = arena.tick({ ana: attack('md4'), bia: attack('md4') });
    const later = ticks(arena, 2).flatMap(({ rejections }) => rejections);
    expect([...both.rejections, ...later]).toMatchObject([{ player: 'bia', reason: 'in_combat' }]);
  });

  it('feeds before the blows, and sees who fell after all of them', () => {
    const { arena, ana, monster } = duel('1 cooked_sardine');
    monster.target = 'ana';
    ana.x = 1;
    arena.tick();
    ana.health = 1;
    monster.attackAt = 0;
    arena.tick({ ana: { action: 'eat', slot: 0 } });
    expect(ana.health).toBe(4);
    expect(ana.ledger).toMatchObject([
      { reason: 'eat', item: 'cooked_sardine', from: 'character', to: 'game' },
    ]);

    ana.health = 1;
    monster.health = 1;
    monster.attackAt = 0;
    ana.attackAt = 0;
    const { hits } = arena.tick({ ana: attack(monster.id) });
    expect(hits.map(({ health }) => health)).toEqual([0, 0]);
    expect(monster.returnsAt).not.toBeNull();
  });

  it('trains the chosen style and vitality by the damage done', () => {
    const { arena, ana, monster } = duel();
    ana.x = 1;
    arena.tick({ ana: { action: 'style', style: 'defence' } });
    arena.tick({ ana: attack(monster.id) });
    expect(ana.xp).toEqual({ defence: 20, vitality: 7 });
    expect(snapshotOf(ana)).toMatchObject({ style: 'defence', xp: ana.xp });
  });

  it('refuses to waste food, or to eat what is not food', () => {
    const { arena, ana } = duel('1 bread', '1 hammer');
    expect(arena.reasonFor('ana', { action: 'eat', slot: 0 })).toBe('not_hurt');
    ana.health = 5;
    expect(arena.reasonFor('ana', { action: 'eat', slot: 1 })).toBe('cannot_eat');
    expect(arena.reasonFor('ana', { action: 'eat', slot: 2 })).toBe('empty_slot');
    expect(contents(ana.inventory)).toHaveLength(2);
    expect(arena.reasonFor('ana', { action: 'eat', slot: 0 })).toBeNull();
    expect([ana.health, contents(ana.inventory)]).toEqual([8, ['1: 1 hammer']]);
  });

  it('gives back a point of health each minute, never past the most', () => {
    const { arena, ana } = duel();
    ana.health = 8;
    ticks(arena, 100);
    expect(ana.health).toBe(9);
    ticks(arena, 300);
    expect(ana.health).toBe(10);
  });

  it('interrupts work, and makes whoever stands still strike back', () => {
    const { arena } = ring('S....', '.M.d.', '.....', '.....', '.....');
    const ana = arena.add('ana', { x: 2, y: 2 }, carrying('1 pickaxe'));
    const [monster] = arena.world.monsters.values();
    if (!monster) throw new Error('no monster');
    arena.random = () => 0.9;
    arena.tick({ ana: { action: 'gather', target: 'copper_vein_1' } });
    expect(ana.activity).not.toBeNull();
    monster.target = 'ana';
    monster.foughtAt = arena.world.now;
    arena.tick();
    expect(ana.activity).toBeNull();
    expect(ana.fight).toEqual({ target: monster.id, seq: 0 });
  });
});

describe('monsters', () => {
  it('leave each thing by itself, only to whoever won, and come back whole', () => {
    const { arena, ana, monster } = duel();
    ana.x = 1;
    monster.health = 1;
    const { changes } = arena.tick({ ana: attack(monster.id) });
    expect(changes.map(({ ledger }) => ledger.map(({ item }) => item))).toEqual([
      ['coin'],
      ['raw_sardine'],
      ['copper_ore'],
    ]);
    expect(new Set(changes.map(({ drops }) => drops?.origin)).size).toBe(3);
    expect(arena.world.ground.size).toBe(0);
    expect(arena.settle()).toEqual([]);
    const ground = [...arena.world.ground.values()];
    expect(ground.map(({ owner }) => owner)).toEqual(['ana', 'ana', 'ana']);
    for (const { id } of ground) {
      arena.tick({ ana: { action: 'pick_up', target: id } });
      arena.rest();
    }
    expect(contents(ana.inventory)).toHaveLength(3);
    ticks(arena, monsters.drowned_deckhand?.respawnTicks ?? 0);
    expect(monster).toMatchObject({ health: monsters.drowned_deckhand?.health, returnsAt: null, x: 2, y: 0 });
  });

  it('attack who comes close, unless they are twice as strong or already busy', () => {
    const build = () => ring('s......', '.......', '.......', '.......', '...S...', '.......', '.......');
    const { arena } = build();
    const ana = arena.add('ana', undefined, []);
    arena.tick();
    expect([...arena.world.monsters.values()][0]?.target).toBe('ana');

    const strong = build().arena;
    const xp = xpForLevel(30);
    strong.add('ana', undefined, [], { attack: xp, strength: xp, defence: xp, vitality: xp });
    ticks(strong, 5);
    expect([...strong.world.monsters.values()][0]?.target).toBeNull();

    ana.away = true;
    ticks(arena, 3);
    expect(ana.fight).toBeNull();
  });

  it('mind their own business when they are not aggressive', () => {
    const { arena, monster } = duel();
    arena.add('bia', { x: 1, y: 0 });
    ticks(arena, 30);
    expect(monster.target).toBeNull();
  });

  it('give up far from home, go back and heal', () => {
    const row = '.'.repeat(30);
    const { arena } = ring(`s.S${'.'.repeat(27)}`, ...Array(29).fill(row));
    const ana = arena.add('ana');
    const [monster] = arena.world.monsters.values();
    if (!monster) throw new Error('no monster');
    monster.health = 5;
    arena.random = () => 0.99;
    arena.tick();
    expect(monster.target).toBe('ana');
    arena.tick({ ana: walk(25, 0) });
    ticks(arena, 25);
    expect(monster).toMatchObject({ target: null, returning: false, x: 0, y: 0 });
    expect(monster.health).toBe(monsters.drowned_sailor?.health);
    expect(ana.health).toBeGreaterThan(0);
  });

  it('live in the mire, the strongest furthest in', () => {
    const towards = (kind: string) => {
      const homes = worldMap.spawns.filter(({ monster }) => monster === kind);
      expect(homes.length).toBeGreaterThan(2);
      for (const { x, y } of homes) expect(worldMap.regionAt(x, y).id).toBe('charco_dos_naufragos');
      return homes.reduce((sum, { x }) => sum + x, 0) / homes.length;
    };
    expect(towards('drowned_deckhand')).toBeLessThan(towards('drowned_sailor'));
    expect(towards('drowned_sailor')).toBeLessThan(towards('drowned_bosun'));
  });
});

it('whoever has just been born sees none of the drowned, wherever they wander', () => {
  // Up to two tiles from the spawn, and 16 tiles of sight.
  for (const { id, x, y } of worldMap.spawns) {
    const apart = Math.max(Math.abs(x - worldMap.spawn.x), Math.abs(y - worldMap.spawn.y));
    expect(apart - WANDER, id).toBeGreaterThan(2 + 16);
  }
});

it('whoever does the first quest is out of reach of the stronger drowned', () => {
  const at = (monster: string) => worldMap.spawns.filter((spawn) => spawn.monster === monster);
  // Both wander from where they appear, and one fights from the tile beside.
  const reach = WANDER + SIGHT + WANDER + 1;
  for (const prey of at('drowned_deckhand')) {
    for (const hunter of [...at('drowned_sailor'), ...at('drowned_bosun')]) {
      const apart = Math.max(Math.abs(prey.x - hunter.x), Math.abs(prey.y - hunter.y));
      expect(apart, `${prey.id} and ${hunter.id}`).toBeGreaterThanOrEqual(reach);
    }
  }
});

describe('dying', () => {
  /** Someone about to die of the next blow, who carries these. */
  function doomed(...things: string[]) {
    const { arena, map } = ring('S....', '.....', '.....', '.....', '....d');
    const ana = arena.add('ana', { x: 3, y: 3 }, carrying(...things));
    const [monster] = arena.world.monsters.values();
    if (!monster) throw new Error('no monster');
    ana.health = 1;
    const die = () => {
      ana.health = 0;
      return arena.tick();
    };
    return { arena, ana, monster, map, die };
  }
  const graves = (arena: Arena) => [...arena.world.graves.values()];
  const inGrave = (arena: Arena) =>
    graves(arena).map(({ contents: { slots } }) =>
      slots.flatMap((s) => (s ? `${s.quantity} ${s.item}` : [])),
    );

  it('is remembered for whoever was not there to see it', () => {
    for (const [left, ...things] of [
      ['nothing', '1 bread'],
      ['grave', '25 coin', '1 deck_knife'],
    ] as const) {
      const { arena, ana, die } = doomed(...things);
      ana.away = true;
      die();
      // As it is written down with the grave, before coming back.
      expect(snapshotOf(ana).fellAway).toBe(left);
      arena.settle();
      arena.tick();
      expect(ana.health).toBe(10);
      expect(snapshotOf(ana).fellAway).toBe(left);
      const seen = doomed(...things);
      seen.die();
      seen.arena.settle();
      seen.arena.tick();
      expect(snapshotOf(seen.ana).fellAway).toBeNull();
    }
  });

  it('keeps the three most valuable units, and buries the rest where one fell', () => {
    const { arena, ana, die } = doomed('25 coin', '1 deck_knife');
    const { changes } = die();
    expect(changes).toHaveLength(1);
    expect(changes[0]?.ledger).toMatchObject([
      { reason: 'death', item: 'coin', quantity: 23, from: 'character', fromId: 'ana', to: 'grave' },
    ]);
    // What is written is how it ends: in town, whole, with what stays.
    expect(snapshotOf(ana)).toMatchObject({
      health: 10,
      stacks: [
        { item: 'coin', quantity: 2 },
        { item: 'deck_knife', quantity: 1 },
      ],
    });
    expect(graves(arena)).toEqual([]);
    arena.settle();
    expect(contents(ana.inventory)).toEqual(['0: 2 coin', '1: 1 deck_knife']);
    expect(graves(arena)).toMatchObject([{ owner: 'ana', x: 3, y: 3 }]);
    expect(inGrave(arena)).toEqual([['23 coin']]);
    expect([ana.health, ana.reborn, ana.rebirth]).toEqual([10, true, null]);
  });

  it('prefers what is worn among equals, counts units of a pile, and leaves the bank alone', () => {
    const { arena, ana, die } = doomed('1 bread', '1 bread', '5 coin');
    ana.equipment.slots[2] = { item: 'wool_cap', quantity: 1 };
    ana.bank.slots[0] = { item: 'tidesteel_sword', quantity: 1 };
    die();
    arena.settle();
    expect([contents(ana.inventory), contents(ana.equipment)]).toEqual([
      ['0: 1 bread', '1: 1 bread'],
      ['2: 1 wool_cap'],
    ]);
    expect(inGrave(arena)).toEqual([['5 coin']]);
    expect(contents(ana.bank)).toEqual(['0: 1 tidesteel_sword']);
  });

  it('leaves no grave when nothing is lost', () => {
    const { arena, ana, die } = doomed('1 bread', '1 bread');
    expect(die().changes).toEqual([]);
    // Seen on the ground for a tick.
    expect(ana.health).toBe(0);
    expect(arena.reasonFor('ana', walk(0, 0))).toBe('dead');
    expect([ana.health, graves(arena).length, ana.reborn]).toEqual([10, 0, true]);
  });

  it('stays out of everything until it is written down, and tries again when refused', () => {
    const { arena, ana, monster, die } = doomed('9 coin');
    die();
    expect(arena.reasonFor('ana', walk(0, 0))).toBe('dead');
    monster.target = 'ana';
    expect(ticks(arena, 5).flatMap(({ hits }) => hits)).toEqual([]);
    expect(monster.target).toBeNull();
    expect(arena.settle(false)).toEqual([]);
    expect([ana.health, contents(ana.inventory), graves(arena)]).toEqual([0, ['0: 9 coin'], []]);
    expect(snapshotOf(ana)).toMatchObject({ health: 0, x: 3, y: 3 });
    ticks(arena, 60);
    expect(arena.pending).toHaveLength(1);
    arena.settle();
    expect([contents(ana.inventory), inGrave(arena)]).toEqual([['0: 3 coin'], [['6 coin']]]);
  });

  it('waits for what was already changing hands', () => {
    const { arena, ana } = doomed('9 coin', '1 hammer');
    arena.tick({ ana: { action: 'drop', slot: 1 } });
    ana.health = 0;
    expect(ticks(arena, 3).flatMap(({ changes }) => changes)).toEqual([]);
    arena.settle();
    arena.tick();
    expect(arena.pending[0]?.ledger).toMatchObject([{ reason: 'death', item: 'coin', quantity: 6 }]);
  });

  it('gives a grave back only to its owner, on the spot, as much as fits', () => {
    const { arena, ana, die } = doomed('9 coin', ...Array(6).fill('1 bread'));
    const bia = arena.add('bia', { x: 3, y: 3 });
    die();
    arena.settle();
    const [grave] = graves(arena);
    if (!grave) throw new Error('no grave');
    expect(inGrave(arena)).toEqual([['9 coin', '1 bread', '1 bread', '1 bread']]);
    const open = { action: 'open_grave', target: grave.id } as const;
    expect(arena.reasonFor('bia', open)).toBe('not_there');
    expect(bia.goal).toBeNull();

    ana.inventory.slots.fill({ item: 'hammer', quantity: 1 }, 7, 28);
    ana.inventory.slots.fill({ item: 'hammer', quantity: 1 }, 0, 6);
    ana.inventory.slots[6] = null;
    const { expiresAt } = grave;
    arena.tick({ ana: open });
    // From town: it has to be walked to.
    expect(arena.pending).toEqual([]);
    arena.rest();
    expect([ana.x, ana.y]).toEqual([3, 3]);
    expect(ana.inventory.slots[6]).toEqual({ item: 'coin', quantity: 9 });
    expect(inGrave(arena)).toEqual([['1 bread', '1 bread', '1 bread']]);
    expect(grave.expiresAt).toBe(expiresAt);
    expect(arena.reasonFor('ana', open)).toBe('inventory_full');

    ana.inventory.slots.fill(null);
    arena.tick({ ana: open });
    expect(arena.pending[0]?.ledger).toMatchObject([{ reason: 'reclaim', item: 'bread', quantity: 3 }]);
    arena.settle(false);
    expect([contents(ana.inventory), inGrave(arena)]).toEqual([[], [['1 bread', '1 bread', '1 bread']]]);
    arena.tick({ ana: open });
    arena.settle();
    expect([contents(ana.inventory).length, graves(arena)]).toEqual([3, []]);
  });

  it('ends a grave after 15 minutes, on the books, but not while nothing can be written', () => {
    const { arena, die } = doomed('9 coin');
    die();
    arena.settle();
    ticks(arena, GRAVE_TICKS - 10);
    arena.canChange = false;
    ticks(arena, 500);
    arena.canChange = true;
    expect(ticks(arena, 5).flatMap(({ changes }) => changes)).toEqual([]);
    const { changes } = ticks(arena, 10).find((result) => result.changes.length > 0) ?? {};
    expect(changes).toMatchObject([
      { players: [], ledger: [{ reason: 'grave_expired', item: 'coin', quantity: 6 }] },
    ]);
    arena.settle();
    expect(graves(arena)).toEqual([]);
  });

  it('makes another grave, with its own time, for another death', () => {
    const { arena, ana, die } = doomed('9 coin');
    die();
    arena.settle();
    ticks(arena, 50);
    ana.inventory.slots[5] = { item: 'coin', quantity: 7 };
    die();
    arena.settle();
    const [first, second] = graves(arena);
    expect((second?.expiresAt ?? 0) - (first?.expiresAt ?? 0)).toBe(51);
  });

  it('comes back to be seen to when the last thing written was a death', () => {
    const { arena } = doomed();
    const cid: Player = arena.add('cid', { x: 0, y: 0 }, carrying('9 coin'));
    cid.health = 0;
    const snapshot = snapshotOf(cid);
    expect(snapshot.health).toBe(0);
    arena.tick();
    arena.settle();
    expect(outcome(cid.inventory)[0]).toEqual({ item: 'coin', quantity: 3 });
  });
});

it('has something to eat from every fish, better the harder it is to cook', () => {
  const heals = ['sardine', 'seabass', 'grouper'].map((fish) => items[`cooked_${fish}`]?.heals ?? 0);
  expect(heals).toEqual([...heals].sort((a, b) => a - b));
  expect(heals[0]).toBeGreaterThan(items.bread?.heals ?? 0);
});
