import { expect, it } from 'vitest';
import { WorldState } from '../src/world-state.ts';

const player = (id: string, x: number, y: number) => ({ id, kind: 'player' as const, x, y, name: 'Ana' });

it('follows who enters, moves and leaves', () => {
  const state = new WorldState();
  state.apply({ type: 'welcome', tick: 5, tickMs: 600, self: 'p1', entities: [player('p1', 1, 1)] });
  expect(state.self).toMatchObject({ id: 'p1', x: 1, y: 1 });
  state.apply({
    type: 'tick',
    tick: 6,
    enter: [player('p2', 4, 4)],
    move: [
      {
        id: 'p1',
        steps: [
          [2, 1],
          [3, 1],
        ],
      },
    ],
    leave: [],
  });
  expect(state.tick).toBe(6);
  expect(state.self).toMatchObject({ x: 3, y: 1, motion: { x: 1, y: 1 } });
  state.apply({ type: 'tick', tick: 7, enter: [], move: [], leave: ['p2'] });
  expect([...state.entities.keys()]).toEqual(['p1']);
});

it('replaces the whole world on a new welcome', () => {
  const state = new WorldState();
  state.apply({
    type: 'welcome',
    tick: 5,
    tickMs: 600,
    self: 'p1',
    entities: [player('p1', 1, 1), player('p2', 2, 2)],
  });
  state.apply({ type: 'welcome', tick: 1, tickMs: 600, self: 'p9', entities: [player('p9', 7, 7)] });
  expect([...state.entities.keys()]).toEqual(['p9']);
  expect(state.self).toMatchObject({ x: 7, y: 7 });
});
