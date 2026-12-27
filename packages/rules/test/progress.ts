import { recipes, resources, type Skill, worldMap } from '@rpg/content';
import { type Action, levelOf, obstacleToProduce } from '../src/index.ts';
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
