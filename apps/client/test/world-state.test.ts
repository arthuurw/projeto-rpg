import type { ServerMessage } from '@rpg/protocol';
import { expect, it } from 'vitest';
import { WorldState } from '../src/world-state.ts';

const look = { weapon: null, shield: null, head: null, body: null, doing: null, appearance: null };
const player = (id: string, x: number, y: number) => ({
  id,
  kind: 'player' as const,
  x,
  y,
  name: 'Ana',
  look,
});

it('follows who enters, moves and leaves', () => {
  const state = new WorldState();
  state.apply({ type: 'welcome', tick: 5, tickMs: 600, self: 'p1', entities: [player('p1', 1, 1)], you: {} });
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
    you: {},
  });
  state.apply({ type: 'maintenance', inMs: 60_000 });
  expect(state.maintenanceAt).toBeGreaterThan(performance.now() + 50_000);
  state.apply({ type: 'welcome', tick: 1, tickMs: 600, self: 'p9', entities: [player('p9', 7, 7)], you: {} });
  // The one that was announced is over: the server says so again when it is not.
  expect(state.maintenanceAt).toBeNull();
  expect([...state.entities.keys()]).toEqual(['p9']);
  expect(state.self).toMatchObject({ x: 7, y: 7 });
});

it('keeps apart people, things on the ground and what only the player knows', () => {
  const state = new WorldState();
  const bread = { slot: 0, item: 'bread', quantity: 1 };
  const you = { inventory: [bread], equipment: [], window: null };
  state.apply({ type: 'welcome', tick: 1, tickMs: 600, self: 'p1', entities: [player('p1', 1, 1)], you });
  const thing = { id: 'g1', kind: 'item' as const, x: 2, y: 2, item: 'coin', quantity: 5 };
  state.apply({
    type: 'tick',
    tick: 2,
    enter: [thing],
    move: [],
    leave: [],
    look: [
      {
        id: 'p1',
        weapon: 'deck_knife',
        shield: null,
        head: null,
        body: null,
        doing: 'mining',
        appearance: null,
      },
    ],
    you: { window: 'bank', bank: [bread] },
  });
  expect([...state.entities.keys()]).toEqual(['p1']);
  expect([...state.ground.values()]).toEqual([thing]);
  expect(state.self?.look).toEqual({
    weapon: 'deck_knife',
    shield: null,
    head: null,
    body: null,
    doing: 'mining',
    appearance: null,
  });
  expect([state.window, state.bank, state.inventory]).toEqual(['bank', [bread], [bread]]);
  const { revision } = state;
  state.apply({ type: 'tick', tick: 3, enter: [], move: [], leave: ['g1'] });
  expect(state.ground.size).toBe(0);
  expect(state.revision).toBe(revision);
});

it('knows which veins are spent, and what was earned but not what one already had', () => {
  const state = new WorldState();
  const vein = { id: 'n1', kind: 'spent' as const, x: 2, y: 2, node: 'copper_vein_1' };
  const you = { skills: { mining: 100 }, activity: { kind: 'gather' as const, node: 'x', waiting: false } };
  state.apply({
    type: 'welcome',
    tick: 1,
    tickMs: 600,
    self: 'p1',
    entities: [player('p1', 1, 1), vein],
    you,
  });
  expect([...state.spent.values()]).toEqual(['copper_vein_1']);
  expect(state.gains).toEqual([]);
  const later = { skills: { mining: 118, cooking: 5 }, activity: null };
  state.apply({ type: 'tick', tick: 2, enter: [], move: [], leave: ['n1'], you: later });
  expect(state.spent.size).toBe(0);
  expect(state.activity).toBeNull();
  expect(state.gains).toEqual([
    { skill: 'mining', before: 100, after: 118 },
    { skill: 'cooking', before: 0, after: 5 },
  ]);
});

it('knows monsters, how hurt everyone is and what the player left behind', () => {
  const state = new WorldState();
  const crab = { id: 'm1', kind: 'monster' as const, x: 2, y: 2, monster: 'drowned_sailor', health: 20 };
  const you = { health: { now: 9, max: 10 }, style: 'strength', graves: [] };
  state.apply({
    type: 'welcome',
    tick: 1,
    tickMs: 600,
    self: 'p1',
    entities: [player('p1', 1, 1), crab],
    you,
  });
  expect(state.entities.get('m1')).toMatchObject({ monster: 'drowned_sailor', health: { now: 20, max: 24 } });
  const [striker, struck] = [state.entities.get('m1'), state.entities.get('p1')];
  const hit = { by: 'm1', target: 'p1', damage: 9, health: 0, max: 10 };
  state.apply({
    type: 'tick',
    tick: 2,
    enter: [],
    move: [],
    leave: ['m1'],
    hits: [hit],
    you: { health: { now: 0, max: 10 } },
  });
  // Who was in it is kept: the one that fell is no longer in sight.
  const felt = [{ ...hit, striker, struck }];
  expect([state.hits, state.self?.health, state.health.now]).toEqual([felt, { now: 0, max: 10 }, 0]);
  expect(state.entities.has('m1')).toBe(false);
  const grave = { id: 'g', x: 1, y: 1, expiresAt: 1500, items: [{ item: 'coin', quantity: 3 }] };
  const born = { ...player('p1', 45, 47) };
  state.apply({ type: 'tick', tick: 3, enter: [born], move: [], leave: [], you: { graves: [grave] } });
  expect([state.self?.x, state.self?.motion.x, state.graves]).toEqual([45, 45, [grave]]);
});

it('hears of a death even when nothing was drawn meanwhile, and tells an old grave from a new one', () => {
  const state = new WorldState();
  const grave = (id: string) => ({ id, x: 1, y: 1, expiresAt: 9, items: [] });
  const news = (you: object) =>
    state.apply({ type: 'tick', tick: 1, enter: [], move: [], leave: [], you } as ServerMessage);
  const [dead, whole] = [
    { now: 0, max: 10 },
    { now: 10, max: 10 },
  ];
  // Left with no health, as someone who comes back in the middle of it.
  state.apply({
    type: 'welcome',
    tick: 1,
    tickMs: 600,
    self: 'p1',
    entities: [],
    you: { health: dead, graves: [] },
  });
  news({ health: whole, graves: [grave('a')] });
  expect(state.deaths).toEqual([{ grave: true }]);
  news({ health: { now: 3, max: 10 } });
  news({ health: dead });
  news({ health: whole });
  expect(state.deaths).toEqual([{ grave: true }, { grave: false }]);
  expect(state.isDead).toBe(false);
});

it('does not take a grave from before for the one of this death, on a page just opened', () => {
  const state = new WorldState();
  const old = { id: 'old', x: 1, y: 1, expiresAt: 9, items: [] };
  const you = { health: { now: 0, max: 10 }, graves: [old] };
  state.apply({ type: 'welcome', tick: 1, tickMs: 600, self: 'p1', entities: [], you } as ServerMessage);
  const back = { health: { now: 10, max: 10 } };
  state.apply({ type: 'tick', tick: 2, enter: [], move: [], leave: [], you: back } as ServerMessage);
  expect(state.deaths).toEqual([{ grave: false }]);
});

it('hears how each trade ended, but not of one from before the page was opened', () => {
  const state = new WorldState();
  const trade = (to: string) =>
    state.apply({
      type: 'tick',
      tick: 1,
      enter: [],
      move: [],
      leave: [],
      you: { trade: { state: to } },
    } as never);
  const you = { trade: { state: 'done' } };
  state.apply({ type: 'welcome', tick: 1, tickMs: 600, self: 'p1', entities: [], you } as never);
  expect(state.endedTrades).toEqual([]);
  // All of it between two drawings.
  for (const to of ['open', 'cancelled', 'open', 'saving', 'done', 'done', 'open']) trade(to);
  expect(state.endedTrades).toEqual(['cancelled', 'done']);
});
