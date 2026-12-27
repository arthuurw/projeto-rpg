import { CONTENT_VERSION } from '@rpg/content';
import { encode, PROTOCOL_VERSION, type ServerMessage } from '@rpg/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ConnectionStatus, connect, type Socket } from '../src/connection.ts';

class FakeSocket implements Socket {
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  sent: string[] = [];
  closed = false;
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.closed = true;
  }
  receive(message: ServerMessage) {
    this.onmessage?.({ data: encode(message) });
  }
}

const tab = '6f1f8a52-6c1e-4f0e-9c80-0f6d3d1f6a11';
const welcome: ServerMessage = { type: 'welcome', tick: 1, tickMs: 600, self: 'p1', entities: [], you: {} };
const intent = { type: 'intent', seq: 1, action: 'walk', target: { x: 1, y: 2 } } as const;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function setup() {
  const sockets: FakeSocket[] = [];
  const states: ConnectionStatus[] = [];
  const messages: ServerMessage[] = [];
  const send = connect({
    tab,
    open: () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket;
    },
    onStatus: (status) => states.push(status),
    onMessage: (message) => messages.push(message),
  });
  const latest = () => {
    const socket = sockets.at(-1);
    if (!socket) throw new Error('no socket');
    return socket;
  };
  return { sockets, states, messages, latest, send };
}

describe('connection', () => {
  it('says hello and passes on what the server tells about the world', () => {
    const { states, messages, latest } = setup();
    const tick: ServerMessage = { type: 'tick', tick: 2, enter: [], move: [], leave: [] };
    latest().onopen?.();
    expect(latest().sent).toEqual([
      encode({ type: 'hello', protocol: PROTOCOL_VERSION, content: CONTENT_VERSION, tab, resume: false }),
    ]);
    latest().receive(welcome);
    latest().receive(tick);
    expect(states).toEqual(['connecting', 'online']);
    expect(messages).toEqual([welcome, tick]);
  });

  it('hears what arrived while the page was too busy to listen', () => {
    const { states, latest, sockets } = setup();
    // The time is up, but the news is next in line.
    vi.advanceTimersByTime(9_999);
    latest().receive(welcome);
    vi.advanceTimersByTime(9_999);
    expect([states, sockets.length]).toEqual([['connecting', 'online'], 1]);
    vi.advanceTimersByTime(1);
    expect(states.at(-1)).toBe('offline');
  });

  it('sends only between a welcome and the end of that connection', () => {
    const { latest, send } = setup();
    const first = latest();
    send(intent);
    expect(first.sent).toEqual([]);
    first.receive(welcome);
    send(intent);
    expect(first.sent).toEqual([encode(intent)]);
    first.onclose?.();
    send(intent);
    expect(first.sent).toHaveLength(1);
  });

  it('does not fight over a player taken over elsewhere', () => {
    const { sockets, states, latest } = setup();
    latest().receive(welcome);
    latest().receive({ type: 'closing', reason: 'session_taken' });
    vi.advanceTimersByTime(600_000);
    expect(states.at(-1)).toBe('taken');
    expect(sockets).toHaveLength(1);
  });

  it('retries after 1, 2, 4, 8 and then every 10 seconds', () => {
    const { sockets, states, latest } = setup();
    for (const [index, seconds] of [1, 2, 4, 8, 10, 10].entries()) {
      latest().onclose?.();
      expect(states.at(-1)).toBe('offline');
      vi.advanceTimersByTime(seconds * 1000 - 1);
      expect(sockets).toHaveLength(index + 1);
      vi.advanceTimersByTime(1);
      expect(sockets).toHaveLength(index + 2);
    }
  });

  it('starts the wait over once it gets back in', () => {
    const { sockets, states, latest } = setup();
    latest().onclose?.();
    vi.advanceTimersByTime(1000);
    latest().onclose?.();
    vi.advanceTimersByTime(2000);
    latest().receive(welcome);
    expect(states.at(-1)).toBe('online');
    latest().onclose?.();
    vi.advanceTimersByTime(1000);
    expect(sockets).toHaveLength(4);
  });

  it('reconnects after maintenance', () => {
    const { sockets, states, latest } = setup();
    latest().receive(welcome);
    latest().receive({ type: 'closing', reason: 'maintenance' });
    expect(states.at(-1)).toBe('offline');
    vi.advanceTimersByTime(1000);
    expect(sockets).toHaveLength(2);
  });

  it('gives up on a connection that went silent', () => {
    const { sockets, states, latest } = setup();
    latest().receive(welcome);
    vi.advanceTimersByTime(10_000);
    expect(states.at(-1)).toBe('offline');
    expect(sockets[0]?.closed).toBe(true);
  });

  it('gives up when welcome never comes', () => {
    const { states, latest } = setup();
    latest().onopen?.();
    vi.advanceTimersByTime(10_000);
    expect(states.at(-1)).toBe('offline');
  });

  it('never reconnects when the versions differ', () => {
    const { sockets, states, latest } = setup();
    latest().receive({ type: 'closing', reason: 'version_mismatch' });
    latest().onclose?.();
    vi.advanceTimersByTime(600_000);
    expect(states.at(-1)).toBe('outdated');
    expect(sockets).toHaveLength(1);
  });
});
