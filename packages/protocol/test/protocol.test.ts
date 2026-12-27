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
    ['an unknown action', '{"type":"intent","seq":1,"action":"fly","target":{"x":1,"y":2}}'],
  ])('rejects %s', (_name, text) => {
    expect(parseClientMessage(text)).toBeNull();
  });
});

describe('server messages', () => {
  const messages: ServerMessage[] = [
    {
      type: 'welcome',
      tick: 0,
      tickMs: 600,
      self: 'p1',
      entities: [{ id: 'p1', kind: 'player', x: 1, y: 2, name: 'Ana' }],
    },
    { type: 'tick', tick: 1235, enter: [], move: [], leave: [] },
    {
      type: 'tick',
      tick: 1236,
      ack: 7,
      enter: [{ id: 'p2', kind: 'player', x: 1, y: 2, name: 'Ana' }],
      move: [{ id: 'p1', steps: [[2, 2]] }],
      leave: ['p3'],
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
