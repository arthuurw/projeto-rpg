import { encode, type ServerMessage } from '@rpg/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ConnectionState, connect, type Socket } from '../src/connection.ts';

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

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function setup() {
  const sockets: FakeSocket[] = [];
  const states: ConnectionState[] = [];
  connect({
    open: () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket;
    },
    onState: (state) => states.push(state),
  });
  const latest = () => {
    const socket = sockets.at(-1);
    if (!socket) throw new Error('no socket');
    return socket;
  };
  return { sockets, states, latest };
}

describe('connection', () => {
  it('says hello and follows the tick', () => {
    const { states, latest } = setup();
    latest().onopen?.();
    expect(latest().sent).toEqual(['{"type":"hello","protocol":1}']);
    latest().receive({ type: 'welcome', tick: 7, tickMs: 600 });
    latest().receive({ type: 'tick', tick: 8 });
    expect(states).toEqual([
      { status: 'connecting' },
      { status: 'online', tick: 7 },
      { status: 'online', tick: 8 },
    ]);
  });

  it('retries after 1, 2, 4, 8 and then every 10 seconds', () => {
    const { sockets, states, latest } = setup();
    for (const [index, seconds] of [1, 2, 4, 8, 10, 10].entries()) {
      latest().onclose?.();
      expect(states.at(-1)).toEqual({ status: 'offline' });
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
    latest().receive({ type: 'welcome', tick: 1, tickMs: 600 });
    expect(states.at(-1)).toEqual({ status: 'online', tick: 1 });
    latest().onclose?.();
    vi.advanceTimersByTime(1000);
    expect(sockets).toHaveLength(4);
  });

  it('reconnects after maintenance', () => {
    const { sockets, states, latest } = setup();
    latest().receive({ type: 'welcome', tick: 1, tickMs: 600 });
    latest().receive({ type: 'closing', reason: 'maintenance' });
    expect(states.at(-1)).toEqual({ status: 'offline' });
    vi.advanceTimersByTime(1000);
    expect(sockets).toHaveLength(2);
  });

  it('gives up on a connection that went silent', () => {
    const { sockets, states, latest } = setup();
    latest().receive({ type: 'welcome', tick: 1, tickMs: 600 });
    vi.advanceTimersByTime(10_000);
    expect(states.at(-1)).toEqual({ status: 'offline' });
    expect(sockets[0]?.closed).toBe(true);
  });

  it('gives up when welcome never comes', () => {
    const { states, latest } = setup();
    latest().onopen?.();
    vi.advanceTimersByTime(10_000);
    expect(states.at(-1)).toEqual({ status: 'offline' });
  });

  it('never reconnects when the versions differ', () => {
    const { sockets, states, latest } = setup();
    latest().receive({ type: 'closing', reason: 'version_mismatch' });
    latest().onclose?.();
    vi.advanceTimersByTime(600_000);
    expect(states.at(-1)).toEqual({ status: 'outdated' });
    expect(sockets).toHaveLength(1);
  });
});
