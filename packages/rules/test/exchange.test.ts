import { describe, expect, it } from 'vitest';
import { type Action, type Player, REQUEST_TICKS, sidesOf, snapshotOf } from '../src/index.ts';
import { Arena, carrying, contents, sketch } from './arena.ts';

const { map } = sketch('S......', '.......', '.......', '.......', '.......', '.......', '......d');
const trade = (target: string) => ({ action: 'trade', target }) as const;
const offer = (item: string, quantity: number) => ({ action: 'offer', item, quantity }) as const;

function couple(anas: string[], bias: string[]) {
  const arena = new Arena(map);
  const ana = arena.add('ana', { x: 0, y: 0 }, carrying(...anas));
  const bia = arena.add('bia', { x: 4, y: 0 }, carrying(...bias));
  const confirm = (who: Player): Action => ({ action: 'confirm', revision: who.exchange?.revision ?? 0 });
  return {
    arena,
    ana,
    bia,
    confirm,
    /** Both agree to what is on the table, up to the last look. */
    agree() {
      arena.tick({ ana: confirm(ana) });
      return arena.tick({ bia: confirm(bia) });
    },
  };
}
/** The same, with the window open for both. */
function trading(anas: string[], bias: string[]) {
  const all = couple(anas, bias);
  all.arena.tick({ ana: trade('bia') });
  all.arena.tick();
  all.arena.tick({ bia: trade('ana') });
  expect(all.ana.exchange).not.toBeNull();
  expect(all.bia.exchange).toBe(all.ana.exchange);
  return all;
}

describe('asking', () => {
  it('walks up to the other, who has 30 s to answer', () => {
    const { arena, ana, bia } = couple([], []);
    arena.tick({ ana: trade('bia') });
    const { rejections } = arena.tick();
    expect([ana.x, ana.exchange]).toEqual([3, null]);
    expect(rejections).toMatchObject([{ player: 'ana', reason: 'trade_asked' }]);
    expect(bia.asked).toMatchObject({ by: 'ana', name: 'ana' });
    for (let i = 0; i < REQUEST_TICKS; i++) arena.tick();
    expect(bia.asked).toBeNull();
    expect(arena.reasonFor('bia', trade('ana'))).toBe('trade_asked');
    expect(bia.exchange).toBeNull();
  });

  it('follows whoever walks, and gives up on whoever leaves', () => {
    const { arena, ana, bia } = couple([], []);
    arena.tick({ ana: trade('bia'), bia: { action: 'walk', target: { x: 6, y: 5 } } });
    for (let i = 0; i < 4; i++) arena.tick();
    expect(bia.asked?.by).toBe('ana');
    arena.tick({ ana: { action: 'walk', target: { x: 0, y: 0 } } });
    arena.rest();
    arena.tick({ ana: trade('bia') });
    arena.world.players.delete('bia');
    expect(arena.tick().rejections).toMatchObject([{ player: 'ana', reason: 'not_there' }]);
    expect(ana.goal).toBeNull();
    expect(arena.reasonFor('ana', trade('ana'))).toBe('not_there');
  });

  it('can be turned down', () => {
    const { arena, bia } = couple([], []);
    arena.tick({ ana: trade('bia') });
    arena.tick();
    expect(arena.reasonFor('bia', { action: 'cancel_trade' })).toBeNull();
    expect(bia.asked).toBeNull();
    expect(arena.reasonFor('bia', { action: 'cancel_trade' })).toBe('not_there');
  });

  it.each([
    ['dead', (bia: Player) => Object.assign(bia, { health: 0, retryDeathAt: 1e9 })],
    ['fighting', (bia: Player) => Object.assign(bia, { combatUntil: 1e9 })],
    ['gone', (bia: Player) => Object.assign(bia, { away: true })],
    ['with something in transit', (bia: Player) => Object.assign(bia, { change: 'x' })],
  ])('is not for someone %s', (_, busy) => {
    const { arena, bia } = couple([], []);
    busy(bia);
    arena.tick({ ana: trade('bia') });
    expect(arena.tick().rejections).toMatchObject([{ player: 'ana', reason: 'unavailable' }]);
  });
});

describe('trading', () => {
  it('goes through two stages, and takes effect only once written down', () => {
    const { arena, ana, bia, agree } = trading(['400 coin', '1 bread'], ['1 iron_sword']);
    arena.tick({ ana: offer('coin', 100), bia: offer('iron_sword', 1) });
    expect(ana.exchange?.stage).toBe('offer');
    agree();
    expect(ana.exchange?.stage).toBe('review');
    expect(ana.exchange?.sides.some(({ confirmed }) => confirmed)).toBe(false);
    const { changes } = agree();
    expect(changes).toHaveLength(1);
    expect(changes[0]?.players.map(({ id }) => id).sort()).toEqual(['ana', 'bia']);
    expect(changes[0]?.ledger).toHaveLength(2);
    expect(changes[0]?.ledger).toContainEqual({
      reason: 'trade',
      item: 'coin',
      quantity: 100,
      from: 'character',
      fromId: 'ana',
      to: 'character',
      toId: 'bia',
      origin: null,
    });
    expect([ana.exchange, ana.exchangeEnd, contents(ana.inventory)]).toEqual([
      null,
      'saving',
      ['0: 400 coin', '1: 1 bread'],
    ]);
    expect(arena.reasonFor('ana', { action: 'drop', slot: 0 })).toBeNull();
    // Walking away now does not undo it.
    arena.tick({ bia: { action: 'walk', target: { x: 6, y: 0 } } });
    arena.settle();
    expect(contents(ana.inventory)).toEqual(['0: 300 coin', '1: 1 bread', '2: 1 iron_sword']);
    expect(contents(bia.inventory)).toEqual(['0: 100 coin']);
    expect([ana.exchangeEnd, bia.exchangeEnd]).toEqual(['done', 'done']);
  });

  it('puts everything back when it cannot be written down', () => {
    const { arena, ana, bia, agree } = trading(['400 coin'], ['1 iron_sword']);
    arena.tick({ ana: offer('coin', 400), bia: offer('iron_sword', 1) });
    agree();
    agree();
    arena.settle(false);
    expect([contents(ana.inventory), contents(bia.inventory)]).toEqual([
      ['0: 400 coin'],
      ['0: 1 iron_sword'],
    ]);
    expect([ana.exchangeEnd, ana.change, bia.change]).toEqual(['failed', null, null]);
    expect(snapshotOf(ana).stacks).toMatchObject([{ item: 'coin', quantity: 400 }]);
  });

  it('undoes both confirmations when an offer changes, and refuses one for what was there before', () => {
    const { arena, ana, bia, agree, confirm } = trading(['400 coin'], ['1 iron_sword']);
    arena.tick({ ana: offer('coin', 100), bia: offer('iron_sword', 1) });
    const old = confirm(bia);
    arena.tick({ bia: old });
    arena.tick({ ana: offer('coin', 1) });
    expect(ana.exchange?.sides.map(({ confirmed }) => confirmed)).toEqual([false, false]);
    const unseen = () => (bia.exchange ? sidesOf(bia.exchange, bia).map((side) => side.unseen) : []);
    expect(unseen()).toEqual([true, true]);
    // Whoever changed it cannot make the other's warning go away by confirming.
    arena.tick({ ana: confirm(ana) });
    expect(unseen()).toEqual([true, false]);
    expect(arena.reasonFor('bia', old)).toBe('offer_changed');

    agree();
    expect(ana.exchange?.stage).toBe('review');
    expect(unseen()).toEqual([false, false]);
    expect(arena.reasonFor('ana', offer('coin', 0))).toBe('offer_closed');
    expect(ana.exchange?.stage).toBe('review');
    const seen = confirm(bia);
    expect(arena.reasonFor('ana', { action: 'reopen_trade' })).toBeNull();
    expect(arena.reasonFor('bia', seen)).toBe('offer_changed');
    arena.tick({ ana: offer('coin', 0) });
    expect(ana.exchange?.stage).toBe('offer');
    expect(unseen()).toEqual([true, false]);
    expect(arena.reasonFor('ana', { action: 'reopen_trade' })).toBe('not_there');
    expect(arena.pending).toEqual([]);
  });

  it('offers no more than one has, of piles or of single things', () => {
    const { arena, ana } = trading(['3 coin', '1 bread', '1 bread', '1 bread'], []);
    const table = () => ana.exchange && [...sidesOf(ana.exchange, ana)[0].offer];
    arena.tick({ ana: offer('coin', 1000) });
    arena.tick({ ana: offer('bread', 2) });
    arena.tick({ ana: offer('tidesteel_sword', 1) });
    expect(table()).toEqual([
      ['coin', 3],
      ['bread', 2],
    ]);
    arena.tick({ ana: offer('coin', 0) });
    expect(table()).toEqual([['bread', 2]]);
  });

  it('leaves the backpack alone while it lasts', () => {
    const { arena, ana } = trading(['3 coin', '1 bread'], []);
    ana.health = 1;
    for (const action of [
      { action: 'drop', slot: 0 },
      { action: 'eat', slot: 1 },
      { action: 'move', from: 0, to: 5 },
      { action: 'equip', slot: 0 },
    ] as Action[])
      expect(arena.reasonFor('ana', action)).toBe('trading');
    expect(ana.exchange).not.toBeNull();
  });

  it('says who has no room, and lets full backpacks swap one for one', () => {
    const full = Array(28).fill('1 bread');
    const { arena, ana, bia, agree } = trading(full, ['1 hammer', '1 hammer', ...Array(26).fill('1 bread')]);
    arena.tick({ bia: offer('hammer', 1) });
    agree();
    expect(ana.exchange).toMatchObject({ stage: 'offer', noRoom: 'ana' });
    arena.tick({ ana: offer('bread', 1) });
    expect(ana.exchange?.noRoom).toBeNull();
    agree();
    agree();
    arena.settle();
    expect(contents(ana.inventory)).toHaveLength(28);
    expect(contents(ana.inventory)).toContain('0: 1 hammer');
    expect(contents(bia.inventory)).toHaveLength(28);
  });

  it.each([
    ['one walks', (arena: Arena) => arena.tick({ bia: { action: 'walk', target: { x: 6, y: 0 } } })],
    ['one gives up', (arena: Arena) => arena.tick({ ana: { action: 'cancel_trade' } })],
    [
      'one is struck',
      (arena: Arena) => {
        const [monster] = arena.world.monsters.values();
        const bia = arena.world.players.get('bia');
        if (!monster || !bia) throw new Error('nobody to fight');
        Object.assign(monster, { x: bia.x, y: bia.y, target: 'bia', foughtAt: arena.world.now });
        Object.assign(monster.home, { x: bia.x, y: bia.y });
        arena.tick();
      },
    ],
  ])('ends with nothing changing hands when %s', (_, interrupt) => {
    const { arena, ana, bia, agree } = trading(['400 coin'], ['1 iron_sword']);
    arena.tick({ ana: offer('coin', 400), bia: offer('iron_sword', 1) });
    agree();
    interrupt(arena);
    expect([ana.exchange, bia.exchange, ana.exchangeEnd, bia.exchangeEnd]).toEqual([
      null,
      null,
      'cancelled',
      'cancelled',
    ]);
    expect(arena.pending).toEqual([]);
    expect([contents(ana.inventory), contents(bia.inventory)]).toEqual([
      ['0: 400 coin'],
      ['0: 1 iron_sword'],
    ]);
  });

  it('waits when nothing can be written down', () => {
    const { arena, ana, agree, confirm } = trading(['400 coin'], []);
    arena.tick({ ana: offer('coin', 400) });
    agree();
    arena.canChange = false;
    expect(arena.reasonFor('ana', confirm(ana))).toBe('busy');
    arena.canChange = true;
    expect(agree().changes).toHaveLength(1);
  });

  it('is nothing at all when nobody gives anything', () => {
    const { arena, ana, agree } = trading(['400 coin'], []);
    agree();
    agree();
    expect([arena.pending, ana.exchangeEnd, ana.change]).toEqual([[], 'cancelled', null]);
  });
});
