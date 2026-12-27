import { items, recipes, resources, type Skill, worldMap } from '@rpg/content';
import {
  type Action,
  combatLevel,
  levelOf,
  maxHealth,
  obstacleToProduce,
  STARTER_KIT,
} from '../src/index.ts';
import { Arena } from './arena.ts';

const METALS = [
  { name: 'tidesteel', ore: 'tide_ore', vein: 'tide_vein' },
  { name: 'iron', ore: 'iron_ore', vein: 'iron_vein' },
  { name: 'copper', ore: 'copper_ore', vein: 'copper_vein' },
];
/** Best use of the bars first. */
const PIECES = ['cuirass', 'shield', 'sword', 'helm'];

export interface Progress {
  hours: number;
  levels: Record<'mining' | 'smithing', number>;
  /** Hours at which each metal could first be worked. */
  reached: Record<string, number>;
}

/**
 * Someone who does nothing but mine and forge, from nothing to a full set of the third metal, playing by
 * the real rules on the real map: walking, waiting for veins, storing what they make.
 */
export function minerProgress(random: () => number, limitHours = 40): Progress {
  const arena = new Arena(worldMap);
  arena.random = random;
  const ana = arena.add('ana', undefined, [
    { place: 'inventory', position: 0, item: 'pickaxe', quantity: 1 },
    { place: 'inventory', position: 1, item: 'hammer', quantity: 1 },
  ]);
  const hours = () => (arena.world.now * 0.6) / 3600;
  const reached: Record<string, number> = {};
  const made = new Set<string>();
  const level = (skill: Skill) => levelOf(ana.xp, skill);
  const carried = (item: string) => ana.inventory.slots.filter((stack) => stack?.item === item).length;

  /** Gives an order and lets the world go until it is over. */
  const does = (action: Action, until = () => !ana.activity && !ana.goal && ana.path.length === 0) => {
    arena.tick({ ana: action });
    while (!until()) arena.tick();
  };

  function mine(): void {
    const metal = METALS.find(
      ({ vein }) => level('mining') >= (resources[vein]?.level ?? 99) && canForge(vein),
    );
    if (!metal) throw new Error('nothing to mine');
    reached[metal.name] ??= hours();
    const full = () => ana.inventory.slots.every((stack) => stack);
    while (!full()) {
      const veins = worldMap.nodes.filter(({ resource }) => resource === metal.vein);
      const distance = ({ x, y }: { x: number; y: number }) =>
        Math.max(Math.abs(x - ana.x), Math.abs(y - ana.y));
      const wait = (id: string) => Math.max(0, (arena.world.spent.get(id) ?? 0) - arena.world.now);
      const [best] = veins.sort((a, b) => distance(a) / 2 + wait(a.id) - distance(b) / 2 - wait(b.id));
      if (!best) throw new Error('no veins');
      const before = carried(metal.ore);
      does(
        { action: 'gather', target: best.id },
        () => carried(metal.ore) > before || (!ana.activity && !ana.goal),
      );
    }
  }

  /** Ore of a metal one cannot forge yet only takes up room. */
  function canForge(vein: string): boolean {
    const metal = METALS.find((candidate) => candidate.vein === vein);
    return level('smithing') >= (recipes[`${metal?.name}_bar`]?.level ?? 99);
  }

  function forge(): void {
    does({ action: 'use', target: 'forge' });
    for (const { name } of METALS) {
      const bar = recipes[`${name}_bar`];
      if (bar && !obstacleToProduce(ana, bar))
        does({ action: 'produce', recipe: `${name}_bar`, quantity: 28 });
      for (let made_ = true; made_; ) {
        made_ = false;
        // What is still missing from the set comes before what gives more experience.
        for (const piece of [...PIECES].sort(
          (a, b) => Number(made.has(`${name}_${a}`)) - Number(made.has(`${name}_${b}`)),
        )) {
          const recipe = recipes[`${name}_${piece}`];
          if (!recipe || obstacleToProduce(ana, recipe)) continue;
          does({ action: 'produce', recipe: `${name}_${piece}`, quantity: 1 });
          made.add(`${name}_${piece}`);
          made_ = true;
          break;
        }
      }
    }
  }

  function store(): void {
    does({ action: 'use', target: 'bank' });
    ana.inventory.slots.forEach((stack, slot) => {
      if (!stack || ['pickaxe', 'hammer'].includes(stack.item)) return;
      if (ana.inventory.slots[slot]) arena.tick({ ana: { action: 'deposit', slot, quantity: 28 } });
    });
  }

  while (!PIECES.every((piece) => made.has(`tidesteel_${piece}`)) && hours() < limitHours) {
    mine();
    forge();
    store();
  }
  return { hours: hours(), levels: { mining: level('mining'), smithing: level('smithing') }, reached };
}

/**
 * Someone who does nothing but fight, wearing the best of what a smith of their level could have made,
 * until attack and defence reach `goal`. They eat what the drowned drop and what they fish and cook.
 */
export function fighterProgress(random: () => number, goal = 30, limitHours = 40) {
  const arena = new Arena(worldMap);
  arena.random = random;
  const ana = arena.add('ana', undefined, [
    { place: 'inventory', position: 0, item: 'fishing_line', quantity: 1 },
  ]);
  const hours = () => (arena.world.now * 0.6) / 3600;
  const level = (skill: Skill) => levelOf(ana.xp, skill);
  const deaths: number[] = [];
  let kills = 0;
  let earned = 0;

  const tick = (action?: Action) => {
    arena.tick(action ? { ana: action } : {});
    arena.settle();
  };
  const goTo = (action: Action) => {
    tick(action);
    while (ana.path.length > 0 || ana.goal) tick();
  };

  /** Out of the simulation: whoever forges gives them the set as soon as they can wear it. */
  function dress(): void {
    const tier = (skill: 'attack' | 'defence') => (level(skill) >= 15 ? 'iron' : 'copper');
    ana.equipment.slots.splice(
      0,
      4,
      { item: `${tier('attack')}_sword`, quantity: 1 },
      ...['shield', 'helm', 'cuirass'].map((piece) => ({ item: `${tier('defence')}_${piece}`, quantity: 1 })),
    );
  }

  const foodSlot = () => ana.inventory.slots.findIndex((stack) => items[stack?.item ?? '']?.heals);
  const coins = () => ana.inventory.slots.find((stack) => stack?.item === 'coin')?.quantity ?? 0;

  /** Sells what is of no use, then fishes and cooks a backpack of food. */
  function stockUp(): void {
    goTo({ action: 'use', target: 'general_store' });
    ana.inventory.slots.forEach((stack, slot) => {
      if (stack && !['coin', 'fishing_line'].includes(stack.item))
        tick({ action: 'sell', slot, quantity: 28 });
    });
    // It may have stayed in a grave, on the way back.
    if (!ana.inventory.slots.some((stack) => stack?.item === 'fishing_line')) {
      tick({ action: 'buy', item: 'fishing_line', quantity: 1 });
    }
    const fish = level('fishing') >= 15 && level('cooking') >= 15 ? 'seabass' : 'sardine';
    const shoal = worldMap.nodes.find(({ resource }) => resource === `${fish}_shoal`);
    goTo({ action: 'gather', target: shoal?.id ?? '' });
    while (ana.activity) tick();
    goTo({ action: 'use', target: 'stove' });
    tick({ action: 'produce', recipe: `cooked_${fish}`, quantity: 28 });
    while (ana.activity) tick();
    ana.inventory.slots.forEach((stack, slot) => {
      if (stack?.item === 'burnt_fish') tick({ action: 'drop', slot });
    });
  }

  while (Math.min(level('attack'), level('defence')) < goal && hours() < limitHours) {
    dress();
    const style = level('attack') <= level('defence') ? 'attack' : 'defence';
    if (ana.style !== style) tick({ action: 'style', style });
    if (foodSlot() === -1) stockUp();
    const kind =
      combatLevel(ana.xp) >= 22
        ? 'drowned_bosun'
        : combatLevel(ana.xp) >= 9
          ? 'drowned_sailor'
          : 'drowned_deckhand';
    const [spot] = worldMap.spawns.filter(({ monster }) => monster === kind);
    if (!spot) throw new Error(`no ${kind}`);
    if (Math.hypot(ana.x - spot.x, ana.y - spot.y) > 14)
      goTo({ action: 'walk', target: { x: spot.x - 2, y: spot.y } });
    const near = [...arena.world.monsters.values()]
      .filter((monster) => monster.kind === kind && monster.returnsAt === null)
      .sort((a, b) => Math.hypot(a.x - ana.x, a.y - ana.y) - Math.hypot(b.x - ana.x, b.y - ana.y))[0];
    if (!near) {
      tick();
      continue;
    }
    if (ana.fight?.target !== near.id) tick({ action: 'attack', target: near.id });
    if (!ana.fight) goTo({ action: 'walk', target: near.home });
    while (near.returnsAt === null && ana.health > 0 && ana.fight) {
      const slot = foodSlot();
      const weak = ana.health <= maxHealth(ana.xp) * 0.45;
      if (weak && slot === -1) break;
      tick(weak ? { action: 'eat', slot } : undefined);
    }
    if (ana.health === 0) {
      deaths.push(hours());
      while (ana.health === 0) tick();
      // Their things are left out of it, except for what buys the next meal.
      arena.world.graves.clear();
    } else if (near.returnsAt !== null) {
      kills += 1;
      tick();
      tick();
      const before = coins();
      for (const item of [...arena.world.ground.values()].filter(({ owner }) => owner === 'ana')) {
        goTo({ action: 'pick_up', target: item.id });
      }
      earned += coins() - before;
    }
  }
  return {
    hours: hours(),
    deaths: deaths.length,
    kills,
    earned,
    levels: Object.fromEntries(
      (['attack', 'defence', 'vitality'] as const).map((skill) => [skill, level(skill)]),
    ),
  };
}

/**
 * Someone new who does what the journal says and nothing else, on the real map: the whole first quest,
 * selling only what is left over from it.
 */
export function newcomerQuest(random: () => number, kit = STARTER_KIT) {
  const arena = new Arena(worldMap);
  arena.random = random;
  const ana = arena.add('ana', undefined, [...kit]);
  let deaths = 0;
  const tick = (action?: Action): string | null => {
    const { rejections } = arena.tick(action ? { ana: action } : {});
    arena.settle();
    return rejections.find(({ player }) => player === 'ana')?.reason ?? null;
  };
  const goTo = (action: Action) => {
    tick(action);
    while (ana.path.length > 0 || ana.goal) tick();
  };
  const slotOf = (item: string) => ana.inventory.slots.findIndex((stack) => stack?.item === item);
  const holds = (item: string) => ana.inventory.slots.filter((stack) => stack?.item === item).length;
  const must = (reason: string | null) => {
    if (reason) throw new Error(`${reason} at ${JSON.stringify(ana.quests)} after ${arena.world.now} ticks`);
  };
  const visit = (target: string, action: Action) => {
    goTo({ action: 'use', target });
    must(tick(action));
  };
  const quest = { action: 'quest', quest: 'last_lamp' } as const;
  const gather = (resource: string, item: string, wanted: number) => {
    const node = worldMap.nodes.find((candidate) => candidate.resource === resource);
    goTo({ action: 'gather', target: node?.id ?? '' });
    while (holds(item) < wanted) tick();
  };
  const produce = (station: string, recipe: string, quantity: number) => {
    visit(station, { action: 'produce', recipe, quantity });
    while (ana.activity) tick();
  };

  /** Without the money for it, seaweed takes no tool and the store buys it. */
  const buy = (item: string) => {
    const coins = () => ana.inventory.slots.find((stack) => stack?.item === 'coin')?.quantity ?? 0;
    while (coins() < (items[item]?.value ?? 0)) {
      gather('seaweed_bed', 'seaweed', 14);
      visit('general_store', { action: 'sell', slot: slotOf('seaweed'), quantity: 28 });
    }
    visit('general_store', { action: 'buy', item, quantity: 1 });
  };

  visit('quiteria', quest);
  buy('pickaxe');
  buy('hammer');
  gather('copper_vein', 'copper_ore', 4);
  produce('forge', 'copper_bar', 2);
  produce('forge', 'lantern', 1);
  visit('quiteria', quest);

  buy('fishing_line');
  while (slotOf('cooked_sardine') === -1) {
    gather('sardine_shoal', 'raw_sardine', 4);
    produce('stove', 'cooked_sardine', 4);
  }
  visit('quiteria', quest);

  const knife = slotOf('deck_knife');
  if (knife !== -1) must(tick({ action: 'equip', slot: knife }));
  while ((ana.quests.last_lamp?.count ?? 0) < 3) {
    if (ana.health === 0) {
      deaths += 1;
      while (ana.health === 0) tick();
    }
    const food = ana.inventory.slots.findIndex((stack) => items[stack?.item ?? '']?.heals);
    if (ana.health <= 4 && food !== -1) tick({ action: 'eat', slot: food });
    const [near] = [...arena.world.monsters.values()]
      .filter(({ kind, returnsAt }) => kind === 'drowned_deckhand' && returnsAt === null)
      .sort((a, b) => Math.hypot(a.x - ana.x, a.y - ana.y) - Math.hypot(b.x - ana.x, b.y - ana.y));
    if (near && Math.hypot(near.x - ana.x, near.y - ana.y) > 14) goTo({ action: 'walk', target: near.home });
    else if (near && ana.fight?.target !== near.id) tick({ action: 'attack', target: near.id });
    else tick();
  }
  visit('quiteria', quest);
  return { minutes: (arena.world.now * 0.6) / 60, deaths, player: ana };
}
