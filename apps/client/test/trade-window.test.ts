import { expect, it } from 'vitest';
import { hintFor, needsAnotherLook, type OpenTrade, referenceValue } from '../src/trade-window.ts';

const trade = (changes: Partial<OpenTrade> = {}): OpenTrade => ({
  state: 'open',
  with: 'Bia',
  stage: 'offer',
  revision: 4,
  mine: [{ item: 'coin', quantity: 10 }],
  theirs: [{ item: 'iron_sword', quantity: 1 }],
  confirmed: { mine: false, theirs: false },
  changed: false,
  noRoom: null,
  ...changes,
});

it('asks for another look when what one gets changes, or when confirming comes to mean something else', () => {
  const look = (now: Partial<OpenTrade>) => needsAnotherLook(trade(), trade({ revision: 5, ...now }));
  expect(look({ theirs: [] })).toBe(true);
  expect(look({ stage: 'review' })).toBe(true);
  expect(look({ mine: [] })).toBe(false);
  expect(needsAnotherLook(trade(), trade({ confirmed: { mine: false, theirs: true } }))).toBe(false);
});

it('says what matters most first', () => {
  expect(hintFor(trade())).toBe('trade.hint');
  expect(hintFor(trade({ changed: true }))).toBe('trade.changed');
  expect(hintFor(trade({ changed: true, confirmed: { mine: false, theirs: true } }))).toBe('trade.changed');
  expect(hintFor(trade({ noRoom: 'mine', changed: true }))).toBe('trade.no_room_mine');
  expect(hintFor(trade({ confirmed: { mine: true, theirs: false } }))).toBe('trade.waiting');
  expect(hintFor(trade({ stage: 'review' }))).toBe('trade.review');
  expect(referenceValue(trade().theirs)).toBe(126);
});
