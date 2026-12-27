import { buildMap } from '@rpg/content';
import type { ServerMessage } from '@rpg/protocol';
import { describe, expect, it } from 'vitest';
import { createGame } from '../src/game.ts';

const size = 60;
const map = buildMap({
  size,
  fill: 'grass',
  spawn: { x: 10, y: 10 },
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
  objects: [],
});

function setup() {
  // 0.5 puts everyone exactly on the spawn.
  const game = createGame({ map, tickMs: 600, random: () => 0.5 });
  let tick = 0;
  const join = (tab: string) => {
    const messages: ServerMessage[] = [];
    let replaced = 0;
    const seat = game.join(
      {
        send: (message) => messages.push(message),
        replaced: () => {
          replaced++;
          // As a real connection does when it hangs up.
          seat.leave();
        },
      },
      tab,
    );
    return {
      ...seat,
      messages,
      last: () => messages.at(-1),
      wasReplaced: () => replaced > 0,
      walk: (seq: number, x: number, y: number) =>
        seat.submit({ type: 'intent', seq, action: 'walk', target: { x, y } }),
    };
  };
  const run = (ticks = 1) => {
    for (let i = 0; i < ticks; i++) game.tick(++tick);
  };
  return { game, join, run };
}

describe('game', () => {
  it('shows players to each other and reports only what changes', () => {
    const { join, run } = setup();
    const a = join('a');
    const b = join('b');
    expect(b.last()).toMatchObject({ type: 'welcome', self: 'p2', entities: [{ id: 'p1' }, { id: 'p2' }] });
    run();
    expect(a.last()).toEqual({
      type: 'tick',
      tick: 1,
      enter: [{ id: 'p2', kind: 'player', x: 10, y: 10 }],
      move: [],
      leave: [],
    });
    b.walk(1, 13, 10);
    run();
    expect(a.last()).toEqual({
      type: 'tick',
      tick: 2,
      enter: [],
      move: [
        {
          id: 'p2',
          steps: [
            [11, 10],
            [12, 10],
          ],
        },
      ],
      leave: [],
    });
    expect(b.last()).toMatchObject({ tick: 2, ack: 1 });
    b.leave();
    run();
    expect(a.last()).toEqual({ type: 'tick', tick: 3, enter: [], move: [], leave: ['p2'] });
  });

  it('applies only the last of several intents in a tick', () => {
    const { join, run } = setup();
    const a = join('a');
    a.walk(1, 20, 10);
    a.walk(2, 10, 20);
    run();
    expect(a.last()).toMatchObject({
      ack: 2,
      move: [
        {
          id: 'p1',
          steps: [
            [10, 11],
            [10, 12],
          ],
        },
      ],
    });
    run();
    expect(a.last()).not.toHaveProperty('ack');
  });

  it('says why an intent was refused', () => {
    const { join, run } = setup();
    const a = join('a');
    a.walk(4, 60, 0);
    run();
    expect(a.messages.slice(-2)).toEqual([
      { type: 'rejected', seq: 4, reason: 'out_of_map' },
      { type: 'tick', tick: 1, ack: 4, enter: [], move: [], leave: [] },
    ]);
  });

  it('says nothing about a player 17 tiles away, and welcomes it back at 16', () => {
    const { join, run } = setup();
    const a = join('a');
    const b = join('b');
    run();
    b.walk(1, 27, 10);
    run(8);
    expect(a.last()).toMatchObject({
      move: [
        {
          id: 'p2',
          steps: [
            [25, 10],
            [26, 10],
          ],
        },
      ],
    });
    run();
    expect(a.last()).toEqual({ type: 'tick', tick: 10, enter: [], move: [], leave: ['p2'] });
    b.walk(2, 40, 10);
    run(3);
    expect(a.last()).toEqual({ type: 'tick', tick: 13, enter: [], move: [], leave: [] });
    b.walk(3, 26, 10);
    run(4);
    expect(a.messages.slice(-4).flatMap((m) => (m.type === 'tick' ? m.enter : []))).toEqual([
      { id: 'p2', kind: 'player', x: 26, y: 10 },
    ]);
  });

  it('hands the player over to a new connection of the same tab', () => {
    const { game, join, run } = setup();
    const before = join('a');
    before.walk(1, 12, 10);
    run();
    const after = join('a');
    expect(before.wasReplaced()).toBe(true);
    expect(after.last()).toMatchObject({ self: 'p1', entities: [{ id: 'p1', x: 12, y: 10 }] });
    before.walk(2, 0, 0);
    before.leave();
    run();
    expect(game.playerCount).toBe(1);
    expect(after.last()).toEqual({ type: 'tick', tick: 2, enter: [], move: [], leave: [] });
  });
});
