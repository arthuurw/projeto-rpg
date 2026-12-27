import { describe, expect, it } from 'vitest';
import { createTickLoop } from '../src/tick-loop.ts';

/** A clock that only moves when told to, holding at most the one callback the loop schedules. */
function fakeTime() {
  let time = 0;
  let pending: { at: number; callback: () => void } | null = null;
  return {
    now: () => time,
    schedule: (callback: () => void, delayMs: number) => {
      const entry = { at: time + delayMs, callback };
      pending = entry;
      return () => {
        if (pending === entry) pending = null;
      };
    },
    /** Time spent without returning to the event loop. */
    block: (ms: number) => {
      time += ms;
    },
    advanceTo: (target: number) => {
      while (pending && pending.at <= target) {
        const { at, callback } = pending;
        pending = null;
        time = Math.max(time, at);
        callback();
      }
      time = Math.max(time, target);
    },
  };
}

function setup(onTick: (tick: number, clock: ReturnType<typeof fakeTime>) => void = () => {}) {
  const clock = fakeTime();
  const starts: Array<[tick: number, at: number]> = [];
  const loop = createTickLoop({
    intervalMs: 600,
    now: clock.now,
    schedule: clock.schedule,
    onTick: (tick) => {
      starts.push([tick, clock.now()]);
      onTick(tick, clock);
    },
  });
  loop.start();
  return { clock, loop, starts };
}

describe('tick loop', () => {
  it('ticks every 600 ms with consecutive numbers', () => {
    const { clock, starts } = setup();
    clock.advanceTo(1800);
    expect(starts).toEqual([
      [1, 600],
      [2, 1200],
      [3, 1800],
    ]);
  });

  it('does not add the time a tick takes to the next one', () => {
    const { clock, loop, starts } = setup((_tick, c) => c.block(100));
    clock.advanceTo(1850);
    expect(starts.map(([, at]) => at)).toEqual([600, 1200, 1800]);
    expect(loop.missed).toBe(0);
  });

  it('keeps the grid when late by less than an interval', () => {
    const { clock, loop, starts } = setup();
    clock.block(1100);
    clock.advanceTo(1200);
    expect(starts).toEqual([
      [1, 1100],
      [2, 1200],
    ]);
    expect(loop.missed).toBe(0);
  });

  it('runs one tick after a stall, counts the lost ones and realigns', () => {
    const { clock, loop, starts } = setup();
    clock.advanceTo(600);
    clock.block(600 + 3000);
    clock.advanceTo(4800);
    expect(starts).toEqual([
      [1, 600],
      [2, 4200],
      [3, 4800],
    ]);
    expect(loop.missed).toBe(5);
  });

  it('stops, even from inside a tick', () => {
    const clock = fakeTime();
    const seen: number[] = [];
    const loop = createTickLoop({
      intervalMs: 600,
      now: clock.now,
      schedule: clock.schedule,
      onTick: (tick) => {
        seen.push(tick);
        if (tick === 2) loop.stop();
      },
    });
    loop.start();
    clock.advanceTo(6000);
    expect(seen).toEqual([1, 2]);
    expect(loop.sinceLastTick()).toBe(4800);
  });
});
