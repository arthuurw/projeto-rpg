import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { impactOf, MAX_SPARKS, SHAKE_SECONDS, Sparks, shakeAt } from '../src/render/impact.ts';
import { WorldState } from '../src/world-state.ts';

const blow = (change: object = {}) => ({ by: 'm1', target: 'p2', damage: 3, health: 5, ...change });

describe('impact', () => {
  it('lights up and throws sparks when a blow lands, and does nothing when it misses', () => {
    expect(impactOf(blow(), 'p1', false)).toMatchObject({ flash: true, shake: false });
    expect(impactOf(blow(), 'p1', false).sparks).toBeGreaterThan(0);
    for (const self of ['p1', 'm1', 'p2'])
      expect(impactOf(blow({ damage: 0 }), self, false)).toEqual({ flash: false, sparks: 0, shake: false });
  });

  it('shakes for whoever gives or takes the blow, unless they asked for less motion', () => {
    expect(['p1', 'm1', 'p2'].map((self) => impactOf(blow(), self, false).shake)).toEqual([
      false,
      true,
      true,
    ]);
    expect(['p1', 'm1', 'p2'].map((self) => impactOf(blow(), self, true).shake)).toEqual([
      false,
      false,
      false,
    ]);
  });

  it('shakes a little, and is still again by the end', () => {
    for (let age = 0; age < SHAKE_SECONDS; age += 0.01) {
      const { x, y } = shakeAt(age);
      expect(Math.hypot(x, y)).toBeLessThan(0.1);
    }
    expect(Math.hypot(shakeAt(0).x, shakeAt(0).y)).toBeGreaterThan(0.03);
    expect(shakeAt(SHAKE_SECONDS)).toEqual({ x: 0, y: 0 });
    expect(shakeAt(Number.POSITIVE_INFINITY)).toEqual({ x: 0, y: 0 });
  });
});

describe('sparks', () => {
  const at = { x: 5, y: 1, z: 5 };

  it('fly away from whoever hit, fall and go out', () => {
    const sparks = new Sparks(() => 0.5);
    sparks.burst(at, { x: 5, z: 4 }, 4);
    sparks.update(0.1);
    expect(sparks.all.every(({ at: { z } }) => z > 5.1)).toBe(true);
    const [rising] = sparks.all;
    const before = rising?.speed.y ?? 0;
    sparks.update(0.1);
    expect(rising?.speed.y).toBeLessThan(before);
    sparks.update(1);
    expect(sparks.all).toEqual([]);
  });

  it('are never more than the limit, and the oldest give way', () => {
    const sparks = new Sparks();
    sparks.glow(at, false);
    const [oldest] = sparks.all;
    for (let i = 0; i < 40; i++) sparks.burst(at, { x: 4, z: 5 }, 20);
    expect(sparks.all).toHaveLength(MAX_SPARKS);
    expect(sparks.all).not.toContain(oldest);
  });

  it('are drawn where they were born, by a page that takes long between frames', () => {
    const sparks = new Sparks();
    sparks.burst(at, { x: 4, z: 5 }, 3);
    sparks.update(5);
    sparks.burst(at, { x: 4, z: 5 }, 8);
    expect(sparks.all).toHaveLength(8);
    expect(sparks.all.every((spark) => spark.at.equals(new THREE.Vector3(5, 1, 5)))).toBe(true);
  });
});

describe('gains', () => {
  it('glow when something is gathered and when a level is reached, and not for each blow', () => {
    const state = new WorldState();
    const learn = (skills: Record<string, number>) => {
      state.apply({ type: 'tick', tick: 1, enter: [], move: [], leave: [], you: { skills } });
      return state.glows.splice(0);
    };
    expect(learn({ mining: 18 })).toEqual(['gathered']);
    expect(learn({ mining: 18, strength: 20 })).toEqual([]);
    expect(learn({ mining: 18, strength: 20, cooking: 10 })).toEqual([]);
    // Level 2 begins at 45.
    expect(learn({ mining: 18, strength: 60, cooking: 10 })).toEqual(['level']);
    expect(learn({ mining: 50, strength: 60, cooking: 10 })).toEqual(['level']);
    // The panel tells them from a list of its own.
    expect(state.gains).toHaveLength(5);
  });
});
