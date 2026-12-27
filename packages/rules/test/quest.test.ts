import {
  contentTexts,
  items,
  monsters,
  QUEST_DONE,
  quests,
  recipes,
  resources,
  worldMap,
} from '@rpg/content';
import { describe, expect, it } from 'vitest';
import { type Player, STARTER_KIT, snapshotOf } from '../src/index.ts';
import { Arena, carrying, contents, sketch } from './arena.ts';
import { newcomerQuest } from './progress.ts';

const quest = { action: 'quest', quest: 'last_lamp' } as const;
const { map } = sketch('SQ....', '......', '......', '......', '......', '.....d');

/** Someone in front of whoever gives the quest. */
function withQuiteria(things: string[] = [], step?: string, count = 0) {
  const arena = new Arena(map);
  const ana = arena.add('ana', undefined, carrying(...things));
  if (step) ana.quests.last_lamp = { step, count };
  arena.tick({ ana: { action: 'use', target: 'quiteria' } });
  expect(ana.window).toBe('quiteria');
  return { arena, ana };
}
const stepOf = (player: Player) => player.quests.last_lamp;

describe('the last lamp', () => {
  it('is offered, and only starts when accepted in front of who gives it', () => {
    const { arena, ana } = withQuiteria();
    expect(stepOf(ana)).toBeUndefined();
    arena.tick({ ana: { action: 'close' } });
    expect(arena.reasonFor('ana', quest)).toBe('not_there');
    expect(arena.reasonFor('ana', { action: 'quest', quest: 'constructor' })).toBe('not_there');
    arena.tick({ ana: { action: 'use', target: 'quiteria' } });
    expect(arena.reasonFor('ana', quest)).toBeNull();
    expect(stepOf(ana)).toEqual({ step: 'lantern', count: 0 });
    expect(arena.reasonFor('ana', quest)).toBe('not_yet');
  });

  it('takes the item, gives what it has to and moves on, all at once', () => {
    const { arena, ana } = withQuiteria(['1 lantern', '1 lantern', '4 coin'], 'lantern');
    expect(arena.reasonFor('ana', quest)).toBeNull();
    expect(contents(ana.inventory)).toEqual(['1: 1 lantern', '2: 14 coin']);
    expect(stepOf(ana)).toEqual({ step: 'meal', count: 0 });
    expect(ana.ledger).toMatchObject([
      { reason: 'quest', item: 'lantern', quantity: 1, from: 'character', fromId: 'ana', to: 'game' },
      { reason: 'quest', item: 'coin', quantity: 10, from: 'game', to: 'character', toId: 'ana' },
    ]);
    expect(snapshotOf(ana).quests).toEqual({ last_lamp: { step: 'meal', count: 0 } });
  });

  it('counts only those defeated during the step, up to what it asks', () => {
    const { arena, ana } = withQuiteria([], 'meal');
    const [monster] = arena.world.monsters.values();
    if (!monster) throw new Error('no monster');
    arena.random = () => 0;
    const defeat = () => {
      Object.assign(ana, { x: monster.x, y: monster.y, health: 10, attackAt: 0 });
      Object.assign(monster, { health: 1, returnsAt: null, target: null });
      arena.tick({ ana: { action: 'attack', target: monster.id } });
      expect(monster.returnsAt).not.toBeNull();
      arena.settle();
    };
    defeat();
    expect(stepOf(ana)).toEqual({ step: 'meal', count: 0 });
    ana.quests.last_lamp = { step: 'courage', count: 0 };
    for (let i = 1; i <= 4; i++) {
      defeat();
      expect(stepOf(ana)?.count).toBe(Math.min(3, i));
    }
  });

  it('rewards once, and waits for room', () => {
    const { arena, ana } = withQuiteria(Array(27).fill('1 bread'), 'courage', 3);
    expect(arena.reasonFor('ana', quest)).toBe('inventory_full');
    expect([stepOf(ana), contents(ana.inventory).length, ana.ledger]).toEqual([
      { step: 'courage', count: 3 },
      27,
      [],
    ]);
    ana.inventory.slots[0] = null;
    expect(arena.reasonFor('ana', quest)).toBeNull();
    expect(stepOf(ana)?.step).toBe(QUEST_DONE);
    expect(contents(ana.inventory)).toEqual(expect.arrayContaining(['0: 100 coin', '27: 1 keeper_hood']));
    expect(ana.xp).toEqual({ smithing: 200, cooking: 200, vitality: 200 });
    for (let i = 0; i < 3; i++) expect(arena.reasonFor('ana', quest)).toBe('not_yet');
    expect(ana.ledger).toHaveLength(2);
  });

  it('leaves alone what this version does not know', () => {
    const { arena, ana } = withQuiteria(['1 lantern'], 'a_step_from_tomorrow', 7);
    ana.quests.another_quest = { step: 'x', count: 1 };
    expect(arena.reasonFor('ana', quest)).toBe('not_yet');
    expect(snapshotOf(ana).quests).toEqual({
      last_lamp: { step: 'a_step_from_tomorrow', count: 7 },
      another_quest: { step: 'x', count: 1 },
    });
    expect(contents(ana.inventory)).toHaveLength(1);
  });

  it('can be done by someone new with the starter kit, on the real map', () => {
    for (const seed of [3, 71, 502]) {
      let state = seed;
      const random = () => {
        state = (state * 16807) % 2147483647;
        return state / 2147483647;
      };
      // Also by someone who has spent everything before accepting it.
      for (const kit of [STARTER_KIT, []]) {
        const { minutes, player } = newcomerQuest(random, kit);
        expect(player.quests.last_lamp?.step).toBe(QUEST_DONE);
        expect(minutes).toBeLessThan(30);
      }
    }
  });
});

it('asks only for what exists and can be made, and says everything in both languages', () => {
  const made = [
    ...Object.values(recipes).map(({ product }) => product),
    ...Object.values(resources).map(({ item }) => item),
  ];
  for (const [id, { giver, steps }] of Object.entries(quests)) {
    expect(worldMap.stations.find((station) => station.id === giver)?.kind).toBe('giver');
    for (const step of steps) {
      if (step.kind === 'deliver') expect(made).toContain(step.item);
      else expect(monsters).toHaveProperty(step.monster);
      for (const item of [...step.tools, ...Object.keys(step.gives)]) expect(items).toHaveProperty(item);
    }
    const stages = [...steps.map((step) => step.id), QUEST_DONE];
    const keys = [
      `quest.${id}`,
      `quest.${id}.offer`,
      ...stages.flatMap((s) => [`quest.${id}.${s}`, `quest.${id}.${s}.journal`]),
    ];
    for (const key of keys)
      for (const texts of [contentTexts.pt, contentTexts.en]) expect(texts).toHaveProperty([key]);
  }
});
