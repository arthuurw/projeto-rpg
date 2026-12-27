import { CONTENT_VERSION } from '@rpg/content';
import {
  type ClientMessage,
  encode,
  PROTOCOL_VERSION,
  parseServerMessage,
  type ServerMessage,
} from '@rpg/protocol';

export type ConnectionStatus =
  | 'connecting'
  | 'online'
  | 'offline'
  /** This page and the server run different versions; only a reload helps. */
  | 'outdated'
  /** Another connection took this player over; reconnecting would start a tug of war. */
  | 'taken'
  /** The login is over, or the account has no character: the page has to start again. */
  | 'signed_out'
  /** Kept out by whoever runs the server. */
  | 'banned'
  /** Nobody comes in for now. */
  | 'closed';

/** The part of the browser's `WebSocket` the connection uses. */
export interface Socket {
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  send(data: string): void;
  close(): void;
}

export interface ConnectionOptions {
  open: () => Socket;
  /** Identifies this page load to the server, so a dropped page gets its own player back. */
  tab: string;
  /** `until` is when a ban ends; `null` for one with no end. */
  onStatus: (status: ConnectionStatus, until?: number | null) => void;
  /** Everything the server says about the world, starting with a `welcome` on every (re)connection. */
  onMessage: (message: ServerMessage) => void;
  /** Aborted when the person leaves: hangs up, and does not come back. */
  leaving?: AbortSignal;
}

/** Ticks come every 600 ms; this much silence means the connection died without saying so. */
const GRACE_MS = 500;
const SILENCE_MS = 10_000 - GRACE_MS;

export function retryDelayMs(failures: number): number {
  return Math.min(1000 * 2 ** (failures - 1), 10_000);
}

/**
 * Keeps the page connected, retrying until it succeeds or the server says there is no point. Returns
 * a function that sends a message, dropping it while there is no connection.
 */
export function connect({
  open,
  tab,
  onStatus,
  onMessage,
  leaving,
}: ConnectionOptions): (message: ClientMessage) => void {
  let failures = 0;
  let current: Socket | null = null;
  let welcomed = false;

  function attempt(): void {
    if (leaving?.aborted) return;
    const socket = open();
    leaving?.addEventListener('abort', hangUp, { once: true });
    let watchdog = setTimeout(suspect, SILENCE_MS);

    function hangUp(): void {
      leaving?.removeEventListener('abort', hangUp);
      clearTimeout(watchdog);
      current = null;
      socket.onopen = null;
      socket.onmessage = null;
      socket.onclose = null;
      socket.close();
    }

    function release(status: ConnectionStatus, until?: number | null): void {
      hangUp();
      if (until === undefined) onStatus(status);
      else onStatus(status, until);
    }

    /** A page that was too busy to listen, such as while drawing the world for the first time, has news waiting. */
    function suspect(): void {
      watchdog = setTimeout(lost, GRACE_MS);
    }

    function lost(): void {
      release('offline');
      failures += 1;
      setTimeout(attempt, retryDelayMs(failures));
    }

    socket.onopen = () =>
      socket.send(
        encode({
          type: 'hello',
          protocol: PROTOCOL_VERSION,
          content: CONTENT_VERSION,
          tab,
          resume: welcomed,
        }),
      );
    socket.onclose = lost;
    socket.onmessage = ({ data }) => {
      clearTimeout(watchdog);
      watchdog = setTimeout(suspect, SILENCE_MS);
      const message = typeof data === 'string' ? parseServerMessage(data) : null;
      if (!message) return;
      if (message.type === 'closing') {
        if (message.reason === 'version_mismatch') release('outdated');
        else if (message.reason === 'session_taken') release('taken');
        else if (message.reason === 'signed_out' || message.reason === 'no_character') release('signed_out');
        else if (message.reason === 'banned') release('banned', message.until ?? null);
        else if (message.reason === 'closed') release('closed');
        else lost();
        return;
      }
      if (message.type === 'welcome') {
        failures = 0;
        current = socket;
        welcomed = true;
        onStatus('online');
      }
      onMessage(message);
    };
  }

  onStatus('connecting');
  attempt();
  return (message) => current?.send(encode(message));
}
