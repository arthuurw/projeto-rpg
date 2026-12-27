import { COIN, EQUIPMENT_SLOTS, items, type Tile } from '@rpg/content';
import { type Container, createContainer, outcome, type Stack } from './container.ts';

export const INVENTORY_SIZE = 28;
export const BANK_SIZE = 200;

/** Where the things a character owns are kept. */
export const PLACES = ['inventory', 'equipment', 'bank'] as const;
export type Place = (typeof PLACES)[number];

export interface OwnedStack extends Stack {
  place: Place;
  position: number;
}

/** What someone new receives. */
export const STARTER_KIT: readonly OwnedStack[] = [
  { place: 'inventory', position: 0, item: 'deck_knife', quantity: 1 },
  { place: 'inventory', position: 1, item: 'bread', quantity: 1 },
  { place: 'inventory', position: 2, item: 'bread', quantity: 1 },
  { place: 'inventory', position: 3, item: 'bread', quantity: 1 },
  { place: 'inventory', position: 4, item: COIN, quantity: 25 },
];

export type Owner = 'character' | 'ground' | 'shop' | 'game';

/** One line of the record of value created, moved or destroyed (D8). */
export interface LedgerLine extends Stack {
  reason: 'starter' | 'drop' | 'pick_up' | 'buy' | 'sell';
  from: Owner;
  fromId: string | null;
  to: Owner;
  toId: string | null;
  /** For what comes off the ground: the change that put it there. */
  origin: string | null;
}

/** Something to be done on arrival, asked for by the intent numbered `seq`. */
export type Goal = { kind: 'pick_up' | 'use'; target: string; seq: number };

/** Parts of a player that only they get to know. */
export type PrivatePart = 'inventory' | 'equipment' | 'bank' | 'window';

export interface Player extends Tile {
  readonly id: string;
  readonly name: string;
  /** Tiles still to walk. */
  path: Tile[];
  goal: Goal | null;
  readonly inventory: Container;
  readonly equipment: Container;
  readonly bank: Container;
  /** Station whose window is open. */
  window: string | null;
  /** The change of hands this player is part of, until it is written down; one at a time. */
  change: string | null;
  /** What happened to the player's things since the last time they were written down. */
  ledger: LedgerLine[];
  /** What changed since the last time the player was told. */
  readonly news: Set<PrivatePart>;
}

/** Everything about a player that is written down, always together (D2). */
export interface Snapshot extends Tile {
  stacks: OwnedStack[];
}

export function createPlayer({ id, name }: Pick<Player, 'id' | 'name'>, { x, y, stacks }: Snapshot): Player {
  const player: Player = {
    id,
    name,
    x,
    y,
    path: [],
    goal: null,
    inventory: createContainer(INVENTORY_SIZE),
    equipment: createContainer(EQUIPMENT_SLOTS.length),
    bank: createContainer(BANK_SIZE, { stacksAll: true }),
    window: null,
    change: null,
    ledger: [],
    news: new Set(),
  };
  for (const { place, position, item, quantity } of stacks) {
    // Guessing what an unknown item was, or dropping it, would destroy something someone owns.
    if (!Object.hasOwn(items, item)) throw new Error(`${id} has an unknown item: ${item}`);
    const { slots } = player[place];
    if (position >= slots.length || slots[position]) throw new Error(`${id} has a misplaced ${item}`);
    slots[position] = { item, quantity };
  }
  return player;
}

/** The player as they will be if the change under way succeeds. */
export function snapshotOf(player: Player): Snapshot {
  const stacks = PLACES.flatMap((place) =>
    outcome(player[place]).flatMap((stack, position) => (stack ? [{ place, position, ...stack }] : [])),
  );
  return { x: player.x, y: player.y, stacks };
}
