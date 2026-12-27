import { isDead, isInCombat } from './combat.ts';
import { add, become, type Container, copy, countAvailable, type Stack, take } from './container.ts';
import type { LedgerLine, Player } from './player.ts';
import { type Change, canSee, halt, type RejectionReason, type World } from './world.ts';

/** 30 s of ticks to answer. */
export const REQUEST_TICKS = 50;

/** What one of the two puts in, by item. */
export interface Side {
  readonly player: Player;
  readonly offer: Map<string, number>;
  confirmed: boolean;
  /** What the other gives has changed since this one last confirmed. */
  unseen: boolean;
}

/**
 * Two people trading. Nothing is held while they decide: their inventories simply cannot be touched by
 * anything else until it closes, one way or the other.
 */
export interface Exchange {
  readonly sides: readonly [Side, Side];
  /** First what each one gives; then a last look, with nothing left to change. */
  stage: 'offer' | 'review';
  /** Grows with every change, so that a confirmation says what it is for. */
  revision: number;
  /** Who has to free some space. */
  noRoom: string | null;
}

/** How the last one ended, until another begins. */
export type ExchangeEnd = 'cancelled' | 'saving' | 'done' | 'failed';

export function isFree(world: World, player: Player): boolean {
  return !isDead(player) && !player.away && !player.change && !player.exchange && !isInCombat(world, player);
}

/** Beside the other: answers what they asked, or asks them. */
export function propose(world: World, player: Player, targetId: string): RejectionReason | null {
  const other = world.players.get(targetId);
  if (!other || !canSee(player, other)) return 'not_there';
  if (!isFree(world, player) || !isFree(world, other)) return 'unavailable';
  if (player.asked?.by === other.id) {
    open(player, other);
    return null;
  }
  other.asked = { by: player.id, name: player.name, until: world.now + REQUEST_TICKS };
  other.news.add('asked');
  return 'trade_asked';
}

function open(a: Player, b: Player): void {
  halt(a);
  halt(b);
  const side = (player: Player): Side => ({ player, offer: new Map(), confirmed: false, unseen: false });
  const exchange: Exchange = {
    sides: [side(a), side(b)],
    stage: 'offer',
    revision: 1,
    noRoom: null,
  };
  for (const player of [a, b]) {
    player.exchange = exchange;
    player.exchangeEnd = null;
    forgetRequest(player);
    player.news.add('trade');
  }
}

function forgetRequest(player: Player): void {
  if (!player.asked) return;
  player.asked = null;
  player.news.add('asked');
}

/** Lets go of requests nobody answered, or whose author is gone. */
export function expireRequests(world: World): void {
  for (const player of world.players.values()) {
    if (player.asked && (world.now >= player.asked.until || !world.players.has(player.asked.by))) {
      forgetRequest(player);
    }
  }
}

/** Says no to a request, or walks out of a trade. */
export function decline(player: Player): RejectionReason | null {
  if (player.exchange) endExchange(player, 'cancelled');
  else if (player.asked) forgetRequest(player);
  else return 'not_there';
  return null;
}

/** Closes it for both; nothing changes hands because of this. */
export function endExchange(player: Player, how: ExchangeEnd): void {
  if (!player.exchange) return;
  for (const { player: each } of player.exchange.sides) {
    each.exchange = null;
    each.exchangeEnd = how;
    each.news.add('trade');
  }
}

/** Sets how much of an item is on the table; zero takes it back. */
export function offer(player: Player, item: string, quantity: number): RejectionReason | null {
  const { exchange } = player;
  if (!exchange) return 'not_there';
  if (exchange.stage === 'review') return 'offer_closed';
  const [own, other] = sidesOf(exchange, player);
  const amount = Math.min(quantity, countAvailable(player.inventory, item));
  if (amount === (own.offer.get(item) ?? 0)) return null;
  if (amount === 0) own.offer.delete(item);
  else own.offer.set(item, amount);
  other.unseen = true;
  exchange.noRoom = null;
  restart(exchange, 'offer');
  return null;
}

/** From the last look back to the offers, as they were. */
export function reopen({ exchange }: Player): RejectionReason | null {
  if (exchange?.stage !== 'review') return 'not_there';
  restart(exchange, 'offer');
  return null;
}

function restart(exchange: Exchange, stage: Exchange['stage']): void {
  exchange.stage = stage;
  exchange.revision += 1;
  for (const side of exchange.sides) {
    side.confirmed = false;
    side.player.news.add('trade');
  }
}

/** `revision` is the one the player was looking at. */
export function confirm(
  player: Player,
  revision: number,
  { newId, canChange, changes }: { newId: () => string; canChange: boolean; changes: Change[] },
): RejectionReason | null {
  const { exchange } = player;
  if (!exchange) return 'not_there';
  if (revision !== exchange.revision) return 'offer_changed';
  const [own] = sidesOf(exchange, player);
  if (exchange.stage === 'review' && !canChange) return 'busy';
  own.confirmed = true;
  own.unseen = false;
  for (const { player: each } of exchange.sides) each.news.add('trade');
  if (!exchange.sides.every(({ confirmed }) => confirmed)) return null;

  const [a, b] = exchange.sides;
  const after = [afterwards(a, b), afterwards(b, a)] as const;
  const short = after[0] === null ? a : after[1] === null ? b : null;
  if (short) {
    restart(exchange, 'offer');
    exchange.noRoom = short.player.id;
  } else if (exchange.stage === 'offer') restart(exchange, 'review');
  else close(exchange, after as readonly [Container, Container], newId(), changes);
  return null;
}

/** The inventory of `own` once it is done, or `null` when it does not fit. */
function afterwards(own: Side, other: Side): Container | null {
  const after = copy(own.player.inventory);
  for (const [item, quantity] of own.offer) if (take(after, item, quantity) < quantity) return null;
  // What is given first may be what makes room for what comes.
  for (const [item, quantity] of other.offer) if (!add(after, { item, quantity })) return null;
  return after;
}

function close(
  exchange: Exchange,
  after: readonly [Container, Container],
  id: string,
  changes: Change[],
): void {
  const [a, b] = exchange.sides;
  const ledger = [...linesFrom(a, b), ...linesFrom(b, a)];
  endExchange(a.player, ledger.length > 0 ? 'saving' : 'cancelled');
  if (ledger.length === 0) return;
  exchange.sides.forEach(({ player }, index) => {
    become(player.inventory, after[index] as Container);
    player.change = id;
    player.news.add('inventory');
  });
  const players = [a.player, b.player];
  changes.push({ id, players, ledger, seq: null, drops: null, picked: null, grave: null });
}

function linesFrom(from: Side, to: Side): LedgerLine[] {
  return [...from.offer].map(([item, quantity]) => ({
    reason: 'trade',
    item,
    quantity,
    from: 'character',
    fromId: from.player.id,
    to: 'character',
    toId: to.player.id,
    origin: null,
  }));
}

/** To be called once it is known whether it was written down. */
export function settleExchange(player: Player, written: boolean): void {
  if (player.exchangeEnd !== 'saving') return;
  player.exchangeEnd = written ? 'done' : 'failed';
  player.news.add('trade');
}

/** The player's own side first. */
export function sidesOf(exchange: Exchange, player: Player): readonly [Side, Side] {
  const [a, b] = exchange.sides;
  return a.player === player ? [a, b] : [b, a];
}

export function offered({ offer: things }: Side): Stack[] {
  return [...things].map(([item, quantity]) => ({ item, quantity }));
}
