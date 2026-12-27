import { items, type Tile } from '@rpg/content';
import { isDead, kindOf, type Monster, maxHealth } from './combat.ts';
import {
  type Container,
  createContainer,
  expectUpTo,
  outcome,
  releaseAllBut,
  type Stack,
} from './container.ts';
import type { DeathTrace, LedgerLine, Player } from './player.ts';
import { birthTile, type Change, halt, type RejectionReason, type World } from './world.ts';

/** Units someone keeps when they die (D7). */
export const KEPT_UNITS = 3;
/** 15 min of ticks. */
export const GRAVE_TICKS = 1500;
/** What could not be written down is tried again this many ticks later. */
const RETRY_TICKS = 50;

/** What someone left behind when they died; only they know about it. */
export interface Grave extends Tile {
  /** The change that made it. */
  readonly id: string;
  readonly owner: string;
  expiresAt: number;
  readonly contents: Container;
  /** Given back time that is not written down yet. */
  extended: boolean;
  /** The change it is part of, until it is written down. */
  change: string | null;
}

export function createGrave(
  at: Tile & { id: string; owner: string; expiresAt: number },
  stacks: Stack[],
): Grave {
  const contents = createContainer(stacks.length);
  stacks.forEach((stack, slot) => {
    contents.slots[slot] = { ...stack };
  });
  return { ...at, contents, change: null, extended: false };
}

/** How many units of each space stay with whoever dies: the most valuable, those worn first among equals. */
export function keptUnits(places: readonly Container[]): number[][] {
  const kept = places.map(({ slots }) => slots.map(() => 0));
  const units = places.flatMap(({ slots }, place) =>
    slots.flatMap((stack, slot) =>
      stack
        ? Array.from({ length: Math.min(KEPT_UNITS, stack.quantity) }, () => ({
            place,
            slot,
            value: items[stack.item]?.value ?? 0,
          }))
        : [],
    ),
  );
  // Sorting keeps the order of equals.
  for (const { place, slot } of units.sort((a, b) => b.value - a.value).slice(0, KEPT_UNITS)) {
    const row = kept[place] as number[];
    row[slot] = (row[slot] ?? 0) + 1;
  }
  return kept;
}

interface DeathContext {
  newId: () => string;
  random: () => number;
  changes: Change[];
}

/** Sees to whoever has fallen, once nothing of theirs is changing hands. */
export function buryTheDead(world: World, context: DeathContext): void {
  for (const player of world.players.values()) {
    if (!isDead(player)) continue;
    halt(player);
    if (!player.change && world.now >= player.retryDeathAt) bury(world, player, context);
  }
}

function bury(world: World, player: Player, { newId, random, changes }: DeathContext): void {
  player.rebirth = birthTile(world.map, random);
  const places = [player.equipment, player.inventory];
  const lost = mergeStackable(
    keptUnits(places).flatMap((kept, place) => releaseAllBut(places[place] as Container, kept)),
  );
  if (lost.length === 0) {
    // One tick on the ground, or nobody would know that they fell.
    if (player.fallen) revive(player, 'nothing');
    player.fallen = !player.fallen;
    return;
  }
  const id = newId();
  const { x, y } = player;
  const grave = createGrave({ id, owner: player.id, x, y, expiresAt: world.now + GRAVE_TICKS }, lost);
  grave.change = id;
  player.change = id;
  player.news.add('inventory').add('equipment');
  changes.push({
    id,
    players: [player],
    ledger: totals(lost).map(({ item, quantity }) => ({
      reason: 'death',
      item,
      quantity,
      from: 'character',
      fromId: player.id,
      to: 'grave',
      toId: id,
      origin: null,
    })),
    seq: null,
    drops: null,
    picked: null,
    grave,
  });
}

/** Back in town, whole. */
export function revive(player: Player, left: DeathTrace): void {
  if (!player.rebirth) return;
  player.x = player.rebirth.x;
  player.y = player.rebirth.y;
  player.rebirth = null;
  player.health = maxHealth(player.xp);
  player.combatUntil = 0;
  player.reborn = true;
  if (player.away) player.fellAway = left;
  player.news.add('health');
}

/** Takes from a grave as much as there is room for. */
export function openGrave(
  player: Player,
  grave: Grave,
  seq: number,
  { newId, changes }: Pick<DeathContext, 'newId' | 'changes'>,
): RejectionReason | null {
  const taken: Stack[] = [];
  grave.contents.slots.forEach((stack, slot) => {
    if (!stack) return;
    const quantity = expectUpTo(player.inventory, stack);
    if (quantity === 0) return;
    taken.push({ item: stack.item, quantity });
    grave.contents.leaving[slot] = true;
    if (quantity < stack.quantity) {
      grave.contents.arriving[slot] = { item: stack.item, quantity: stack.quantity - quantity };
    }
  });
  if (taken.length === 0) return 'inventory_full';
  const id = newId();
  grave.change = id;
  player.change = id;
  player.news.add('inventory');
  changes.push({
    id,
    players: [player],
    ledger: totals(taken).map(({ item, quantity }) => ({
      reason: 'reclaim',
      item,
      quantity,
      from: 'grave',
      fromId: grave.id,
      to: 'character',
      toId: player.id,
      origin: null,
    })),
    seq,
    drops: null,
    picked: null,
    grave,
  });
  return null;
}

export function expireGraves(
  world: World,
  { newId, changes, held }: Pick<DeathContext, 'newId' | 'changes'> & { held: boolean },
): void {
  for (const grave of world.graves.values()) {
    // Its owner could not open it now, so this time does not count.
    if (held) {
      grave.expiresAt += 1;
      grave.extended = true;
      world.players.get(grave.owner)?.news.add('graves');
      continue;
    }
    if (grave.change || world.now < grave.expiresAt) continue;
    const lost = grave.contents.slots.flatMap((stack) => stack ?? []);
    grave.contents.leaving.fill(true);
    const id = newId();
    grave.change = id;
    changes.push({
      id,
      players: [],
      ledger: totals(lost).map(({ item, quantity }) => ({
        reason: 'grave_expired',
        item,
        quantity,
        from: 'grave',
        fromId: grave.id,
        to: 'game',
        toId: null,
        origin: null,
      })),
      seq: null,
      drops: null,
      picked: null,
      grave,
    });
  }
}

/** Finishes what a grave was part of. */
export function settleGrave(world: World, grave: Grave, written: boolean): void {
  grave.change = null;
  const exists = world.graves.has(grave.id);
  if (!written) {
    if (exists) grave.expiresAt = Math.max(grave.expiresAt, world.now + RETRY_TICKS);
    return;
  }
  if (outcome(grave.contents).every((stack) => stack === null)) world.graves.delete(grave.id);
  else {
    // Its time starts now, as in the database: writing it down may have taken long.
    if (!exists) grave.expiresAt = world.now + GRAVE_TICKS;
    world.graves.set(grave.id, grave);
  }
  world.players.get(grave.owner)?.news.add('graves');
}

export function delayDeath(world: World, player: Player): void {
  player.rebirth = null;
  player.retryDeathAt = world.now + RETRY_TICKS;
}

/**
 * What a monster leaves. Each thing is a change of its own, with nobody in it: it only shows up once it is
 * written down, and can then be picked up once.
 */
export function leaveLoot(monster: Monster, killer: string, { newId, random, changes }: DeathContext): void {
  for (const {
    item,
    quantity: [least, most],
    chance,
  } of kindOf(monster).loot) {
    if (random() >= chance) continue;
    const quantity = least + Math.floor(random() * (most - least + 1));
    const stacks = items[item]?.stackable ? [quantity] : new Array<number>(quantity).fill(1);
    for (const amount of stacks) {
      const id = newId();
      const line: LedgerLine = {
        reason: 'loot',
        item,
        quantity: amount,
        from: 'game',
        fromId: null,
        to: 'ground',
        toId: null,
        origin: null,
      };
      const { x, y } = monster;
      const drops = { item, quantity: amount, id: '', origin: id, owner: killer, x, y };
      changes.push({ id, players: [], ledger: [line], seq: null, drops, picked: null, grave: null });
    }
  }
}

/** Any amount of a stackable item takes one space; the others take one each. */
function mergeStackable(stacks: Stack[]): Stack[] {
  const merged: Stack[] = [];
  for (const stack of stacks) {
    const same = items[stack.item]?.stackable && merged.find(({ item }) => item === stack.item);
    if (same) same.quantity += stack.quantity;
    else merged.push({ ...stack });
  }
  return merged;
}

function totals(stacks: readonly Stack[]): Stack[] {
  const sums = new Map<string, number>();
  for (const { item, quantity } of stacks) sums.set(item, (sums.get(item) ?? 0) + quantity);
  return [...sums].map(([item, quantity]) => ({ item, quantity }));
}
