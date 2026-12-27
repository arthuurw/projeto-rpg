import {
  type ClientMessage,
  type ClosingReason,
  encode,
  parseClientMessage,
  type ServerMessage,
} from '@rpg/protocol';
import type { WebSocket } from 'ws';
import { log } from './log.ts';

const HELLO_TIMEOUT_MS = 5000;
/** How long the other side has to answer a close before the socket is torn down. */
const CLOSE_GRACE_MS = 2000;
/** A client this far behind is not reading; keeping it would only grow memory. */
const MAX_BUFFERED_BYTES = 1024 * 1024;
const RATE_LIMIT = 60;
const RATE_WINDOW_MS = 3000;

export const CLOSE_GOING_AWAY = 1001;
export const CLOSE_POLICY = 1008;

export interface Connection {
  send(message: ServerMessage): void;
  /** Stops listening at once, tells the client why when there is a `reason`, and hangs up. */
  close(code: number, reason?: ClosingReason): void;
  /** Hangs up when the client has not answered the previous call. */
  checkAlive(): void;
}

export interface ConnectionHandlers {
  onMessage(message: ClientMessage): void;
  /** Runs once, as soon as the connection stops counting, whoever ended it. */
  onClose(): void;
}

/**
 * Wraps a socket so that only well-formed messages, at an acceptable pace, reach the game. The first
 * one has to come within 5 s.
 */
export function openConnection(socket: WebSocket, handlers: ConnectionHandlers): Connection {
  let open = true;
  let alive = true;
  let killTimer: NodeJS.Timeout | undefined;
  const helloTimer = setTimeout(() => close(CLOSE_POLICY), HELLO_TIMEOUT_MS);
  /** When each of the last messages came, as a ring. */
  const arrivals = new Float64Array(RATE_LIMIT).fill(Number.NEGATIVE_INFINITY);
  let received = 0;

  function end(): void {
    if (!open) return;
    open = false;
    clearTimeout(helloTimer);
    handlers.onClose();
  }

  function send(message: ServerMessage): void {
    if (!open || socket.readyState !== socket.OPEN) return;
    if (socket.bufferedAmount > MAX_BUFFERED_BYTES) socket.terminate();
    else socket.send(encode(message));
  }

  function close(code: number, reason?: ClosingReason): void {
    if (!open) return;
    if (reason) send({ type: 'closing', reason });
    end();
    socket.close(code);
    // `ws` alone would wait 30 s, still delivering messages, for a client that ignores the close.
    killTimer = setTimeout(() => socket.terminate(), CLOSE_GRACE_MS);
  }

  function isTooFast(): boolean {
    const now = performance.now();
    const slot = received++ % RATE_LIMIT;
    const oldest = arrivals[slot] as number;
    arrivals[slot] = now;
    return now - oldest < RATE_WINDOW_MS;
  }

  socket.on('message', (data, isBinary) => {
    if (!open) return;
    if (isTooFast()) {
      log('warn', 'ws.too_fast');
      return close(CLOSE_POLICY);
    }
    const message = isBinary ? null : parseClientMessage(data.toString());
    if (!message) return close(CLOSE_POLICY);
    clearTimeout(helloTimer);
    handlers.onMessage(message);
  });
  socket.on('pong', () => {
    alive = true;
  });
  // `ws` closes the socket by itself after an error, such as 1009 for a message over the limit.
  socket.on('error', (error) => log('warn', 'ws.error', { message: error.message }));
  socket.on('close', () => {
    clearTimeout(killTimer);
    end();
  });

  return {
    send,
    close,
    checkAlive() {
      if (!alive) return socket.terminate();
      alive = false;
      socket.ping();
    },
  };
}
