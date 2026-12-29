import { COIN, items, type Station } from '@rpg/content';
import { addUpTo, become, copy, countAvailable, take } from './container.ts';
import type { LedgerLine, Player } from './player.ts';
import type { Change, RejectionReason, TickInput } from './world.ts';

/** Offers of one person that still hold or owe something. */
export const MAX_OFFERS = 4;
/** Coins an offer may be worth, so that every amount stays exact. */
export const MAX_TOTAL = 1_000_000_000;
/** Of the gold a sale brings in, this share leaves the game. */
const TAX_PERCENT = 2;

export type Side = 'buy' | 'sell';

export interface Offer {
  id: string;
  side: Side;
  item: string;
  /** Coins for each one. */
  price: number;
  quantity: number;
  /** Still to be bought or sold; what it holds for that stays in the market. */
  remaining: number;
  /** Waiting to be collected. */
  items: number;
  coins: number;
  /** Gold this sale has brought in, and what of it has gone as tax. */
  gross: number;
  tax: number;
}

/** What a change asks of the market, to be written with it. */
export type MarketOp =
  | { kind: 'create'; offer: Offer }
  | { kind: 'cancel'; offer: string }
  /** Exactly what the backpack has made room for: all of it is taken from the box, or nothing is. */
  | { kind: 'collect'; offer: string; items: number; coins: number };

export type MarketAction =
  | { action: 'create_offer'; side: Side; item: string; quantity: number; price: number }
  | { action: 'cancel_offer'; offer: string }
  | { action: 'collect'; offer: string };

export const isLive = ({ remaining, items: waiting, coins }: Offer) => remaining + waiting + coins > 0;

export interface Execution {
  /** The offer that was already there; its price is the one paid. */
  resting: Offer;
  quantity: number;
  price: number;
  tax: number;
  ledger: LedgerLine[];
}

/**
 * Crosses a new offer with those already there, which come oldest first: best price first, then oldest.
 * The offers passed in are left as they are; what each one becomes is returned.
 */
export function matchOffers(
  offer: Offer,
  resting: readonly Offer[],
): { offer: Offer; executions: Execution[] } {
  const incoming = { ...offer };
  const sign = incoming.side === 'buy' ? 1 : -1;
  const wanted = resting
    .filter(
      (other) =>
        other.side !== incoming.side &&
        other.item === incoming.item &&
        sign * other.price <= sign * incoming.price,
    )
    // Sorting is stable: among equal prices the oldest stays ahead.
    .toSorted((a, b) => sign * (a.price - b.price));
  const executions: Execution[] = [];
  for (const other of wanted) {
    if (incoming.remaining === 0) break;
    const quantity = Math.min(incoming.remaining, other.remaining);
    if (quantity === 0) continue;
    executions.push(execute(incoming, { ...other }, quantity, other.price));
  }
  return { offer: incoming, executions };
}

/** Changes both offers, and tells what moved between them. */
function execute(incoming: Offer, resting: Offer, quantity: number, price: number): Execution {
  const [buy, sell] = incoming.side === 'buy' ? [incoming, resting] : [resting, incoming];
  const paid = price * quantity;
  // On everything the sale has brought in so far, so that selling in pieces changes nothing.
  sell.gross += paid;
  const tax = Math.floor((sell.gross * TAX_PERCENT) / 100) - sell.tax;
  sell.tax += tax;
  sell.coins += paid - tax;
  sell.remaining -= quantity;
  buy.items += quantity;
  // Whoever offered more than they paid gets the difference back.
  buy.coins += (buy.price - price) * quantity;
  buy.remaining -= quantity;
  const move = (
    reason: LedgerLine['reason'],
    item: string,
    amount: number,
    from: Offer,
    to: Offer | null,
  ): LedgerLine => ({
    reason,
    item,
    quantity: amount,
    from: 'offer',
    fromId: from.id,
    to: to ? 'offer' : 'game',
    toId: to?.id ?? null,
    origin: null,
  });
  const ledger = [move('match', sell.item, quantity, sell, buy), move('match', COIN, paid, buy, sell)];
  if (tax > 0) ledger.push(move('tax', COIN, tax, sell, null));
  return { resting, quantity, price, tax, ledger };
}

type Context = Pick<TickInput, 'newId' | 'canChange'> & { changes: Change[] };

/** Only at the counter of the market, one change at a time. */
export function applyMarketAction(
  player: Player,
  action: MarketAction & { seq: number },
  station: Station | null,
  { newId, canChange, changes }: Context,
): RejectionReason | null {
  if (station?.kind !== 'market') return 'not_there';
  if (player.change) return 'in_transit';
  if (!canChange) return 'busy';
  const begin = (ledger: LedgerLine[], market: MarketOp) => {
    const id = newId();
    player.change = id;
    player.news.add('inventory');
    changes.push({
      id,
      players: [player],
      ledger,
      seq: action.seq,
      drops: null,
      picked: null,
      grave: null,
      market,
    });
    return null;
  };
  const line = (reason: 'offer' | 'collect', item: string, quantity: number, offer: string): LedgerLine => {
    const own = { kind: 'character' as const, id: player.id };
    const held = { kind: 'offer' as const, id: offer };
    const [from, to] = reason === 'offer' ? [own, held] : [held, own];
    return {
      reason,
      item,
      quantity,
      from: from.kind,
      fromId: from.id,
      to: to.kind,
      toId: to.id,
      origin: null,
    };
  };

  if (action.action === 'create_offer') {
    const { side, item, quantity, price } = action;
    if (item === COIN || !Object.hasOwn(items, item)) return 'not_sold';
    const total = price * quantity;
    if (total > MAX_TOTAL) return 'too_much';
    if (player.offers.filter(isLive).length >= MAX_OFFERS) return 'offers_full';
    const [given, amount] = side === 'sell' ? [item, quantity] : [COIN, total];
    if (countAvailable(player.inventory, given) < amount) {
      return side === 'sell' ? 'no_materials' : 'not_enough_coins';
    }
    const after = copy(player.inventory);
    take(after, given, amount);
    become(player.inventory, after);
    const offer: Offer = {
      id: newId(),
      side,
      item,
      price,
      quantity,
      remaining: quantity,
      items: 0,
      coins: 0,
      gross: 0,
      tax: 0,
    };
    return begin([line('offer', given, amount, offer.id)], { kind: 'create', offer });
  }

  const offer = player.offers.find(({ id }) => id === action.offer);
  if (!offer) return 'not_there';
  if (action.action === 'cancel_offer') {
    // Nothing changes hands: what is left only moves to the box of the same offer.
    return offer.remaining > 0 ? begin([], { kind: 'cancel', offer: offer.id }) : 'not_there';
  }
  if (offer.items + offer.coins === 0) return 'not_there';
  const after = copy(player.inventory);
  // An item this version does not know stays in the box until one that does.
  // Nothing of something would still take a space.
  const fit = (item: string, quantity: number) =>
    quantity > 0 && Object.hasOwn(items, item) ? addUpTo(after, { item, quantity }) : 0;
  const taken = fit(offer.item, offer.items);
  const coins = fit(COIN, offer.coins);
  if (taken + coins === 0) return 'inventory_full';
  become(player.inventory, after);
  const ledger = [];
  if (taken > 0) ledger.push(line('collect', offer.item, taken, offer.id));
  if (coins > 0) ledger.push(line('collect', COIN, coins, offer.id));
  return begin(ledger, { kind: 'collect', offer: offer.id, items: taken, coins });
}
