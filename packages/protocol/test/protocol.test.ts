import { describe, expect, it } from 'vitest';
import {
  type ClientMessage,
  encode,
  parseClientMessage,
  parseServerMessage,
  type ServerMessage,
} from '../src/index.ts';

describe('client messages', () => {
  const messages: ClientMessage[] = [
    { type: 'hello', protocol: 2, content: 'abc', tab: '6f1f8a52-6c1e-4f0e-9c80-0f6d3d1f6a11' },
    // What a page from before protocol 2 sends: it has to be understood to be told to reload.
    { type: 'hello', protocol: 1 },
    { type: 'intent', seq: 1, action: 'walk', target: { x: 3, y: 4 } },
    { type: 'intent', seq: 2, action: 'move', from: 0, to: 27 },
    { type: 'intent', seq: 3, action: 'equip', slot: 0 },
    { type: 'intent', seq: 4, action: 'unequip', slot: 'weapon' },
    { type: 'intent', seq: 5, action: 'drop', slot: 3 },
    { type: 'intent', seq: 6, action: 'pick_up', target: 'g12' },
    { type: 'intent', seq: 7, action: 'use', target: 'bank' },
    { type: 'intent', seq: 8, action: 'close' },
    { type: 'intent', seq: 9, action: 'deposit', slot: 3, quantity: 5 },
    { type: 'intent', seq: 10, action: 'withdraw', slot: 199, quantity: 1 },
    { type: 'intent', seq: 11, action: 'buy', item: 'bread', quantity: 1 },
    { type: 'intent', seq: 12, action: 'sell', slot: 3, quantity: 1 },
    { type: 'intent', seq: 13, action: 'gather', target: 'copper_vein_1' },
    { type: 'intent', seq: 14, action: 'produce', recipe: 'copper_bar', quantity: 5 },
    { type: 'intent', seq: 15, action: 'attack', target: 'm1' },
    { type: 'intent', seq: 19, action: 'trade', target: 'p2' },
    { type: 'intent', seq: 20, action: 'offer', item: 'coin', quantity: 0 },
    { type: 'intent', seq: 21, action: 'confirm', revision: 4 },
    { type: 'intent', seq: 22, action: 'cancel_trade' },
    { type: 'intent', seq: 23, action: 'quest', quest: 'last_lamp' },
    { type: 'intent', seq: 24, action: 'reopen_trade' },
    { type: 'say', text: 'oi' },
    { type: 'report', target: 'p2', reason: 'scam' },
    { type: 'intent', seq: 16, action: 'style', style: 'defence' },
    { type: 'intent', seq: 17, action: 'eat', slot: 3 },
    { type: 'intent', seq: 18, action: 'open_grave', target: '6f1f8a52-6c1e-4f0e-9c80-0f6d3d1f6a11' },
  ];

  it.each(messages)('round-trips %o', (message) => {
    expect(parseClientMessage(encode(message))).toEqual(message);
  });

  it.each([
    ['not JSON', 'hello'],
    ['no type', '{"protocol":1}'],
    ['no version', '{"type":"hello"}'],
    ['fractional version', '{"type":"hello","protocol":1.5}'],
    ['version as text', '{"type":"hello","protocol":"1"}'],
    ['unknown type', '{"type":"give_gold","amount":1}'],
    ['null', 'null'],
    ['a tab that is not a uuid', '{"type":"hello","protocol":2,"tab":"mine"}'],
    ['a fractional tile', '{"type":"intent","seq":1,"action":"walk","target":{"x":1.5,"y":2}}'],
    ['a negative amount', '{"type":"intent","seq":1,"action":"deposit","slot":0,"quantity":-5}'],
    ['an amount of zero', '{"type":"intent","seq":1,"action":"sell","slot":0,"quantity":0}'],
    ['a fraction', '{"type":"intent","seq":1,"action":"buy","item":"bread","quantity":0.5}'],
    ['a negative space', '{"type":"intent","seq":1,"action":"drop","slot":-1}'],
    ['an unknown action', '{"type":"intent","seq":1,"action":"fly","target":{"x":1,"y":2}}'],
  ])('rejects %s', (_name, text) => {
    expect(parseClientMessage(text)).toBeNull();
  });
});

describe('server messages', () => {
  const look = {
    weapon: 'deck_knife',
    shield: null,
    head: null,
    body: null,
    doing: 'mining',
    appearance: null,
  };
  const inventory = [
    { slot: 0, item: 'bread', quantity: 1 },
    { slot: 3, item: 'coin', quantity: 25, locked: true as const },
  ];
  const messages: ServerMessage[] = [
    {
      type: 'welcome',
      tick: 0,
      tickMs: 600,
      self: 'p1',
      entities: [{ id: 'p1', kind: 'player', x: 1, y: 2, name: 'Ana', look }],
      you: { inventory, equipment: [], bank: inventory, window: 'bank' },
    },
    { type: 'tick', tick: 1235, enter: [], move: [], leave: [] },
    {
      type: 'tick',
      tick: 1236,
      ack: 7,
      enter: [{ id: 'p2', kind: 'player', x: 1, y: 2, name: 'Ana', look }],
      move: [{ id: 'p1', steps: [[2, 2]] }],
      leave: ['p3'],
      look: [{ id: 'p2', ...look }],
      you: { window: null, skills: { mining: 18 }, activity: null },
    },
    {
      type: 'tick',
      tick: 1237,
      enter: [
        { id: 'g1', kind: 'item', x: 1, y: 2, item: 'bread', quantity: 1 },
        { id: 'n1', kind: 'spent', x: 1, y: 2, node: 'copper_vein_1' },
        { id: 'm1', kind: 'monster', x: 1, y: 2, monster: 'drowned_sailor', health: 24 },
      ],
      said: [{ id: 'p2', name: 'Bia', text: 'oi' }],
      hits: [{ by: 'p1', target: 'm1', damage: 0, health: 24, max: 24 }],
      you: {
        activity: { kind: 'produce', recipe: 'copper_bar', done: 1, total: 5 },
        health: { now: 3, max: 10 },
        style: 'attack',
        asked: { id: 'p2', name: 'Bia' },
        quests: [{ quest: 'last_lamp', step: 'courage', count: 2 }],
        trade: {
          state: 'open',
          with: 'Bia',
          stage: 'offer',
          revision: 3,
          mine: [{ item: 'coin', quantity: 4 }],
          theirs: [],
          confirmed: { mine: true, theirs: false },
          changed: false,
          noRoom: 'theirs',
        },
        graves: [{ id: 'x', x: 1, y: 2, expiresAt: 900, items: [{ item: 'coin', quantity: 4 }] }],
      },
      move: [],
      leave: [],
    },
    { type: 'rejected', seq: 7, reason: 'out_of_map' },
    { type: 'closing', reason: 'session_taken' },
    { type: 'closing', reason: 'version_mismatch' },
    { type: 'closing', reason: 'maintenance' },
  ];

  it.each(messages)('round-trips $type', (message) => {
    expect(parseServerMessage(encode(message))).toEqual(message);
  });

  it('rejects an unknown closing reason', () => {
    expect(parseServerMessage('{"type":"closing","reason":"because"}')).toBeNull();
  });
});
