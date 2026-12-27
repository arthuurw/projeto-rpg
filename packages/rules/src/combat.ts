import {
  EQUIPMENT_SLOTS,
  items,
  type MonsterKind,
  monsters as monsterKinds,
  type Skill,
  type Tile,
} from '@rpg/content';
import { available, isLocked, take } from './container.ts';
import { endExchange } from './exchange.ts';
import type { Player } from './player.ts';
import { levelOf } from './skills.ts';
import { stopWorking } from './work.ts';
import { canSee, isBeside, type RejectionReason, TILES_PER_TICK, type World } from './world.ts';

/** The skill trained by fighting, besides vitality. */
export const STYLES = ['attack', 'strength', 'defence'] as const satisfies readonly Skill[];
export type Style = (typeof STYLES)[number];

/** 10 s of ticks without a blow and the fight is over. */
export const COMBAT_TICKS = 17;
/** A point of health comes back each minute. */
const REGENERATION_TICKS = 100;
/** How close someone has to come for an aggressive monster to notice. */
export const SIGHT = 5;
/** How far from home a monster goes after someone. */
const LEASH = 10;
export const WANDER = 3;
const WANDER_CHANCE = 0.06;
const XP_PER_DAMAGE = 20;
const VITALITY_XP_PER_DAMAGE = 7;
/** Eating takes the time of half a blow. */
const EATING_TICKS = 2;
const BARE_HANDS = { accuracy: 0, power: 0, speed: 4 };

/** Everything a blow depends on, from either side. */
export interface Fighter {
  attack: number;
  strength: number;
  defence: number;
  accuracy: number;
  power: number;
  armour: number;
  speed: number;
}

export interface Monster extends Tile {
  readonly id: string;
  /** Key in `monsters.json`. */
  readonly kind: string;
  readonly home: Tile;
  health: number;
  /** Who it is fighting; nobody else can attack it meanwhile. */
  target: string | null;
  /** On its way home, minding nothing else. */
  returning: boolean;
  path: Tile[];
  /** First tick at which it may strike again. */
  attackAt: number;
  /** Last tick with a blow in this fight, or the one it began. */
  foughtAt: number;
  /** Tick at which it comes back, while dead. */
  returnsAt: number | null;
}

/** One blow, for everyone around to see. */
export interface Hit {
  by: string;
  target: string;
  /** 0 for a miss. */
  damage: number;
  /** What the target is left with. */
  health: number;
  max: number;
}

export function kindOf({ kind }: Pick<Monster, 'kind'>): MonsterKind {
  const found = monsterKinds[kind];
  if (!found) throw new Error(`there is no monster called ${kind}`);
  return found;
}

export function spawnMonsters({ map }: Pick<World, 'map'>): Map<string, Monster> {
  return new Map(
    map.spawns.map(({ id, monster: kind, x, y }) => {
      const monster: Monster = {
        id: `m${id}`,
        kind,
        x,
        y,
        home: { x, y },
        health: kindOf({ kind }).health,
        target: null,
        returning: false,
        path: [],
        attackAt: 0,
        foughtAt: 0,
        returnsAt: null,
      };
      return [monster.id, monster];
    }),
  );
}

export function maxHealth(xp: Player['xp']): number {
  return 10 + 2 * (levelOf(xp, 'vitality') - 1);
}

/** Average of the four fighting skills. */
export function combatLevel(xp: Player['xp']): number {
  const total = [...STYLES, 'vitality' as const].reduce((sum, skill) => sum + levelOf(xp, skill), 0);
  return Math.floor(total / 4);
}

export function monsterLevel({ attack, strength, defence, health }: MonsterKind): number {
  const vitality = Math.max(1, (health - 10) / 2 + 1);
  return Math.floor((attack + strength + defence + vitality) / 4);
}

export function isDead({ health }: Pick<Player, 'health'>): boolean {
  return health <= 0;
}

export function isInCombat({ now }: Pick<World, 'now'>, player: Player): boolean {
  return now < player.combatUntil;
}

export function fighterOf({ xp, equipment }: Player): Fighter {
  const worn = equipment.slots.flatMap((stack) => (stack ? (items[stack.item] ?? []) : []));
  const weapon = items[equipment.slots[EQUIPMENT_SLOTS.indexOf('weapon')]?.item ?? ''];
  return {
    attack: levelOf(xp, 'attack'),
    strength: levelOf(xp, 'strength'),
    defence: levelOf(xp, 'defence'),
    accuracy: weapon?.accuracy ?? BARE_HANDS.accuracy,
    power: weapon?.power ?? BARE_HANDS.power,
    speed: weapon?.speed ?? BARE_HANDS.speed,
    armour: worn.reduce((sum, { armour = 0 }) => sum + armour, 0),
  };
}

function monsterFighter(monster: Monster): Fighter {
  const { attack, strength, defence, speed } = kindOf(monster);
  return { attack, strength, defence, speed, accuracy: 0, power: 0, armour: 0 };
}

export function hitChance(
  { attack, accuracy }: Pick<Fighter, 'attack' | 'accuracy'>,
  { defence, armour }: Pick<Fighter, 'defence' | 'armour'>,
): number {
  return Math.min(0.95, Math.max(0.1, 0.55 + (attack + accuracy - defence - armour) / 100));
}

export function maxHit({ strength, power }: Pick<Fighter, 'strength' | 'power'>): number {
  return 1 + Math.floor((strength + power) / 5);
}

function damageOf(from: Fighter, to: Fighter, random: () => number): number {
  if (random() >= hitChance(from, to)) return 0;
  return 1 + Math.floor(random() * maxHit(from));
}

export function startFight(world: World, player: Player, id: string, seq: number): RejectionReason | null {
  const monster = world.monsters.get(id);
  if (!monster || monster.returnsAt !== null || !canSee(player, monster)) return 'not_there';
  if (monster.target !== null && monster.target !== player.id) return 'in_combat';
  player.fight = { target: id, seq };
  return null;
}

export function eat(world: World, player: Player, slot: number): RejectionReason | null {
  const { inventory } = player;
  const stack = available(inventory, slot);
  if (!stack) return isLocked(inventory, slot) ? 'in_transit' : 'empty_slot';
  const heals = items[stack.item]?.heals;
  if (!heals) return 'cannot_eat';
  const max = maxHealth(player.xp);
  if (player.health >= max) return 'not_hurt';
  const { item } = stack;
  take(inventory, item, 1, slot);
  player.health = Math.min(max, player.health + heals);
  player.attackAt = Math.max(player.attackAt, world.now + EATING_TICKS);
  player.ledger.push({
    reason: 'eat',
    item,
    quantity: 1,
    from: 'character',
    fromId: player.id,
    to: 'game',
    toId: null,
    origin: null,
  });
  player.news.add('inventory').add('health');
  return null;
}

/** Brings back the monsters whose time has come, and a point of health to whoever is hurt. */
export function recover(world: World): void {
  for (const monster of world.monsters.values()) {
    if (monster.returnsAt === null || world.now < monster.returnsAt) continue;
    Object.assign(monster, {
      ...monster.home,
      health: kindOf(monster).health,
      target: null,
      returning: false,
      path: [],
      returnsAt: null,
    });
  }
  if (world.now % REGENERATION_TICKS !== 0) return;
  for (const player of world.players.values()) {
    if (isDead(player) || player.health >= maxHealth(player.xp)) continue;
    player.health += 1;
    player.news.add('health');
  }
}

/** Points whoever is after a monster to where it is now. */
export function chase(world: World, player: Player): void {
  if (!player.fight) return;
  const monster = world.monsters.get(player.fight.target);
  if (!monster || monster.returnsAt !== null || !canSee(player, monster)) {
    player.fight = null;
    return;
  }
  player.path = isBeside(player, monster) ? [] : pathBeside(world, player, monster);
}

/** The same for whoever is on their way to trade. Returns whether the other is still around. */
export function follow(world: World, player: Player): boolean {
  if (player.goal?.kind !== 'trade') return true;
  const other = world.players.get(player.goal.target);
  if (!other || !canSee(player, other)) return false;
  player.path = isBeside(player, other) ? [] : pathBeside(world, player, other);
  return true;
}

/** The way to the first tile from which `to` is within reach. */
function pathBeside(world: World, from: Tile, to: Tile): Tile[] {
  const path = world.findPath(from, to);
  const end = path.findIndex((tile) => isBeside(tile, to));
  return end === -1 ? path : path.slice(0, end + 1);
}

export function moveMonsters(world: World, moves: Map<string, Tile[]>, random: () => number): void {
  /** Those already being fought are left alone by the others. */
  const engaged = new Set([...world.monsters.values()].map(({ target }) => target));
  for (const monster of world.monsters.values()) {
    if (monster.returnsAt !== null) continue;
    const target = monster.target === null ? null : (world.players.get(monster.target) ?? null);
    if (monster.target !== null && !keepsAfter(world, monster, target)) goHome(world, monster);
    if (monster.target === null && !monster.returning) {
      const prey = seekPrey(world, monster, engaged);
      if (prey) {
        monster.target = prey.id;
        monster.foughtAt = world.now;
        engaged.add(prey.id);
      } else if (monster.path.length === 0 && random() < WANDER_CHANCE) wander(world, monster, random);
    }
    const after = monster.target === null ? null : (world.players.get(monster.target) ?? null);
    if (after) monster.path = isBeside(monster, after) ? [] : pathBeside(world, monster, after);
    // At ease they stroll; after someone they run.
    const steps = monster.path.splice(0, after || monster.returning ? TILES_PER_TICK : 1);
    const last = steps.at(-1);
    if (last) {
      monster.x = last.x;
      monster.y = last.y;
      moves.set(monster.id, steps);
    }
    if (monster.returning && monster.path.length === 0) {
      monster.returning = false;
      monster.health = kindOf(monster).health;
    }
  }
}

function keepsAfter(world: World, monster: Monster, target: Player | null): boolean {
  return (
    target !== null &&
    !isDead(target) &&
    distance(target, monster.home) <= LEASH &&
    world.now - monster.foughtAt < COMBAT_TICKS
  );
}

function goHome(world: World, monster: Monster): void {
  monster.target = null;
  monster.returning = true;
  monster.path = world.findPath(monster, monster.home);
}

function seekPrey(world: World, monster: Monster, engaged: ReadonlySet<string | null>): Player | null {
  const kind = kindOf(monster);
  if (!kind.aggressive) return null;
  const region = world.map.regionAt(monster.home.x, monster.home.y).id;
  let closest: Player | null = null;
  for (const player of world.players.values()) {
    if (isDead(player) || engaged.has(player.id) || distance(player, monster) > SIGHT) continue;
    // Busy with one that has not struck back yet.
    if (player.fight && player.fight.target !== monster.id) continue;
    if (world.map.regionAt(player.x, player.y).id !== region) continue;
    if (combatLevel(player.xp) >= 2 * monsterLevel(kind)) continue;
    if (!closest || distance(player, monster) < distance(closest, monster)) closest = player;
  }
  return closest;
}

function wander(world: World, monster: Monster, random: () => number): void {
  const offset = () => Math.floor(random() * (2 * WANDER + 1)) - WANDER;
  const spot = { x: monster.home.x + offset(), y: monster.home.y + offset() };
  if (world.map.isWalkable(spot.x, spot.y)) monster.path = world.findPath(monster, spot).slice(0, 2 * WANDER);
}

/**
 * Every blow of the tick. Who falls is only seen to afterwards, so two can bring each other down.
 * Returns why some could not strike.
 */
export function strikeAll(
  world: World,
  players: readonly Player[],
  random: () => number,
  hits: Hit[],
): Array<{ player: Player; seq: number; reason: RejectionReason }> {
  const refused: Array<{ player: Player; seq: number; reason: RejectionReason }> = [];
  const standing = new Set(players.filter((player) => !isDead(player)));
  const monsters = [...world.monsters.values()].filter(({ returnsAt }) => returnsAt === null);
  for (const player of players) {
    const monster = player.fight && standing.has(player) ? world.monsters.get(player.fight.target) : null;
    if (!player.fight || !monster || !isBeside(player, monster)) continue;
    if (monster.target !== null && monster.target !== player.id) {
      refused.push({ player, seq: player.fight.seq, reason: 'in_combat' });
      player.fight = null;
      continue;
    }
    monster.target = player.id;
    monster.returning = false;
    if (world.now < player.attackAt) continue;
    strike(world, player, monster, random, hits);
  }
  for (const monster of monsters) {
    const player = monster.target === null ? undefined : world.players.get(monster.target);
    if (!player || !standing.has(player) || !isBeside(monster, player) || world.now < monster.attackAt)
      continue;
    strikeBack(world, monster, player, random, hits);
  }
  return refused;
}

function strike(world: World, player: Player, monster: Monster, random: () => number, hits: Hit[]): void {
  const fighter = fighterOf(player);
  const damage = Math.min(monster.health, damageOf(fighter, monsterFighter(monster), random));
  player.attackAt = world.now + fighter.speed;
  player.combatUntil = world.now + COMBAT_TICKS;
  monster.foughtAt = world.now;
  monster.health -= damage;
  hits.push({
    by: player.id,
    target: monster.id,
    damage,
    health: monster.health,
    max: kindOf(monster).health,
  });
  if (damage === 0) return;
  const { xp } = player;
  xp[player.style] = (xp[player.style] ?? 0) + damage * XP_PER_DAMAGE;
  xp.vitality = (xp.vitality ?? 0) + damage * VITALITY_XP_PER_DAMAGE;
  player.news.add('skills').add('health');
}

function strikeBack(world: World, monster: Monster, player: Player, random: () => number, hits: Hit[]): void {
  const fighter = monsterFighter(monster);
  const damage = Math.min(player.health, damageOf(fighter, fighterOf(player), random));
  monster.attackAt = world.now + fighter.speed;
  monster.foughtAt = world.now;
  player.combatUntil = world.now + COMBAT_TICKS;
  player.health -= damage;
  player.news.add('health');
  hits.push({
    by: monster.id,
    target: player.id,
    damage,
    health: player.health,
    max: maxHealth(player.xp),
  });
  stopWorking(player);
  endExchange(player, 'cancelled');
  const idle = !player.fight && !player.goal && player.path.length === 0;
  if (idle && !player.away) player.fight = { target: monster.id, seq: 0 };
}

function distance(a: Tile, b: Tile): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}
