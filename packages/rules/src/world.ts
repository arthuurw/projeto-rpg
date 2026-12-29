import type { ResourceNode, Station, Tile, WorldMap } from '@rpg/content';
import {
  chase,
  eat,
  follow,
  type Hit,
  isDead,
  kindOf,
  type Monster,
  moveMonsters,
  recover,
  type Style,
  spawnMonsters,
  startFight,
  strikeAll,
} from './combat.ts';
import { available, expect, hasRoom, isLocked, type Stack, settle } from './container.ts';
import {
  buryTheDead,
  delayDeath,
  expireGraves,
  type Grave,
  leaveLoot,
  openGrave,
  revive,
  settleGrave,
} from './death.ts';
import {
  confirm,
  decline,
  endExchange,
  expireRequests,
  offer,
  propose,
  reopen,
  settleExchange,
} from './exchange.ts';
import { applyMarketAction, type MarketAction, type MarketOp } from './market.ts';
import { createPathfinder, type FindPath } from './pathfinding.ts';
import { createPlayer, type LedgerLine, PLACES, type Player, type Snapshot } from './player.ts';
import { advanceQuest, noteDefeat } from './quest.ts';
import { applyOwnAction, type OwnAction } from './trade.ts';
import { obstacleToGather, startGathering, startProducing, stopWorking, work } from './work.ts';

/** How far a player sees, in tiles along each axis. */
export const VIEW_RANGE = 16;
export const TILES_PER_TICK = 2;
/** 60 s of ticks: until then only who dropped it sees it. */
export const GROUND_PRIVATE_TICKS = 100;
/** 3 min of ticks. */
export const GROUND_TICKS = 300;

export interface GroundItem extends Stack, Tile {
  readonly id: string;
  /** The change that put it there; the way back is recorded against it, once. */
  readonly origin: string;
  /** The only one who sees it before `publicAt`. */
  readonly owner: string;
  readonly publicAt: number;
  readonly expiresAt: number;
}

export interface World {
  readonly map: WorldMap;
  readonly players: Map<string, Player>;
  readonly ground: Map<string, GroundItem>;
  readonly monsters: Map<string, Monster>;
  readonly graves: Map<string, Grave>;
  /** Tick at which each spent vein comes back. */
  readonly spent: Map<string, number>;
  readonly findPath: FindPath;
  /** Ticks since the world began. */
  now: number;
  nextGroundId: number;
}

export type Action =
  | { action: 'walk'; target: Tile }
  | { action: 'drop'; slot: number }
  | { action: 'pick_up'; target: string }
  | { action: 'use'; target: string }
  | { action: 'close' }
  | { action: 'gather'; target: string }
  | { action: 'produce'; recipe: string; quantity: number }
  | { action: 'attack'; target: string }
  | { action: 'style'; style: Style }
  | { action: 'eat'; slot: number }
  | { action: 'open_grave'; target: string }
  | { action: 'trade'; target: string }
  | { action: 'offer'; item: string; quantity: number }
  | { action: 'confirm'; revision: number }
  | { action: 'cancel_trade' }
  | { action: 'quest'; quest: string }
  | { action: 'reopen_trade' }
  | MarketAction
  | OwnAction;

export const REJECTION_REASONS = [
  'out_of_map',
  'empty_slot',
  'cannot_equip',
  'inventory_full',
  'bank_full',
  'not_enough_coins',
  'not_sold',
  'worthless',
  /** What was asked for does not exist, is out of sight, or its window is not open. */
  'not_there',
  /** The thing is changing hands right now. */
  'in_transit',
  /** Changes of hands cannot be written down at the moment. */
  'busy',
  'level_too_low',
  'no_tool',
  'no_materials',
  /** Somebody else is fighting it. */
  'in_combat',
  'dead',
  'not_hurt',
  'cannot_eat',
  /** The other is fighting, trading, or in no state to trade. */
  'unavailable',
  /** The backpack stays as it is until the trade is over. */
  'trading',
  'offer_changed',
  /** As many offers in the market as one may have. */
  'offers_full',
  /** More coins than an offer may be worth. */
  'too_much',
  /** Turned off for now by whoever runs the server. */
  'switched_off',
  /** In the last look nothing changes; one has to go back first. */
  'offer_closed',
  /** Not a refusal: the other was asked. */
  'trade_asked',
  /** What was asked for in the quest is still missing. */
  'not_yet',
  /** Not a refusal: what was in the oven went wrong. */
  'burnt',
  /** It could not be written down; everything is back where it was. */
  'not_saved',
] as const;
export type RejectionReason = (typeof REJECTION_REASONS)[number];

/**
 * Something that changes hands. It takes effect only once it has been written down: the spaces involved
 * stay locked until `settleChange`.
 */
export interface Change {
  readonly id: string;
  readonly players: readonly Player[];
  readonly ledger: readonly LedgerLine[];
  /** The intent that asked for it; `null` for what nobody asked for. */
  readonly seq: number | null;
  /** Appears on the ground if it succeeds. */
  readonly drops: Omit<GroundItem, 'publicAt' | 'expiresAt'> | null;
  /** Goes back to the ground if it fails. */
  readonly picked: GroundItem | null;
  /** Made, emptied or taken away by this. */
  readonly grave: Grave | null;
  /** What it does to the offers of the market. */
  readonly market?: MarketOp;
}

export interface Rejection {
  player: string;
  seq: number;
  reason: RejectionReason;
}

export interface TickInput {
  /** At most one action per player. */
  actions: ReadonlyMap<string, Action & { seq: number }>;
  /** Numbers in [0, 1). */
  random: () => number;
  /** Unique ids, for changes. */
  newId: () => string;
  /** False when nothing can be written down for the moment. */
  canChange: boolean;
  /** True while owners of graves may be kept out of the world: that time does not count. */
  holdGraves?: boolean;
}

export interface TickResult {
  /** Tiles each player went through, in order; players that stood still are absent. */
  moves: Map<string, Tile[]>;
  rejections: Rejection[];
  /** To be written down, then settled. */
  changes: Change[];
  /** Players whose action has to wait for the change they are in; to be asked again next tick. */
  postponed: Set<string>;
  hits: Hit[];
}

export function createWorld(map: WorldMap): World {
  return {
    map,
    players: new Map(),
    ground: new Map(),
    monsters: spawnMonsters({ map }),
    graves: new Map(),
    spent: new Map(),
    findPath: createPathfinder(map),
    now: 0,
    nextGroundId: 1,
  };
}

/** A free tile near the spawn. `random` returns numbers in [0, 1). */
export function birthTile({ spawn, isWalkable }: WorldMap, random: () => number): Tile {
  const offset = () => Math.floor(random() * 5) - 2;
  const { x, y } = { x: spawn.x + offset(), y: spawn.y + offset() };
  return isWalkable(x, y) ? { x, y } : spawn;
}

/** Puts a player in the world: where they were, or at the spawn when nobody can stand there any more. */
export function addPlayer(world: World, who: Pick<Player, 'id' | 'name'>, snapshot: Snapshot): Player {
  if (world.players.has(who.id)) throw new Error(`player ${who.id} is already in the world`);
  const { x, y } = world.map.isWalkable(snapshot.x, snapshot.y) ? snapshot : world.map.spawn;
  const player = createPlayer(who, { ...snapshot, x, y });
  world.players.set(player.id, player);
  return player;
}

export function canSee(viewer: Tile, other: Tile): boolean {
  return Math.abs(viewer.x - other.x) <= VIEW_RANGE && Math.abs(viewer.y - other.y) <= VIEW_RANGE;
}

export function canSeeItem(world: World, viewer: Player, item: GroundItem): boolean {
  return canSee(viewer, item) && (item.owner === viewer.id || world.now >= item.publicAt);
}

/** Stops whatever the player was on their way to. */
export function halt(player: Player): void {
  player.path = [];
  player.goal = null;
  player.fight = null;
  endExchange(player, 'cancelled');
  stopWorking(player);
  closeWindow(player);
}

/** Advances the world by one tick. */
export function runTick(
  world: World,
  { actions, random, newId, canChange, holdGraves = false }: TickInput,
): TickResult {
  world.now += 1;
  for (const item of world.ground.values()) if (world.now >= item.expiresAt) world.ground.delete(item.id);
  for (const [node, returnsAt] of world.spent) if (world.now >= returnsAt) world.spent.delete(node);
  recover(world);
  expireRequests(world);
  const result: TickResult = {
    moves: new Map(),
    rejections: [],
    changes: [],
    postponed: new Set(),
    hits: [],
  };
  const { changes } = result;
  // Drawn again each tick, so that being first is never anyone's lasting advantage.
  const order = shuffle([...world.players.values()], random);
  const refuse = (player: Player, seq: number, reason: RejectionReason) =>
    result.rejections.push({ player: player.id, seq, reason });

  for (const player of order) {
    const action = actions.get(player.id);
    if (!action) continue;
    if (isDead(player)) {
      refuse(player, action.seq, 'dead');
      continue;
    }
    // Said at once when nothing can be written down: waiting for the change under way could take forever.
    if (action.action === 'drop' && player.change && canChange) {
      result.postponed.add(player.id);
      continue;
    }
    const reason = act(world, player, action, { newId, canChange, changes: result.changes });
    if (reason) refuse(player, action.seq, reason);
  }
  for (const player of order) {
    chase(world, player);
    if (!follow(world, player)) {
      refuse(player, player.goal?.seq ?? 0, 'not_there');
      player.goal = null;
      player.path = [];
    }
    step(player, result.moves);
  }
  moveMonsters(world, result.moves, random);
  for (const player of order) {
    if (!player.goal || !hasArrived(world, player)) continue;
    const { seq } = player.goal;
    const reason = arrive(world, player, { newId, canChange, changes: result.changes });
    if (reason) refuse(player, seq, reason);
  }
  for (const { player, seq, reason } of strikeAll(world, order, random, result.hits))
    refuse(player, seq, reason);
  for (const monster of world.monsters.values()) {
    if (monster.health > 0 || monster.returnsAt !== null) continue;
    const killer = monster.target && world.players.get(monster.target);
    if (killer) {
      leaveLoot(monster, killer.id, { newId, random, changes });
      noteDefeat(killer, monster.kind);
    }
    monster.returnsAt = world.now + kindOf(monster).respawnTicks;
    monster.target = null;
  }
  buryTheDead(world, { newId, random, changes });
  expireGraves(world, { newId, changes, held: holdGraves || !canChange });
  for (const player of order) {
    const seq = player.activity?.seq ?? 0;
    const reason = work(world, player, random);
    if (reason) refuse(player, seq, reason);
  }
  return result;
}

/** What cannot be done in the middle of a trade; the rest either leaves the backpack alone or ends it. */
const TOUCHES_INVENTORY: ReadonlySet<Action['action']> = new Set([
  'drop',
  'eat',
  'move',
  'equip',
  'unequip',
  'deposit',
  'withdraw',
  'buy',
  'sell',
  'create_offer',
  'collect',
]);

type ChangeContext = Pick<TickInput, 'newId' | 'canChange'> & { changes: Change[] };

function act(
  world: World,
  player: Player,
  action: Action & { seq: number },
  context: ChangeContext,
): RejectionReason | null {
  if (player.exchange && TOUCHES_INVENTORY.has(action.action)) return 'trading';
  switch (action.action) {
    case 'walk': {
      const { x, y } = action.target;
      if (!world.map.contains(x, y)) return 'out_of_map';
      halt(player);
      player.path = world.findPath(player, action.target);
      return null;
    }
    case 'pick_up': {
      const item = world.ground.get(action.target);
      // The same answer whether it does not exist or is someone else's secret.
      if (!item || !canSeeItem(world, player, item)) return 'not_there';
      if (!hasRoom(player.inventory, item)) return 'inventory_full';
      halt(player);
      player.path = world.findPath(player, item);
      player.goal = { kind: 'pick_up', target: item.id, seq: action.seq };
      return null;
    }
    case 'use': {
      const station = stationOf(world, action.target);
      if (!station) return 'not_there';
      halt(player);
      if (!isBeside(player, station)) player.path = world.findPath(player, station);
      player.goal = { kind: 'use', target: station.id, seq: action.seq };
      return null;
    }
    case 'gather': {
      const node = nodeOf(world, action.target);
      if (!node) return 'not_there';
      const { activity } = player;
      if (activity?.kind === 'gather' && activity.node === node.id) return null;
      const obstacle = obstacleToGather(player, node.resource);
      if (obstacle) return obstacle;
      halt(player);
      if (!isBeside(player, node)) player.path = world.findPath(player, node);
      player.goal = { kind: 'gather', target: node.id, seq: action.seq };
      return null;
    }
    case 'attack': {
      if (player.fight?.target === action.target) return null;
      const refusal = startFight(world, player, action.target, action.seq);
      if (refusal) return refusal;
      const { fight } = player;
      halt(player);
      player.fight = fight;
      return null;
    }
    case 'style':
      player.style = action.style;
      player.news.add('style');
      return null;
    case 'eat':
      return eat(world, player, action.slot);
    case 'open_grave': {
      const grave = graveOf(world, player, action.target);
      if (!grave) return 'not_there';
      halt(player);
      player.path = world.findPath(player, grave);
      player.goal = { kind: 'open_grave', target: grave.id, seq: action.seq };
      return null;
    }
    case 'trade': {
      const other = world.players.get(action.target);
      if (!other || other === player || !canSee(player, other)) return 'not_there';
      halt(player);
      player.goal = { kind: 'trade', target: other.id, seq: action.seq };
      return null;
    }
    case 'offer':
      return offer(player, action.item, action.quantity);
    case 'confirm':
      return confirm(player, action.revision, context);
    case 'quest':
      return advanceQuest(player, action.quest, stationOf(world, player.window));
    case 'reopen_trade':
      return reopen(player);
    case 'cancel_trade':
      return decline(player);
    case 'produce':
      return startProducing(world, player, action.recipe, action.quantity, action.seq);
    case 'close':
      closeWindow(player);
      return null;
    case 'drop':
      return drop(player, action, context);
    case 'create_offer':
    case 'cancel_offer':
    case 'collect':
      return applyMarketAction(player, action, stationOf(world, player.window), context);
    default:
      return applyOwnAction(player, action, stationOf(world, player.window));
  }
}

function step(player: Player, moves: TickResult['moves']): void {
  const steps = player.path.splice(0, TILES_PER_TICK);
  const last = steps.at(-1);
  if (!last) return;
  player.x = last.x;
  player.y = last.y;
  moves.set(player.id, steps);
}

function hasArrived(world: World, player: Player): boolean {
  if (player.path.length === 0) return true;
  const { goal } = player;
  if (!goal || goal.kind === 'pick_up' || goal.kind === 'open_grave' || goal.kind === 'trade') return false;
  const place = goal.kind === 'use' ? stationOf(world, goal.target) : nodeOf(world, goal.target);
  return place !== null && isBeside(player, place);
}

function arrive(world: World, player: Player, context: ChangeContext): RejectionReason | null {
  const { goal } = player;
  if (!goal) return null;
  if (goal.kind === 'use') {
    player.goal = null;
    const station = stationOf(world, goal.target);
    if (!station || !isBeside(player, station)) return 'not_there';
    player.path = [];
    player.window = station.id;
    player.news.add('window');
    if (station.kind === 'bank') player.news.add('bank');
    return null;
  }
  if (goal.kind === 'trade') {
    player.goal = null;
    return propose(world, player, goal.target);
  }
  if (goal.kind === 'gather') {
    player.goal = null;
    const node = nodeOf(world, goal.target);
    if (!node || !isBeside(player, node)) return 'not_there';
    player.path = [];
    return startGathering(world, player, node, goal.seq);
  }
  // One change at a time; the goal stays for the next tick, unless nothing can be written down.
  if (player.change && context.canChange) return null;
  if (goal.kind === 'open_grave') {
    const grave = graveOf(world, player, goal.target);
    if (grave?.change && context.canChange) return null;
    player.goal = null;
    if (!grave || grave.x !== player.x || grave.y !== player.y) return 'not_there';
    return context.canChange ? openGrave(player, grave, goal.seq, context) : 'busy';
  }
  player.goal = null;
  const item = world.ground.get(goal.target);
  // Someone else was first, and the player sees it gone.
  if (!item) return null;
  if (item.x !== player.x || item.y !== player.y) return 'not_there';
  return pickUp(world, player, item, goal.seq, context);
}

function drop(
  player: Player,
  { slot, seq }: { slot: number; seq: number },
  { newId, canChange, changes }: ChangeContext,
): RejectionReason | null {
  if (!canChange) return 'busy';
  const stack = available(player.inventory, slot);
  if (!stack) return isLocked(player.inventory, slot) ? 'in_transit' : 'empty_slot';
  const id = newId();
  player.inventory.leaving[slot] = true;
  begin(changes, {
    id,
    players: [player],
    ledger: [
      {
        ...stack,
        reason: 'drop',
        from: 'character',
        fromId: player.id,
        to: 'ground',
        toId: null,
        origin: null,
      },
    ],
    seq,
    drops: { ...stack, id: '', origin: id, owner: player.id, x: player.x, y: player.y },
    picked: null,
    grave: null,
  });
  return null;
}

function pickUp(
  world: World,
  player: Player,
  item: GroundItem,
  seq: number,
  { newId, canChange, changes }: ChangeContext,
): RejectionReason | null {
  if (!canChange) return 'busy';
  const stack = { item: item.item, quantity: item.quantity };
  if (!expect(player.inventory, stack)) return 'inventory_full';
  world.ground.delete(item.id);
  begin(changes, {
    id: newId(),
    players: [player],
    ledger: [
      {
        ...stack,
        reason: 'pick_up',
        from: 'ground',
        fromId: null,
        to: 'character',
        toId: player.id,
        origin: item.origin,
      },
    ],
    seq,
    drops: null,
    picked: item,
    grave: null,
  });
  return null;
}

function begin(changes: Change[], change: Change): void {
  for (const player of change.players) {
    player.change = change.id;
    player.news.add('inventory');
  }
  changes.push(change);
}

/** Finishes a change once it is known whether it was written down. Returns who has to be told it was not. */
export function settleChange(world: World, change: Change, written: boolean): Rejection[] {
  for (const player of change.players) {
    for (const place of PLACES) settle(player[place], written);
    player.change = null;
    player.news.add('inventory').add('equipment');
    settleExchange(player, written);
    if (player.rebirth) {
      if (written) revive(player, 'grave');
      else delayDeath(world, player);
    }
  }
  if (change.grave) {
    settle(change.grave.contents, written);
    settleGrave(world, change.grave, written);
  }
  if (written && change.drops) {
    const id = `g${world.nextGroundId++}`;
    // Seen for the first time in the tick about to run.
    const appears = world.now + 1;
    world.ground.set(id, {
      ...change.drops,
      id,
      publicAt: appears + GROUND_PRIVATE_TICKS,
      expiresAt: appears + GROUND_TICKS,
    });
  }
  if (!written && change.picked && world.now < change.picked.expiresAt) {
    world.ground.set(change.picked.id, change.picked);
  }
  const { seq } = change;
  if (written || seq === null) return [];
  return change.players.map(({ id }) => ({ player: id, seq, reason: 'not_saved' }));
}

function stationOf(world: World, id: string | null): Station | null {
  return world.map.stations.find((station) => station.id === id) ?? null;
}

function nodeOf(world: World, id: string): ResourceNode | null {
  return world.map.nodes.find((node) => node.id === id) ?? null;
}

/** The same answer whether it does not exist or is someone else's. */
function graveOf(world: World, player: Player, id: string): Grave | null {
  const grave = world.graves.get(id);
  return grave?.owner === player.id ? grave : null;
}

export function isBeside(a: Tile, b: Tile): boolean {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) <= 1;
}

function closeWindow(player: Player): void {
  if (player.window === null) return;
  player.window = null;
  player.news.add('window');
}

function shuffle<T>(list: T[], random: () => number): T[] {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j] as T, list[i] as T];
  }
  return list;
}
