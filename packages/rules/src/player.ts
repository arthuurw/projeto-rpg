import { COIN, EQUIPMENT_SLOTS, items, type Tile } from '@rpg/content';
import { maxHealth, type Style } from './combat.ts';
import { add, type Container, createContainer, outcome, type Stack } from './container.ts';
import type { Exchange, ExchangeEnd } from './exchange.ts';
import type { Offer } from './market.ts';
import { copyProgress, type QuestProgress } from './quest.ts';
import type { Experience } from './skills.ts';

export const INVENTORY_SIZE = 28;
export const BANK_SIZE = 200;

/** Where the things a character owns are kept. */
export const PLACES = ['inventory', 'equipment', 'bank'] as const;
export type Place = (typeof PLACES)[number] | 'shelved';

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

export type Owner = 'character' | 'ground' | 'shop' | 'game' | 'grave' | 'offer';

/** One line of the record of value created, moved or destroyed (D8). */
export interface LedgerLine extends Stack {
  reason:
    | 'starter'
    | 'drop'
    | 'pick_up'
    | 'buy'
    | 'sell'
    | 'gather'
    | 'produce'
    | 'loot'
    | 'eat'
    | 'death'
    | 'reclaim'
    | 'grave_expired'
    | 'trade'
    | 'quest'
    /** Into the market, out of it, between two offers, and what the market takes. */
    | 'offer'
    | 'collect'
    | 'match'
    | 'tax';
  from: Owner;
  fromId: string | null;
  to: Owner;
  toId: string | null;
  /** For what comes off the ground: the change that put it there. */
  origin: string | null;
}

/** Something to be done on arrival, asked for by the intent numbered `seq`. */
export type Goal = {
  kind: 'pick_up' | 'use' | 'gather' | 'open_grave' | 'trade';
  target: string;
  seq: number;
};

/** What someone keeps doing, on their own, until it ends or they do something else. */
export type Activity = {
  /** Tick of the next try, or of the next unit. */
  nextAt: number;
  /** The intent that asked for it. */
  seq: number;
} & (
  | {
      kind: 'gather';
      node: string;
      resource: string;
      /** The vein is spent, and they are standing by. */
      waiting: boolean;
    }
  | { kind: 'produce'; recipe: string; done: number; total: number }
);

/** Parts of a player that only they get to know. */
export type PrivatePart =
  | 'inventory'
  | 'equipment'
  | 'bank'
  | 'window'
  | 'skills'
  | 'activity'
  | 'health'
  | 'style'
  | 'graves'
  | 'trade'
  | 'asked'
  | 'quests'
  | 'market';

export interface Player extends Tile {
  readonly id: string;
  readonly name: string;
  /** Tiles still to walk. */
  path: Tile[];
  goal: Goal | null;
  activity: Activity | null;
  /** First tick at which another try or unit may happen, whatever the player has asked for since. */
  readyAt: number;
  readonly xp: Experience;
  /** At zero the player is dead, and stays out of everything until that is written down. */
  health: number;
  /** By id, those the player has accepted. */
  readonly quests: Record<string, QuestProgress>;
  /** What fighting trains. */
  style: Style;
  fight: { target: string; seq: number } | null;
  /** First tick at which another blow may be struck, whatever the player has asked for since. */
  attackAt: number;
  /** The fight is over at this tick unless there is another blow. */
  combatUntil: number;
  /** Nobody is playing: the character is only waiting for a fight to end. */
  away: boolean;
  /** What a death while their owner was away left behind, until the owner is told. */
  fellAway: DeathTrace | null;
  /** Trade under way with somebody else. */
  exchange: Exchange | null;
  exchangeEnd: ExchangeEnd | null;
  /** Who wants to trade with the player, until this tick. */
  asked: { by: string; name: string; until: number } | null;
  /** Down, with nothing to lose; back up on the next tick. */
  fallen: boolean;
  /** Where a death on its way to be written down ends. */
  rebirth: Tile | null;
  /** Not before this tick, after a death could not be written down. */
  retryDeathAt: number;
  /** Has just appeared in town, without having walked there; for whoever tells the others to clear. */
  reborn: boolean;
  readonly inventory: Container;
  readonly equipment: Container;
  readonly bank: Container;
  /** Offers of theirs in the market that still hold or owe something, as last heard from the database. */
  offers: readonly Offer[];
  /** Things this version does not know, kept as they are until one that does (D5). */
  readonly shelved: OwnedStack[];
  /** Station whose window is open. */
  window: string | null;
  /** The change of hands this player is part of, until it is written down; one at a time. */
  change: string | null;
  /** What happened to the player's things and is not known to be written down yet. */
  ledger: LedgerLine[];
  /** What changed since the last time the player was told. */
  readonly news: Set<PrivatePart>;
}

/** Everything about a player that is written down, always together (D2). */
/** Whether something went to a grave. */
export type DeathTrace = 'nothing' | 'grave';

/** For someone on the way back to town: only what goes to a grave has to be written down first. */
function traceOf({ change }: Pick<Player, 'change'>): DeathTrace {
  return change ? 'grave' : 'nothing';
}

export interface Snapshot extends Tile {
  stacks: OwnedStack[];
  xp: Experience;
  /** `null` for whole; 0 for a death still to be seen to. */
  health: number | null;
  style: Style;
  quests: Record<string, QuestProgress>;
  fellAway?: DeathTrace | null | undefined;
}

export function createPlayer(
  { id, name }: Pick<Player, 'id' | 'name'>,
  { x, y, stacks, xp, health, style, quests, fellAway = null }: Snapshot,
): Player {
  const player: Player = {
    id,
    name,
    x,
    y,
    path: [],
    goal: null,
    activity: null,
    readyAt: 0,
    offers: [],
    shelved: [],
    xp: { ...xp },
    health: Math.min(maxHealth(xp), health ?? Number.POSITIVE_INFINITY),
    style,
    quests: copyProgress(quests),
    fight: null,
    attackAt: 0,
    combatUntil: 0,
    away: false,
    fellAway,
    exchange: null,
    exchangeEnd: null,
    asked: null,
    fallen: false,
    rebirth: null,
    retryDeathAt: 0,
    reborn: false,
    inventory: createContainer(INVENTORY_SIZE),
    equipment: createContainer(EQUIPMENT_SLOTS.length),
    bank: createContainer(BANK_SIZE, { stacksAll: true }),
    window: null,
    change: null,
    ledger: [],
    news: new Set(),
  };
  const returning: OwnedStack[] = [];
  for (const stack of stacks) {
    const { place, position, item, quantity } = stack;
    if (!Object.hasOwn(items, item)) player.shelved.push(stack);
    else if (place === 'shelved') returning.push(stack);
    else {
      const { slots } = player[place];
      if (position >= slots.length || slots[position]) throw new Error(`${id} has a misplaced ${item}`);
      slots[position] = { item, quantity };
    }
  }
  // Only after everything else has its place back.
  for (const stack of returning) if (!add(player.bank, stack)) player.shelved.push(stack);
  return player;
}

/** The player as they will be if the change under way succeeds. */
export function snapshotOf(player: Player): Snapshot {
  const stacks: OwnedStack[] = PLACES.flatMap((place) =>
    outcome(player[place]).flatMap((stack, position) => (stack ? [{ place, position, ...stack }] : [])),
  );
  player.shelved.forEach(({ item, quantity }, position) => {
    stacks.push({ place: 'shelved', position, item, quantity });
  });
  const { x, y } = player.rebirth ?? player;
  const xp = { ...player.xp };
  const health = player.rebirth ? maxHealth(xp) : player.health;
  const fellAway = player.rebirth && player.away ? traceOf(player) : player.fellAway;
  return { x, y, stacks, xp, health, style: player.style, quests: copyProgress(player.quests), fellAway };
}
