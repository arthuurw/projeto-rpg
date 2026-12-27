import { encode, PROTOCOL_VERSION, parseServerMessage } from '@rpg/protocol';

export type ConnectionState =
  | { status: 'connecting' }
  | { status: 'online'; tick: number }
  | { status: 'offline' }
  /** This page is older or newer than the server; only a reload helps. */
  | { status: 'outdated' };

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
  onState: (state: ConnectionState) => void;
}

/** Ticks come every 600 ms; this much silence means the connection died without saying so. */
const SILENCE_MS = 10_000;

export function retryDelayMs(failures: number): number {
  return Math.min(1000 * 2 ** (failures - 1), 10_000);
}

/** Keeps the page connected, retrying until it succeeds or the server says the page is outdated. */
export function connect({ open, onState }: ConnectionOptions): void {
  let failures = 0;

  function attempt(): void {
    const socket = open();
    let watchdog = setTimeout(lost, SILENCE_MS);

    function release(): void {
      clearTimeout(watchdog);
      socket.onopen = null;
      socket.onmessage = null;
      socket.onclose = null;
      socket.close();
    }

    function lost(): void {
      release();
      failures += 1;
      onState({ status: 'offline' });
      setTimeout(attempt, retryDelayMs(failures));
    }

    socket.onopen = () => socket.send(encode({ type: 'hello', protocol: PROTOCOL_VERSION }));
    socket.onclose = lost;
    socket.onmessage = ({ data }) => {
      clearTimeout(watchdog);
      watchdog = setTimeout(lost, SILENCE_MS);
      const message = typeof data === 'string' ? parseServerMessage(data) : null;
      if (!message) return;
      switch (message.type) {
        case 'welcome':
          failures = 0;
          onState({ status: 'online', tick: message.tick });
          break;
        case 'tick':
          onState({ status: 'online', tick: message.tick });
          break;
        case 'closing':
          if (message.reason === 'version_mismatch') {
            release();
            onState({ status: 'outdated' });
          } else {
            lost();
          }
          break;
      }
    };
  }

  onState({ status: 'connecting' });
  attempt();
}
