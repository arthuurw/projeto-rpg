import { readFileSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { items, worldMap } from '@rpg/content';
import { beforeEach, describe, expect, it } from 'vitest';
import places from '../src/assets/sounds/sounds.json' with { type: 'json' };
import { MOTIONS } from '../src/render/people.ts';
import { keepPreference, readPreference } from '../src/sound/preference.ts';
import {
  Backgrounds,
  type Cue,
  EARSHOT,
  Ears,
  nextTake,
  SIGNALS,
  SILENCE,
  type Sound,
  sideOf,
  volumeAt,
  WORK,
} from '../src/sound/rules.ts';
import { MAX_VOICES, Voices } from '../src/sound/voices.ts';
import { WorldState } from '../src/world-state.ts';

const look = { weapon: null, shield: null, head: null, body: null, doing: null, appearance: null };
const person = (id: string, x: number, y: number, change: object = {}) => ({
  id,
  kind: 'player' as const,
  name: id,
  x,
  y,
  look: { ...look, ...change },
});
const monster = (id: string, x: number, y: number) => ({
  id,
  kind: 'monster' as const,
  monster: 'drowned_deckhand',
  health: 6,
  x,
  y,
});
const named = (cues: Cue[]) => cues.map(({ sound }) => sound);

let state: WorldState;
let ears: Ears;
const tell = (news: object) =>
  state.apply({ type: 'tick', tick: 2, enter: [], move: [], leave: [], ...news });
/** Has someone walk to a tile and returns what was heard on the way, in small frames. */
function walk(id: string, x: number, y: number): Cue[] {
  tell({ move: [{ id, steps: [[x, y]] }] });
  return Array.from({ length: 20 }, () => {
    for (const { motion } of state.entities.values()) motion.update(50);
    return ears.listen(state, 0.05);
  }).flat();
}

function enter(x: number, y: number, ...others: Array<ReturnType<typeof person | typeof monster>>) {
  state = new WorldState();
  ears = new Ears(worldMap);
  const entities = [person('me', x, y), ...others];
  const you = { inventory: [{ slot: 0, item: 'coin', quantity: 5 }], equipment: [], skills: { mining: 10 } };
  state.apply({ type: 'welcome', tick: 1, tickMs: 600, self: 'me', entities, you });
  expect(ears.listen(state, 0.05)).toEqual([]);
}
beforeEach(() => enter(45, 50));

describe('what is heard', () => {
  it('has each step sound like the ground it is on', () => {
    expect(named(walk('me', 45, 51))).toEqual(['step_hard']);
    const on = (terrain: string) => {
      for (let y = 1; y < worldMap.size; y++)
        for (let x = 1; x < worldMap.size; x++)
          if (worldMap.terrainAt(x, y) === terrain && worldMap.terrainAt(x - 1, y) === terrain)
            return { x, y };
      throw new Error(`no ${terrain}`);
    };
    const heard = ['plank', 'grass', 'sand', 'mud', 'seabed'].map((terrain) => {
      const { x, y } = on(terrain);
      enter(x - 1, y);
      const [step, ...rest] = walk('me', x, y);
      expect(rest).toEqual([]);
      return step?.sound;
    });
    expect(heard).toEqual(['step_wood', 'step_soft', 'step_soft', 'step_wet', 'step_wet']);
  });

  it('is silent for whoever wakes up in town', () => {
    tell({ leave: ['me'], enter: [person('me', 20, 37)] });
    expect(ears.listen(state, 0.05)).toEqual([]);
  });

  it('leaves out what was walked while nobody was listening, and goes on from there', () => {
    enter(45, 50, person('ana', 40, 50));
    tell({ hits: [{ by: 'x', target: 'me', damage: 1, health: 9, max: 10 }] });
    const steps = [41, 42, 43, 44].map((x) => [x, 51]);
    tell({ move: [{ id: 'ana', steps }] });
    ears.resume(state);
    const heard = Array.from({ length: 30 }, () => {
      for (const { motion } of state.entities.values()) motion.update(50);
      return ears.listen(state, 0.05);
    }).flat();
    expect(state.entities.get('ana')?.motion).toMatchObject({ x: 44, moving: false });
    expect(heard).toEqual([]);
    expect(named(walk('ana', 45, 51))).toEqual(['step_hard']);
  });

  it('has the blow that kills heard by whoever already woke up in town', () => {
    enter(70, 20);
    tell({ hits: [{ by: 'x', target: 'me', damage: 9, health: 0, max: 10 }] });
    tell({ leave: ['me'], enter: [person('me', 45, 47)] });
    expect(ears.listen(state, 0.05)).toMatchObject([{ sound: 'hurt', volume: 0.9 }]);
  });

  it('tells blows with a weapon, with a fist, missed and deadly apart', () => {
    enter(45, 50, monster('m', 46, 50), person('ana', 47, 50, { weapon: 'iron_sword' }));
    const blow = (by: string, damage: number, health: number, target = 'm') => {
      tell({
        hits: [{ by, target, damage, health, max: 6 }],
        leave: health === 0 && target === 'm' ? ['m'] : [],
      });
      return named(ears.listen(state, 0.05));
    };
    expect(blow('ana', 2, 4)).toEqual(['cut']);
    expect(blow('me', 1, 3)).toEqual(['punch']);
    expect(blow('me', 0, 3)).toEqual(['miss']);
    // People do not fall with the cry of a monster.
    expect(blow('m', 10, 0, 'ana')).toEqual(['punch']);
    expect(blow('ana', 3, 0)).toEqual(['cut', 'fall']);
  });

  it('repeats the sound of work for as long as it lasts', () => {
    const during = (doing: string, seconds: number) => {
      enter(45, 50, person('ana', 46, 50, { doing }));
      return Array.from({ length: seconds * 10 }, () => named(ears.listen(state, 0.1))).flat();
    };
    for (const doing of ['mining', 'smithing', 'cooking']) {
      const heard = during(doing, 10);
      expect(new Set(heard)).toEqual(new Set([doing]));
      expect(heard.length).toBeGreaterThan(4);
      expect(heard.length).toBeLessThan(12);
    }
    expect(during('fishing', 10)).toHaveLength(3);
    expect(during('dead', 10)).toEqual([]);
    tell({ look: [{ id: 'ana', ...look }] });
    expect(ears.listen(state, 5)).toEqual([]);
  });

  it('is what the player gains, spends and moves around, each once', () => {
    const heard = (you: object) => {
      tell({ you });
      return named(ears.listen(state, 0.05));
    };
    const coins = { slot: 0, item: 'coin', quantity: 5 };
    const ore = { slot: 1, item: 'copper_ore', quantity: 1 };
    expect(heard({ skills: { mining: 20 }, inventory: [coins, ore] })).toEqual(['gathered']);
    expect(heard({ skills: { mining: 50 } })).toEqual(['gathered', 'level']);
    expect(heard({ inventory: [{ ...coins, quantity: 9 }] })).toEqual(['coins']);
    expect(heard({ inventory: [{ ...coins, quantity: 9 }, ore] })).toEqual(['item']);
    expect(heard({ equipment: [{ slot: 0, item: 'deck_knife', quantity: 1 }] })).toEqual(['item']);
    // Told again as it was, or only held for a moment while it changes hands.
    expect(heard({ inventory: [{ ...coins, quantity: 9, locked: true }, ore] })).toEqual([]);
    expect(heard({ health: { now: 3, max: 10 } })).toEqual([]);
    expect(items.coin).toBeDefined();
  });

  it('fades with distance, to nothing at the edge of sight', () => {
    expect(EARSHOT).toBe(16);
    expect([volumeAt(0), volumeAt(1), volumeAt(16), volumeAt(40)]).toEqual([1, 1, 0, 0]);
    for (let distance = 2; distance < 16; distance++)
      expect(volumeAt(distance)).toBeLessThan(volumeAt(distance - 1));
    enter(45, 50, monster('near', 47, 50), monster('far', 55, 50), monster('gone', 62, 50));
    const hits = ['near', 'far', 'gone'].map((target) => ({ by: 'x', target, damage: 1, health: 5, max: 6 }));
    tell({ hits });
    const cues = ears.listen(state, 0.05);
    expect(cues).toHaveLength(2);
    expect(cues[1]?.volume).toBeLessThan((cues[0]?.volume ?? 0) / 2);
  });
});

describe('what happens to the player', () => {
  const heard = (news: object = {}, after = 0.05) => {
    tell(news);
    return ears.listen(state, after);
  };
  const health = (now: number) => ({ you: { health: { now, max: 10 } } });
  const blow = (damage: number, left: number) => ({
    hits: [{ by: 'm', target: 'me', damage, health: left, max: 10 }],
    ...health(left),
  });
  const says = (id: string) => ({ said: [{ id, name: id, text: 'oi' }] });
  const asks = (id: string) => ({ you: { asked: { id, name: id } } });

  beforeEach(() => {
    enter(45, 50, monster('m', 46, 50), person('ana', 46, 51));
    expect(heard(health(10))).toEqual([]);
  });

  it('sounds apart from what the player does to others', () => {
    expect(named(heard(blow(2, 8)))).toEqual(['hurt']);
    expect(named(heard(blow(0, 8)))).toEqual(['miss']);
    expect(named(heard({ hits: [{ by: 'me', target: 'm', damage: 2, health: 4, max: 6 }] }))).toEqual([
      'punch',
    ]);
  });

  it('tells of death a moment after the blow that did it, once, and not of waking up', () => {
    const cues = heard(blow(10, 0));
    expect(cues).toMatchObject([{ sound: 'hurt' }, { sound: 'death', after: 0.25, distance: 0 }]);
    expect(heard(health(0))).toEqual([]);
    expect(heard(health(10))).toEqual([]);
  });

  it('wakes in silence, though what was lost leaves the backpack then', () => {
    const coins = { slot: 0, item: 'coin', quantity: 100 };
    const ore = { slot: 1, item: 'copper_ore', quantity: 5 };
    heard({ you: { inventory: [coins, ore] } });
    heard(blow(10, 0));
    const back = { health: { now: 10, max: 10 }, inventory: [], equipment: [] };
    expect(heard({ you: back })).toEqual([]);
  });

  it('gives the end of a quest one signal, whatever came with it', () => {
    const quest = (step: string) => ({ quest: 'last_lamp', step, count: 0 });
    heard({ you: { quests: [quest('lantern')], inventory: [], skills: { attack: 0 } } });
    const news = { quests: [quest('done')], skills: { attack: 5000 } };
    const inventory = [{ slot: 0, item: 'coin', quantity: 500 }];
    expect(named(heard({ you: { ...news, inventory } }))).toEqual(['quest']);
    expect(heard({ you: { quests: [quest('done')] } })).toEqual([]);
  });

  it('rings for what others say once in five seconds, whoever says it, and never for oneself', () => {
    expect(heard(says('me'))).toEqual([]);
    expect(named(heard(says('ana')))).toEqual(['said']);
    for (let i = 0; i < 100; i++) expect(heard(says(i % 2 ? 'ana' : 'bia'), 0.04)).toEqual([]);
    expect(named(heard(says('bia'), 1))).toEqual(['said']);
  });

  it('rings for a request when it appears, not while it stands, and rarely again for the same person', () => {
    expect(named(heard(asks('ana')))).toEqual(['asked']);
    expect(heard(asks('ana'), 6)).toEqual([]);
    heard({ you: { asked: null } });
    // Asking again right away, from the same person: thirty seconds in all have to go by.
    expect(heard(asks('ana'), 6)).toEqual([]);
    heard({ you: { asked: null } });
    expect(named(heard(asks('ana'), 20))).toEqual(['asked']);
  });

  it('rings for one request in five seconds, when two take turns', () => {
    expect(named(heard(asks('ana')))).toEqual(['asked']);
    expect(heard(asks('bia'), 1)).toEqual([]);
    expect(named(heard(asks('cid'), 5))).toEqual(['asked']);
  });

  it('says nothing of what was already so on coming in, or back', () => {
    const quests = [{ quest: 'last_lamp', step: 'done', count: 0 }];
    const you = { health: { now: 0, max: 10 }, asked: { id: 'ana', name: 'ana' }, quests };
    const entities = [person('me', 45, 50)];
    state.apply({
      type: 'welcome',
      tick: 9,
      tickMs: 600,
      self: 'me',
      entities,
      you: { ...you, inventory: [] },
    });
    expect(ears.listen(state, 0.05)).toEqual([]);
    expect(heard({ you })).toEqual([]);
  });
});

describe('sides', () => {
  const mining = (dx: number, dy: number, yaw: number) => {
    enter(45, 50, person('ana', 45 + dx, 50 + dy, { doing: 'mining' }));
    return ears.listen(state, 1, yaw).find(({ sound }) => sound === 'mining')?.pan ?? Number.NaN;
  };

  it('are those of the screen, however the camera is turned', () => {
    // North up: east is right. Then from each of the other three sides.
    expect(mining(8, 0, 0)).toBeCloseTo(0.35);
    expect(mining(-8, 0, 0)).toBeCloseTo(-0.35);
    expect(mining(8, 0, Math.PI)).toBeCloseTo(-0.35);
    expect(mining(0, 8, Math.PI / 2)).toBeCloseTo(-0.35);
    expect(mining(0, 8, -Math.PI / 2)).toBeCloseTo(0.35);
    // Straight up or down the screen is in the middle.
    expect(mining(0, 8, 0)).toBeCloseTo(0);
  });

  it('never leave an ear out', () => {
    expect(sideOf(EARSHOT, 0, 0)).toBeCloseTo(0.7);
    expect(sideOf(-100, 0, 0)).toBeCloseTo(-0.7);
    for (let yaw = 0; yaw < 7; yaw += 0.1) expect(Math.abs(sideOf(30, -30, yaw))).toBeLessThanOrEqual(0.7);
  });

  it('are the middle for what happens to the player', () => {
    enter(45, 50, monster('m', 49, 50));
    const blow = (by: string, target: string, damage: number) => {
      tell({ hits: [{ by, target, damage, health: 5, max: 6 }] });
      return ears.listen(state, 0.05, 0).map(({ sound, pan = 0 }) => [sound, Math.sign(pan)]);
    };
    expect(blow('m', 'me', 2)).toEqual([['hurt', 0]]);
    expect(blow('m', 'me', 0)).toEqual([['miss', 0]]);
    expect(blow('me', 'm', 2)).toEqual([['punch', 1]]);
    expect(blow('me', 'm', 0)).toEqual([['miss', 1]]);
    tell({ you: { inventory: [] } });
    for (const { pan = 0 } of ears.listen(state, 0.05, 0)) expect(pan).toBe(0);
  });
});

describe('signals', () => {
  it('are told apart by how long they last', () => {
    const lasting = (['said', 'asked', 'death', 'quest', 'level'] as const).map(
      (name) => places.effects[name][0]?.seconds ?? 0,
    );
    for (let i = 1; i < lasting.length; i++)
      expect(lasting[i]).toBeGreaterThan((lasting[i - 1] as number) + 0.1);
    for (const name of ['said', 'asked', 'quest', 'death'] as const)
      expect(places.effects[name]).toHaveLength(1);
    expect(places.effects.hurt.length).toBeGreaterThanOrEqual(3);
  });
});

describe('variation', () => {
  it('draws every common effect from three recordings or more, and every signal from one', () => {
    for (const [name, takes] of Object.entries(places.effects)) {
      const signal = SIGNALS.has(name as Sound);
      expect([name, signal ? takes.length === 1 : takes.length >= 3]).toEqual([name, true]);
    }
  });

  it('keeps every miss as short as a swing', () => {
    for (const { seconds } of places.effects.miss) expect(seconds).toBeLessThanOrEqual(0.3);
  });

  it('never plays the same recording twice in a row, and plays all of them', () => {
    for (const count of [3, 4]) {
      let last: number | undefined;
      const seen = new Set<number>();
      for (let i = 0; i < 1000; i++) {
        const take = nextTake(count, last, (i * 0.618_034) % 1);
        expect(take).not.toBe(last);
        seen.add(take);
        last = take;
      }
      expect([...seen].sort()).toEqual(Array.from({ length: count }, (_, i) => i));
    }
    // A signal has one, and it is always that one.
    expect(nextTake(1, 0, 0.99)).toBe(0);
  });
});

describe('voices', () => {
  it('are at most 16, and the farthest gives way to a closer one', () => {
    const voices = new Voices();
    const cut: number[] = [];
    const play = (distance: number) => voices.play(distance, () => () => cut.push(distance));
    expect(MAX_VOICES).toBe(16);
    for (let distance = 1; distance <= 16; distance++) expect(play(distance / 2)).toBe(true);
    expect(voices.count).toBe(16);
    expect(play(8)).toBe(false);
    expect(play(12)).toBe(false);
    expect(cut).toEqual([]);
    expect(play(4)).toBe(true);
    expect(cut).toEqual([8]);
    expect(voices.count).toBe(16);
  });

  it('are free again when a sound ends', () => {
    const voices = new Voices();
    const ends: Array<() => void> = [];
    for (let i = 0; i < 16; i++)
      voices.play(1, (ended) => {
        ends.push(ended);
        return () => {};
      });
    expect(voices.play(1, () => () => {})).toBe(false);
    ends[3]?.();
    expect(voices.count).toBe(15);
    expect(voices.play(9, () => () => {})).toBe(true);
  });
});

describe('backgrounds', () => {
  const backgrounds = new Backgrounds(worldMap);

  it('are the sea by the sea and the town in town, and little of either by the mine', () => {
    expect(backgrounds.at(17, 37).sea).toBeGreaterThan(0.9);
    expect(backgrounds.at(17, 37).town).toBeLessThan(0.3);
    expect(backgrounds.at(45, 47).town).toBe(1);
    expect(backgrounds.at(45, 47).sea).toBeLessThan(0.5);
    const mine = backgrounds.at(78, 16);
    expect(mine.sea + mine.town).toBeLessThan(0.15);
  });

  it('have one of their own in the mine, the marsh and the inland coast, and none of them in town', () => {
    expect(backgrounds.at(78, 16)).toMatchObject({ mine: 1, marsh: 0 });
    expect(backgrounds.at(80, 53)).toMatchObject({ marsh: 1, mine: 0 });
    // Far inland: no region of its own, and out of reach of the sea and the houses.
    expect(backgrounds.at(45, 14)).toMatchObject({ coast: 1, mine: 0, marsh: 0, town: 0 });
    expect(backgrounds.at(45, 45)).toMatchObject({ town: 1, mine: 0, marsh: 0, coast: 0 });
  });

  it('leave the town, the pier, the lighthouse and the ebb as the sea and the town make them', () => {
    const settled = ['porto_candeia', 'cais_velho', 'farol', 'vazante'];
    for (let y = 0; y < worldMap.size; y++)
      for (let x = 0; x < worldMap.size; x++)
        if (worldMap.isWalkable(x, y) && settled.includes(worldMap.regionAt(x, y).id))
          expect(backgrounds.at(x, y)).toMatchObject({ mine: 0, marsh: 0, coast: 0 });
  });

  it('leave no tile where one walks in silence, and never add up to more than two', () => {
    const silent: string[] = [];
    let most = 0;
    for (let y = 0; y < worldMap.size; y++) {
      for (let x = 0; x < worldMap.size; x++) {
        if (!worldMap.isWalkable(x, y)) continue;
        const levels = Object.values(backgrounds.at(x, y));
        if (Math.max(...levels) < 0.2) silent.push(`${x},${y}`);
        most = Math.max(
          most,
          levels.reduce((sum, level) => sum + level, 0),
        );
      }
    }
    expect(silent).toEqual([]);
    expect(most).toBeLessThanOrEqual(2 + 1e-9);
  });

  it('come and go little by little, whichever way one walks', () => {
    let steepest = 0;
    for (let y = 0; y < worldMap.size - 1; y += 0.5) {
      for (let x = 0; x < worldMap.size - 1; x += 0.5) {
        const here = backgrounds.at(x, y);
        for (const [dx, dy] of [
          [0.25, 0],
          [0, 0.25],
          [0.18, 0.18],
          [0.18, -0.18],
        ] as const) {
          const there = backgrounds.at(x + dx, y + dy);
          for (const name of Object.keys(here) as Array<keyof typeof here>)
            steepest = Math.max(steepest, Math.abs(here[name] - there[name]));
        }
      }
    }
    expect(steepest).toBeLessThan(0.08);
  }, 60_000);
});

describe('preference', () => {
  const storeWith = (value: string | null) => {
    let kept = value;
    return () => ({
      getItem: () => kept,
      setItem: (_: string, next: string) => {
        kept = next;
      },
    });
  };

  it('starts at half, and is remembered', () => {
    const store = storeWith(null);
    expect(readPreference(store)).toEqual({ volume: 0.5, muted: false });
    keepPreference(store, { volume: 0.2, muted: true });
    expect(readPreference(store)).toEqual({ volume: 0.2, muted: true });
  });

  it('is half again when what was kept is of no use, or nothing can be kept', () => {
    for (const kept of [
      '{',
      '7',
      'null',
      '{"volume":9,"muted":false}',
      '{"volume":"1","muted":true}',
      '{"volume":0.3}',
    ])
      expect(readPreference(storeWith(kept))).toEqual({ volume: 0.5, muted: false });
    const refusing = () => {
      throw new Error('SecurityError');
    };
    expect(readPreference(refusing)).toEqual({ volume: 0.5, muted: false });
    expect(() => keepPreference(refusing, { volume: 1, muted: false })).not.toThrow();
  });
});

it('has the strokes of work last as long as the motion of the arm', async () => {
  const file = readFileSync(new URL('../src/assets/models/moves.glb', import.meta.url));
  const motions = (await new NodeIO().readBinary(file)).getRoot().listAnimations();
  const secondsOf = (name: string) =>
    Math.max(
      ...(motions.find((motion) => motion.getName() === name)?.listSamplers() ?? []).map(
        (sampler) => sampler.getInput()?.getMax([])[0] ?? 0,
      ),
    );
  expect(WORK.mining?.every).toBeCloseTo(secondsOf(MOTIONS.chop), 3);
  expect(WORK.smithing?.every).toBeCloseTo(secondsOf(MOTIONS.chop), 3);
  expect(WORK.cooking?.every).toBeCloseTo(secondsOf(MOTIONS.use), 3);
});

it('keeps up with the arm for as long as the work goes on, however the frames fall', () => {
  tell({ look: [{ id: 'me', ...look, doing: 'mining' }] });
  let strokes = 0;
  // A minute in frames that never land on a stroke, and a slow one now and then.
  for (let time = 0, i = 0; time < 60; i++) {
    const frame = i % 50 === 0 ? 0.25 : 0.037;
    strokes += ears.listen(state, frame).filter(({ sound }) => sound === 'mining').length;
    time += frame;
  }
  expect(Math.abs(strokes - 60 / (29 / 30))).toBeLessThanOrEqual(1);
});

it('has every background whole in its file, with no gap where it starts again, in 2 MB of sound', () => {
  const bytesOf = (name: string) =>
    readFileSync(new URL(`../src/assets/sounds/${name}`, import.meta.url)).length;
  const loops = Object.values(places.loops);
  expect(Object.keys(places.loops).sort()).toEqual(Object.keys(SILENCE).sort());
  for (const [i, { at, seconds }] of loops.entries()) {
    expect(seconds).toBeLessThanOrEqual(40);
    // A second of the loop itself on each side.
    const next = loops[i + 1];
    if (next) expect(next.at - (at + seconds)).toBeCloseTo(2, 3);
  }
  const last = loops.at(-1);
  expect(bytesOf('backgrounds.mp3') / 8000).toBeGreaterThan((last?.at ?? 0) + (last?.seconds ?? 0) + 1);
  expect(bytesOf('backgrounds.mp3') + bytesOf('effects.mp3')).toBeLessThanOrEqual(2 * 1024 * 1024);
});

it('has every sound in the file, one after the other', () => {
  const all = Object.values(places.effects).flat();
  for (const [i, { at, seconds }] of all.entries()) {
    expect(seconds).toBeGreaterThan(0.02);
    const next = all[i + 1];
    if (next) expect(at + seconds).toBeLessThan(next.at);
  }
  const { size } = {
    size: readFileSync(new URL('../src/assets/sounds/effects.mp3', import.meta.url)).length,
  };
  // 64 kbit/s.
  const last = all.at(-1);
  expect(size / 8000).toBeGreaterThan((last?.at ?? 0) + (last?.seconds ?? 0));
});
