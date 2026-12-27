import { describe, expect, it } from 'vitest';
import { encode, parseClientMessage, parseServerMessage, type ServerMessage } from '../src/index.ts';

describe('client messages', () => {
  it('accepts a hello', () => {
    expect(parseClientMessage('{"type":"hello","protocol":1}')).toEqual({ type: 'hello', protocol: 1 });
  });

  it.each([
    ['not JSON', 'hello'],
    ['no type', '{"protocol":1}'],
    ['no version', '{"type":"hello"}'],
    ['fractional version', '{"type":"hello","protocol":1.5}'],
    ['version as text', '{"type":"hello","protocol":"1"}'],
    ['unknown type', '{"type":"give_gold","amount":1}'],
    ['null', 'null'],
  ])('rejects %s', (_name, text) => {
    expect(parseClientMessage(text)).toBeNull();
  });
});

describe('server messages', () => {
  const messages: ServerMessage[] = [
    { type: 'welcome', tick: 0, tickMs: 600 },
    { type: 'tick', tick: 1235 },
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
