import type { Tile } from '@rpg/content';
import { describe, expect, it } from 'vitest';
import { type Action, birthTile, canSee } from '../src/index.ts';
import { Arena, sketch } from './arena.ts';

function walkTo(target: Tile): Action {
  return { action: 'walk', target };
}

/** Walks from S and returns every tile stepped on. */
function walk(sketched: ReturnType<typeof sketch>, target: Tile): Tile[] {
  const world = new Arena(sketched.map);
  const player = world.add('a');
  const steps = [...(world.tick({ a: walkTo(target) }).moves.get('a') ?? [])];
  while (player.path.length > 0) steps.push(...(world.tick().moves.get('a') ?? []));
  return steps;
}

describe('walking', () => {
  it('goes at most 2 tiles per tick and stops on arrival', () => {
    const { map, mark } = sketch('S...E', '.....', '.....', '.....', '.....');
    const world = new Arena(map);
    const player = world.add('a');
    expect(world.tick({ a: walkTo({ x: 3, y: 0 }) }).moves.get('a')).toEqual([
      { x: 1, y: 0 },
      { x: 2, y: 0 },
    ]);
    expect(world.tick().moves.get('a')).toEqual([{ x: 3, y: 0 }]);
    expect(world.tick().moves.has('a')).toBe(false);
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
    const world = new Arena(map);
    world.add('a');
    world.tick({ a: walkTo({ x: 6, y: 0 }) });
    expect(world.tick({ a: walkTo({ x: 2, y: 6 }) }).moves.get('a')).toEqual([
      { x: 2, y: 1 },
      { x: 2, y: 2 },
    ]);
  });

  it('refuses a target outside the map and keeps the current walk', () => {
    const { map } = sketch('S....', '.....', '.....', '.....', '.....');
    const world = new Arena(map);
    world.add('a');
    world.tick({ a: walkTo({ x: 4, y: 0 }) });
    const result = world.tick({ a: walkTo({ x: 5, y: 0 }) });
    expect(result.rejections.map(({ reason }) => reason)).toEqual(['out_of_map']);
    expect(result.moves.get('a')?.at(-1)).toEqual({ x: 4, y: 0 });
  });

  it('lets players pass through each other', () => {
    const { map } = sketch('S..', '###', '...');
    const world = new Arena(map);
    const a = world.add('a');
    const b = world.add('b');
    b.x = 2;
    world.tick({ a: walkTo({ x: 2, y: 0 }), b: walkTo({ x: 0, y: 0 }) });
    expect([a.x, b.x]).toEqual([2, 0]);
  });

  it('gives newcomers walkable tiles around the spawn', () => {
    const { map } = sketch('#####', '#...#', '#.S.#', '#...#', '#####');
    const birth = (...values: number[]) => birthTile(map, () => values.shift() ?? 0);
    expect(birth(0.5, 0.5)).toEqual({ x: 2, y: 2 });
    expect(birth(0.7, 0.3)).toEqual({ x: 3, y: 1 });
    expect(birth(0, 0)).toEqual({ x: 2, y: 2 });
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
    const world = new Arena(map);
    expect(world.add('a', { x: 2, y: 2 })).toMatchObject({ x: 2, y: 2 });
    expect(world.add('b', { x: 1, y: 0 })).toMatchObject(map.spawn);
  });
});
