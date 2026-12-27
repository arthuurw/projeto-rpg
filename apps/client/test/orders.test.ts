import type { ServerMessage } from '@rpg/protocol';
import { expect, it } from 'vitest';
import { Orders } from '../src/orders.ts';

const taken = (ack: number): ServerMessage => ({
  type: 'tick',
  tick: 1,
  ack,
  enter: [],
  move: [],
  leave: [],
});
const deposit = (slot: number) => ({ action: 'deposit', slot, quantity: 1 }) as const;

function setup() {
  const sent: string[] = [];
  const orders = new Orders(({ seq, action, ...rest }) => {
    sent.push(`${seq} ${action}${'slot' in rest ? ` ${rest.slot}` : ''}`);
  });
  return { orders, sent };
}

it('sends each order once the one before was taken', () => {
  const { orders, sent } = setup();
  for (const slot of [0, 1, 2]) orders.queue(deposit(slot));
  expect(sent).toEqual(['1 deposit 0']);
  orders.hear({ type: 'tick', tick: 1, enter: [], move: [], leave: [] });
  expect(sent).toHaveLength(1);
  orders.hear(taken(1));
  orders.hear(taken(2));
  expect(sent).toEqual(['1 deposit 0', '2 deposit 1', '3 deposit 2']);
});

it('drops what was waiting when the person goes somewhere', () => {
  const { orders, sent } = setup();
  orders.queue(deposit(0));
  orders.queue(deposit(1));
  orders.go({ action: 'walk', target: { x: 1, y: 1 } });
  orders.hear(taken(2));
  expect(sent).toEqual(['1 deposit 0', '2 walk']);
  orders.queue(deposit(5));
  expect(sent.at(-1)).toBe('3 deposit 5');
});

it('starts afresh on a new connection', () => {
  const { orders, sent } = setup();
  orders.queue(deposit(0));
  orders.queue(deposit(1));
  orders.hear({ type: 'welcome', tick: 1, tickMs: 600, self: 'p1', entities: [], you: {} });
  orders.queue(deposit(7));
  expect(sent).toEqual(['1 deposit 0', '2 deposit 7']);
});
