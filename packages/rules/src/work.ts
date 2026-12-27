import { type Recipe, type Resource, type ResourceNode, recipes, resources, type Skill } from '@rpg/content';
import { add, copy, countAvailable, hasRoom, take } from './container.ts';
import type { Activity, LedgerLine, Player } from './player.ts';
import { levelOf, MAX_LEVEL } from './skills.ts';
import type { RejectionReason, World } from './world.ts';

/** Food never burns this many levels above what it takes to cook it. */
const SAFE_LEVELS = 20;
const MAX_BURN_CHANCE = 0.5;

/** Chance of one try, growing evenly from level 1 to the last. */
export function gatherChance({ chance: [first, last] }: Resource, level: number): number {
  return first + ((last - first) * (level - 1)) / (MAX_LEVEL - 1);
}

export function burnChance(recipe: Recipe, level: number): number {
  if (!recipe.burnt) return 0;
  return MAX_BURN_CHANCE * Math.max(0, 1 - (level - recipe.level) / SAFE_LEVELS);
}

/** Skill someone is working at, for others to see; nothing while they wait for a vein to come back. */
export function workingAt({ activity }: Player): Skill | null {
  if (!activity) return null;
  if (activity.kind === 'produce') return recipes[activity.recipe]?.skill ?? null;
  return activity.waiting ? null : (resources[activity.resource]?.skill ?? null);
}

/** Why someone cannot work a vein or shoal, or `null` when they can. */
export function obstacleToGather(player: Player, id: string): RejectionReason | null {
  const resource = resources[id];
  if (!resource) return 'not_there';
  if (levelOf(player.xp, resource.skill) < resource.level) return 'level_too_low';
  if (resource.tool && countAvailable(player.inventory, resource.tool) === 0) return 'no_tool';
  if (!hasRoom(player.inventory, { item: resource.item, quantity: 1 })) return 'inventory_full';
  return null;
}

export function obstacleToProduce(player: Player, recipe: Recipe): RejectionReason | null {
  if (levelOf(player.xp, recipe.skill) < recipe.level) return 'level_too_low';
  if (recipe.tool && countAvailable(player.inventory, recipe.tool) === 0) return 'no_tool';
  const missing = Object.entries(recipe.materials).some(
    ([item, quantity]) => countAvailable(player.inventory, item) < quantity,
  );
  return missing ? 'no_materials' : null;
}

export function startGathering(
  world: World,
  player: Player,
  node: ResourceNode,
  seq: number,
): RejectionReason | null {
  const resource = resources[node.resource];
  if (!resource) return 'not_there';
  const obstacle = obstacleToGather(player, node.resource);
  if (obstacle) return obstacle;
  begin(player, {
    kind: 'gather',
    node: node.id,
    resource: node.resource,
    waiting: world.spent.has(node.id),
    nextAt: firstTry(world, player, resource.ticks),
    seq,
  });
  return null;
}

export function startProducing(world: World, player: Player, id: string, quantity: number, seq: number) {
  const recipe = Object.hasOwn(recipes, id) ? recipes[id] : undefined;
  const station = world.map.stations.find((candidate) => candidate.id === player.window);
  if (!recipe || station?.kind !== recipe.station) return 'not_there' satisfies RejectionReason;
  const obstacle = obstacleToProduce(player, recipe);
  if (obstacle) return obstacle;
  begin(player, {
    kind: 'produce',
    recipe: id,
    done: 0,
    total: quantity,
    nextAt: firstTry(world, player, recipe.ticks),
    seq,
  });
  return null;
}

/**
 * When a new activity gets its first try. One that was already due keeps its time, so that asking again,
 * or for something else, neither hurries it nor puts it off.
 */
function firstTry({ now }: World, player: Player, ticks: number): number {
  if (player.readyAt <= now) player.readyAt = now + ticks;
  return player.readyAt;
}

function begin(player: Player, activity: Activity): void {
  player.activity = activity;
  player.news.add('activity');
}

export function stopWorking(player: Player): void {
  if (!player.activity) return;
  player.activity = null;
  player.news.add('activity');
}

/**
 * One tick of whatever the player is doing. Returns what they should be told: why it stopped before
 * they wanted, or that something burned.
 */
export function work(world: World, player: Player, random: () => number): RejectionReason | null {
  const { activity } = player;
  if (!activity) return null;
  return activity.kind === 'gather'
    ? gather(world, player, activity, random)
    : produce(world, player, activity, random);
}

type Gathering = Extract<Activity, { kind: 'gather' }>;
type Producing = Extract<Activity, { kind: 'produce' }>;

function gather(
  world: World,
  player: Player,
  activity: Gathering,
  random: () => number,
): RejectionReason | null {
  const resource = resources[activity.resource];
  if (!resource) return stop(player, null);
  const spent = world.spent.has(activity.node);
  if (spent !== activity.waiting) {
    activity.waiting = spent;
    // Whoever waited by it starts over with everyone else.
    player.readyAt = world.now + resource.ticks;
    activity.nextAt = player.readyAt;
    player.news.add('activity');
  }
  if (spent || world.now < activity.nextAt) return null;
  const obstacle = obstacleToGather(player, activity.resource);
  if (obstacle) return stop(player, obstacle);
  player.readyAt = world.now + resource.ticks;
  activity.nextAt = player.readyAt;
  if (random() >= gatherChance(resource, levelOf(player.xp, resource.skill))) return null;

  add(player.inventory, { item: resource.item, quantity: 1 });
  player.ledger.push(made('gather', player, resource.item, 1));
  gain(player, resource.skill, resource.xp);
  if (resource.respawnTicks) world.spent.set(activity.node, world.now + resource.respawnTicks);
  // Said now rather than after another try that could not have worked.
  return hasRoom(player.inventory, { item: resource.item, quantity: 1 })
    ? null
    : stop(player, 'inventory_full');
}

function produce(
  world: World,
  player: Player,
  activity: Producing,
  random: () => number,
): RejectionReason | null {
  if (world.now < activity.nextAt) return null;
  const recipe = recipes[activity.recipe];
  if (!recipe) return stop(player, null);
  const obstacle = obstacleToProduce(player, recipe);
  if (obstacle) return stop(player, obstacle);

  const burnt = random() < burnChance(recipe, levelOf(player.xp, recipe.skill));
  const product = burnt && recipe.burnt ? recipe.burnt : recipe.product;
  // Tried on a copy: what is spent may be what makes room for what is made.
  const after = copy(player.inventory);
  for (const [item, quantity] of Object.entries(recipe.materials)) take(after, item, quantity);
  if (!add(after, { item: product, quantity: 1 })) return stop(player, 'inventory_full');
  Object.assign(player.inventory.slots, after.slots);
  for (const [item, quantity] of Object.entries(recipe.materials)) {
    player.ledger.push(spent(player, item, quantity));
  }
  player.ledger.push(made('produce', player, product, 1));
  player.news.add('inventory').add('activity');
  if (!burnt) gain(player, recipe.skill, recipe.xp);

  activity.done += 1;
  player.readyAt = world.now + recipe.ticks;
  activity.nextAt = player.readyAt;
  // Running out after making something is how a batch normally ends, not something to complain about.
  if (activity.done >= activity.total || obstacleToProduce(player, recipe)) stopWorking(player);
  return burnt ? 'burnt' : null;
}

function stop(player: Player, reason: RejectionReason | null): RejectionReason | null {
  stopWorking(player);
  return reason;
}

function gain(player: Player, skill: Skill, xp: number): void {
  player.xp[skill] = (player.xp[skill] ?? 0) + xp;
  player.news.add('skills').add('inventory');
}

function made(reason: 'gather' | 'produce', { id }: Player, item: string, quantity: number): LedgerLine {
  return { reason, item, quantity, from: 'game', fromId: null, to: 'character', toId: id, origin: null };
}

function spent({ id }: Player, item: string, quantity: number): LedgerLine {
  return {
    reason: 'produce',
    item,
    quantity,
    from: 'character',
    fromId: id,
    to: 'game',
    toId: null,
    origin: null,
  };
}
