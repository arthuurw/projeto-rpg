import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import type { Duplex } from 'node:stream';
import { CONTENT_VERSION, worldMap } from '@rpg/content';
import { type ClientMessage, MAX_CLIENT_MESSAGE_BYTES, PROTOCOL_VERSION } from '@rpg/protocol';
import { type WebSocket, WebSocketServer } from 'ws';
import type { Config } from './config.ts';
import { CLOSE_GOING_AWAY, CLOSE_POLICY, type Connection, openConnection } from './connection.ts';
import { createGame, type Seat } from './game.ts';
import { log } from './log.ts';
import { isAllowedOrigin } from './origin.ts';
import { sendFile } from './static-files.ts';
import { createTickLoop } from './tick-loop.ts';
import { summarize } from './tick-stats.ts';

export const TICK_MS = 600;
const STALLED_AFTER_MS = 3000;
const HEARTBEAT_MS = 15_000;
const TICKS_PER_REPORT = 60_000 / TICK_MS;

const SECURITY_HEADERS = {
  // The model loader reads embedded textures through `blob:` addresses it creates itself.
  'content-security-policy':
    "default-src 'self'; img-src 'self' blob:; connect-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
  'referrer-policy': 'same-origin',
  'x-content-type-options': 'nosniff',
};

export interface GameServer {
  /** Resolves with the port in use. */
  start(): Promise<number>;
  stop(): Promise<void>;
}

export function createGameServer(config: Config): GameServer {
  const game = createGame({ map: worldMap, tickMs: TICK_MS, random: Math.random });
  const connections = new Set<Connection>();
  let durations: number[] = [];
  let stopping = false;

  const http = createServer(
    // Any other request may offer an upgrade, as HTTP clients do for h2c, and still deserves its answer.
    { shouldUpgradeCallback: (request) => pathOf(request) === '/ws' },
    (request, response) => {
      handleRequest(request, response).catch((error: unknown) => {
        log('error', 'http.failed', { message: String(error) });
        if (response.headersSent) response.destroy();
        else sendJson(response, 500, { error: 'internal' });
      });
    },
  );
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_CLIENT_MESSAGE_BYTES });

  const loop = createTickLoop({
    intervalMs: TICK_MS,
    now: () => performance.now(),
    schedule: (callback, delayMs) => {
      const timer = setTimeout(callback, delayMs);
      return () => clearTimeout(timer);
    },
    onTick: (tick) => {
      const start = performance.now();
      game.tick(tick);
      durations.push(performance.now() - start);
      if (durations.length >= TICKS_PER_REPORT) report();
    },
  });

  function report(): void {
    log('info', 'tick.stats', { players: game.playerCount, missed: loop.missed, ...summarize(durations) });
    durations = [];
  }

  /** Finds connections whose other end vanished without closing, which TCP alone can take minutes to notice. */
  const heartbeat = setInterval(() => {
    for (const connection of connections) connection.checkHealth();
  }, HEARTBEAT_MS);
  heartbeat.unref();

  async function handleRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) response.setHeader(name, value);
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.setHeader('allow', 'GET, HEAD');
      return sendJson(response, 405, { error: 'method_not_allowed' });
    }
    const pathname = pathOf(request);
    if (pathname === '/health') {
      const ok = loop.sinceLastTick() <= STALLED_AFTER_MS;
      response.setHeader('cache-control', 'no-store');
      return sendJson(response, ok ? 200 : 503, { status: ok ? 'ok' : 'stalled', tick: loop.tick });
    }
    const sent = await sendFile(config.staticDir, pathname, response, request.method === 'HEAD');
    if (!sent) sendJson(response, 404, { error: 'not_found' });
  }

  http.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    if (stopping) return refuseUpgrade(socket, '503 Service Unavailable');
    if (!isAllowedOrigin(request.headers.origin, request.headers.host, config.allowedOrigins)) {
      return refuseUpgrade(socket, '403 Forbidden');
    }
    sockets.handleUpgrade(request, socket, head, (webSocket) => accept(webSocket, request.socket));
  });

  function accept(socket: WebSocket, tcp: Socket): void {
    let seat: Seat | null = null;
    const connection = openConnection(socket, () => tcp.bytesRead, {
      onMessage(message) {
        if (seat) {
          if (message.type === 'intent') seat.submit(message);
          else connection.close(CLOSE_POLICY);
        } else {
          seat = admit(connection, message);
        }
      },
      onClose() {
        connections.delete(connection);
        seat?.leave();
      },
    });
    connections.add(connection);
  }

  /** Puts the player in the world, or hangs up when the first message does not allow it. */
  function admit(connection: Connection, message: ClientMessage): Seat | null {
    if (message.type !== 'hello') {
      connection.close(CLOSE_POLICY);
    } else if (message.protocol !== PROTOCOL_VERSION || message.content !== CONTENT_VERSION) {
      connection.close(CLOSE_POLICY, 'version_mismatch');
    } else if (!message.tab) {
      connection.close(CLOSE_POLICY);
    } else {
      const replaced = () => connection.close(CLOSE_POLICY, 'session_taken');
      return game.join({ send: connection.send, replaced }, message.tab);
    }
    return null;
  }

  return {
    start() {
      return new Promise((resolve, reject) => {
        http.once('error', reject);
        http.listen(config.port, config.host, () => {
          http.off('error', reject);
          loop.start();
          resolve((http.address() as AddressInfo).port);
        });
      });
    },
    async stop() {
      if (stopping) return;
      stopping = true;
      loop.stop();
      clearInterval(heartbeat);
      report();
      for (const connection of connections) connection.close(CLOSE_GOING_AWAY, 'maintenance');
      await new Promise<void>((resolve) => {
        http.close(() => resolve());
        http.closeAllConnections();
      });
    },
  };
}

function pathOf(request: IncomingMessage): string {
  return (request.url ?? '/').split('?', 1)[0] ?? '/';
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body));
}

function refuseUpgrade(socket: Duplex, status: string): void {
  socket.on('error', () => {});
  // The peer may never close its side, and nothing else tracks this socket: it would outlive the server.
  socket.once('finish', () => socket.destroy());
  socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}
