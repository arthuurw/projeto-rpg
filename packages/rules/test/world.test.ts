import { buildMap, type MapData, type Tile } from '@rpg/content';
import { describe, expect, it } from 'vitest';
import { type Action, addPlayer, canSee, createWorld, runTick } from '../src/index.ts';

/** `#` is blocked, anything else is not; letters mark tiles the test talks about. */
function sketch(...rows: string[]) {
  const size = rows.length;
  const marks: Record<string, Tile> = {};
  const objects: MapData['objects'] = [];
  rows.forEach((row, y) => {
    [...row].forEach((char, x) => {
      if (char === '#') objects.push({ model: 'wall', x, y, size: [1, 1], rotation: 0, scale: 1 });
      else if (char !== '.') marks[char] = { x, y };
    });
  });
  const map = buildMap({
    size,
    fill: 'grass',
    spawn: marks.S ?? { x: 0, y: 0 },
    regions: [
      {
        id: 'all',
        danger: false,
        polygon: [
          [0, 0],
          [size, 0],
          [size, size],
          [0, size],
        ],
      },
    ],
    shapes: [],
    objects,
  });
  const mark = (name: string): Tile => {
    const tile = marks[name];
    if (!tile) throw new Error(`no ${name} in the sketch`);
    return tile;
  };
  return { map, mark };
}

function walkTo(target: Tile): Action {
  return { action: 'walk', target };
}

/** Walks from S and returns every tile stepped on. */
function walk(sketched: ReturnType<typeof sketch>, target: Tile): Tile[] {
  const world = createWorld(sketched.map);
  const player = addPlayer(world, { id: 'a', name: 'a' }, () => 0.5);
  const steps = [...(runTick(world, new Map([['a', walkTo(target)]])).moves.get('a') ?? [])];
  while (player.path.length > 0) steps.push(...(runTick(world, new Map()).moves.get('a') ?? []));
  return steps;
}

describe('walking', () => {
  it('goes at most 2 tiles per tick and stops on arrival', () => {
    const { map, mark } = sketch('S...E', '.....', '.....', '.....', '.....');
    const world = createWorld(map);
    const player = addPlayer(world, { id: 'a', name: 'a' }, () => 0.5);
    expect(runTick(world, new Map([['a', walkTo({ x: 3, y: 0 })]])).moves.get('a')).toEqual([
      { x: 1, y: 0 },
      { x: 2, y: 0 },
    ]);
    expect(runTick(world, new Map()).moves.get('a')).toEqual([{ x: 3, y: 0 }]);
    expect(runTick(world, new Map()).moves.has('a')).toBe(false);
    expect(player).toMatchObject({ x: 3, y: 0 });
    expect(mark('E')).toEqual({ x: 4, y: 0 });
  });

  it('crosses open ground diagonally', () => {
    const s = sketch('S..', '...', '..E');
    expect(walk(s, s.mark('E'))).toEqual([
      { x: 1, y: 1 },
      { x: 2, y: 2 },
    ]);
  });

  it.each([
    ['one blocked neighbour', ['S#.', '.E.', '...']],
    ['the other blocked neighbour', ['S..', '#E.', '...']],
  ])('goes around a corner with %s', (_name, rows) => {
    const s = sketch(...rows);
    expect(walk(s, s.mark('E'))).toHaveLength(2);
  });

  it('takes the shortest way around a wall', () => {
    const s = sketch('.....', '.###.', 'S.#E.', '..#..', '.....');
    // Below the wall, down before turning: (1,3) to (2,4) would cut the corner of (2,3).
    expect(walk(s, s.mark('E')).map(({ x, y }) => [x, y])).toEqual([
      [1, 3],
      [1, 4],
      [2, 4],
      [3, 4],
      [3, 3],
      [3, 2],
    ]);
  });

  it('goes to the closest reachable tile when the target is blocked', () => {
    const s = sketch('S....', '.....', '..###', '..#X#', '..###');
    expect(walk(s, s.mark('X')).at(-1)).toEqual({ x: 3, y: 1 });
    expect(walk(s, { x: 3, y: 2 }).at(-1)).toEqual({ x: 3, y: 1 });
  });

  it('breaks a tie between equally close tiles by the shorter walk', () => {
    const s = sketch('.....', '.....', 'S.#..', '.....', '.....');
    expect(walk(s, { x: 2, y: 2 })).toEqual([{ x: 1, y: 2 }]);
  });

  it('stands still when nothing is closer', () => {
    const s = sketch('S#.', '##.', '...');
    expect(walk(s, { x: 2, y: 2 })).toEqual([]);
  });

  it('follows the newest order from where the player is', () => {
    const { map } = sketch('S......', '.......', '.......', '.......', '.......', '.......', '.......');
    const world = createWorld(map);
    addPlayer(world, { id: 'a', name: 'a' }, () => 0.5);
    runTick(world, new Map([['a', walkTo({ x: 6, y: 0 })]]));
    expect(runTick(world, new Map([['a', walkTo({ x: 2, y: 6 })]])).moves.get('a')).toEqual([
      { x: 2, y: 1 },
      { x: 2, y: 2 },
    ]);
  });

  it('refuses a target outside the map and keeps the current walk', () => {
    const { map } = sketch('S....', '.....', '.....', '.....', '.....');
    const world = createWorld(map);
    addPlayer(world, { id: 'a', name: 'a' }, () => 0.5);
    runTick(world, new Map([['a', walkTo({ x: 4, y: 0 })]]));
    const result = runTick(world, new Map([['a', walkTo({ x: 5, y: 0 })]]));
    expect(result.rejections.get('a')).toBe('out_of_map');
    expect(result.moves.get('a')?.at(-1)).toEqual({ x: 4, y: 0 });
  });

  it('lets players pass through each other', () => {
    const { map } = sketch('S..', '###', '...');
    const world = createWorld(map);
    const a = addPlayer(world, { id: 'a', name: 'a' }, () => 0.5);
    const b = addPlayer(world, { id: 'b', name: 'b' }, () => 0.5);
    b.x = 2;
    runTick(
      world,
      new Map([
        ['a', walkTo({ x: 2, y: 0 })],
        ['b', walkTo({ x: 0, y: 0 })],
      ]),
    );
    expect([a.x, b.x]).toEqual([2, 0]);
  });

  it('puts newcomers on walkable tiles around the spawn', () => {
    const { map } = sketch('#####', '#...#', '#.S.#', '#...#', '#####');
    const world = createWorld(map);
    const values = [0, 0, 0.99, 0.3, 0.5, 0.5];
    for (const id of ['a', 'b', 'c']) addPlayer(world, { id, name: id }, () => values.shift() ?? 0);
    expect([...world.players.values()].map(({ x, y }) => [x, y])).toEqual([
      [2, 2],
      [2, 2],
      [2, 2],
    ]);
  });
});

describe('sight', () => {
  it.each([
    [16, 0, true],
    [17, 0, false],
    [-16, 16, true],
    [0, -17, false],
  ])('at %i, %i is %s', (x, y, visible) => {
    expect(canSee({ x: 0, y: 0 }, { x, y })).toBe(visible);
  });
});

describe('coming back', () => {
  it('puts a player where they were, and at the spawn when that tile is no longer free', () => {
    const { map } = sketch('.#.', '...', '...');
    const world = createWorld(map);
    expect(addPlayer(world, { id: 'a', name: 'a', at: { x: 2, y: 2 } }, () => 0)).toMatchObject({
      x: 2,
      y: 2,
    });
    expect(addPlayer(world, { id: 'b', name: 'b', at: { x: 1, y: 0 } }, () => 0)).toMatchObject(map.spawn);
  });
});
