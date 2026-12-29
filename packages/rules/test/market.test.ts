import { describe, expect, it } from 'vitest';
import { MAX_OFFERS, matchOffers, type Offer, type OfferSide } from '../src/index.ts';
import { Arena, carrying, contents, sketch } from './arena.ts';

let ids = 0;
function offer(side: OfferSide, price: number, quantity: number, item = 'bread'): Offer {
  const id = `o${++ids}`;
  return { id, side, item, price, quantity, remaining: quantity, items: 0, coins: 0, gross: 0, tax: 0 };
}

describe('offers crossing', () => {
  it('takes the best price first, then the oldest, at the price that was there', () => {
    const old = offer('sell', 10, 1);
    const cheap = offer('sell', 8, 1);
    const newer = offer('sell', 10, 1);
    const { offer: bought, executions } = matchOffers(offer('buy', 12, 2), [old, cheap, newer]);
    expect(executions.map(({ resting, price }) => [resting.id, price])).toEqual([
      [cheap.id, 8],
      [old.id, 10],
    ]);
    expect(bought).toMatchObject({ remaining: 0, items: 2, coins: 4 + 2 });
  });

  it('sells to whoever pays most, and only at its price or better', () => {
    const low = offer('buy', 5, 3);
    const high = offer('buy', 9, 1);
    const { offer: sold, executions } = matchOffers(offer('sell', 6, 3), [low, high]);
    expect(executions.map(({ resting, price }) => [resting.id, price])).toEqual([[high.id, 9]]);
    expect(sold).toMatchObject({ remaining: 2, coins: 9, items: 0 });
  });

  it('leaves alone what is of another item or of the same side, and the offers it was given', () => {
    const others = [offer('sell', 1, 1, 'hammer'), offer('buy', 9, 1)];
    expect(matchOffers(offer('buy', 9, 1), others).executions).toEqual([]);
    const resting = offer('sell', 3, 2);
    matchOffers(offer('buy', 3, 1), [resting]);
    expect(resting.remaining).toBe(2);
  });

  it('taxes 2% of everything a sale has brought in, rounded down, however it was sold', () => {
    let sell = offer('sell', 30, 4);
    const taxes: number[] = [];
    for (let i = 0; i < 4; i++) {
      const [execution] = matchOffers(offer('buy', 30, 1), [sell]).executions;
      sell = execution?.resting as Offer;
      taxes.push(execution?.tax ?? -1);
    }
    // 2% of 30, 60, 90 and 120: 0, 1, 1 and 2 in all.
    expect(taxes).toEqual([0, 1, 0, 1]);
    expect(sell).toMatchObject({ coins: 118, tax: 2, gross: 120, remaining: 0 });
  });
});

describe('at the counter of the market', () => {
  const { map } = sketch('SK....', '......', '......', '......', '......', '......');

  function atCounter(...things: string[]) {
    const arena = new Arena(map);
    const ana = arena.add('ana', undefined, carrying(...things));
    arena.tick({ ana: { action: 'use', target: 'market' } });
    arena.rest();
    return { arena, ana };
  }
  const sell = { action: 'create_offer', side: 'sell', item: 'bread', quantity: 2, price: 5 } as const;

  it('holds what is offered until it is written, and gives it back if it is not', () => {
    const { arena, ana } = atCounter('3 bread');
    expect(arena.reasonFor('ana', sell)).toBeNull();
    expect(arena.pending[0]?.market).toMatchObject({ kind: 'create', offer: { remaining: 2 } });
    arena.settle(false);
    expect(contents(ana.inventory)).toEqual(['0: 3 bread']);
    arena.reasonFor('ana', sell);
    arena.settle();
    expect(contents(ana.inventory)).toEqual(['0: 1 bread']);
  });

  it.each([
    ['more than one has', { ...sell, quantity: 4 }, 'no_materials'],
    ['coins one has not got', { ...sell, side: 'buy' as const }, 'not_enough_coins'],
    ['coins themselves', { ...sell, item: 'coin' }, 'not_sold'],
    ['an item there is not', { ...sell, item: 'moon' }, 'not_sold'],
    ['more than an offer may be worth', { ...sell, price: 1_000_000_000 }, 'too_much'],
  ])('refuses %s', (_, action, reason) => {
    const { arena } = atCounter('3 bread');
    expect(arena.reasonFor('ana', action)).toBe(reason);
    expect(arena.pending).toEqual([]);
  });

  it('refuses a fifth offer, and anything away from the counter', () => {
    const { arena, ana } = atCounter('3 bread');
    ana.offers = Array.from({ length: MAX_OFFERS }, () => offer('sell', 1, 1));
    expect(arena.reasonFor('ana', sell)).toBe('offers_full');
    arena.tick({ ana: { action: 'close' } });
    expect(arena.reasonFor('ana', sell)).toBe('not_there');
  });

  it('collects what fits, and asks the market for exactly that', () => {
    const { arena, ana } = atCounter(...Array.from({ length: 27 }, () => '1 hammer'));
    ana.offers = [{ ...offer('buy', 5, 3), remaining: 0, items: 3, coins: 7 }];
    const id = ana.offers[0]?.id as string;
    expect(arena.reasonFor('ana', { action: 'collect', offer: id })).toBeNull();
    // One free space: the bread takes it, and the coins have nowhere to go.
    expect(arena.pending[0]?.market).toEqual({ kind: 'collect', offer: id, items: 1, coins: 0 });
    arena.settle();
    expect(contents(ana.inventory)).toContain('27: 1 bread');
    expect(arena.reasonFor('ana', { action: 'collect', offer: id })).toBe('inventory_full');
  });

  it('cancels only what is left', () => {
    const { arena, ana } = atCounter('3 bread');
    ana.offers = [{ ...offer('sell', 5, 3), remaining: 0, coins: 14 }];
    const id = ana.offers[0]?.id as string;
    expect(arena.reasonFor('ana', { action: 'cancel_offer', offer: id })).toBe('not_there');
    expect(arena.reasonFor('ana', { action: 'cancel_offer', offer: 'none' })).toBe('not_there');
  });
});
