import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import {
  type ClosingReason,
  encode,
  MAX_CLIENT_MESSAGE_BYTES,
  PROTOCOL_VERSION,
  parseClientMessage,
  type ServerMessage,
} from '@rpg/protocol';
import { type WebSocket, WebSocketServer } from 'ws';
import type { Config } from './config.ts';
import { log } from './log.ts';
import { isAllowedOrigin } from './origin.ts';
import { sendFile } from './static-files.ts';
import { createTickLoop } from './tick-loop.ts';

export const TICK_MS = 600;
const HELLO_TIMEOUT_MS = 5000;
const STALLED_AFTER_MS = 3000;
const HEARTBEAT_MS = 15_000;
const CLOSE_GRACE_MS = 2000;
/** A client this far behind is not reading; keeping it would only grow memory. */
const MAX_BUFFERED_BYTES = 1024 * 1024;

const CLOSE_GOING_AWAY = 1001;
const CLOSE_POLICY = 1008;

const SECURITY_HEADERS = {
  'content-security-policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
  'referrer-policy': 'same-origin',
  'x-content-type-options': 'nosniff',
};

export interface GameServer {
  /** Resolves with the port in use. */
  start(): Promise<number>;
  stop(): Promise<void>;
}

export function createGameServer(config: Config): GameServer {
  const players = new Set<WebSocket>();
  const alive = new WeakSet<WebSocket>();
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
      for (const socket of players) send(socket, { type: 'tick', tick });
    },
  });

  /** Drops connections whose other end vanished without closing, which TCP alone can take minutes to notice. */
  const heartbeat = setInterval(() => {
    for (const socket of sockets.clients) {
      if (!alive.has(socket)) {
        socket.terminate();
        continue;
      }
      alive.delete(socket);
      socket.ping();
    }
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
    sockets.handleUpgrade(request, socket, head, accept);
  });

  function accept(socket: WebSocket): void {
    alive.add(socket);
    socket.on('pong', () => alive.add(socket));
    // `ws` closes the socket by itself after an error, such as 1009 for a message over the limit.
    socket.on('error', (error) => log('warn', 'ws.error', { message: error.message }));

    const helloTimer = setTimeout(() => socket.close(CLOSE_POLICY), HELLO_TIMEOUT_MS);
    socket.on('close', () => {
      clearTimeout(helloTimer);
      players.delete(socket);
    });
    socket.once('message', (data, isBinary) => {
      clearTimeout(helloTimer);
      const message = isBinary ? null : parseClientMessage(data.toString());
      if (!message) return socket.close(CLOSE_POLICY);
      if (message.protocol !== PROTOCOL_VERSION) return dismiss(socket, 'version_mismatch', CLOSE_POLICY);
      send(socket, { type: 'welcome', tick: loop.tick, tickMs: TICK_MS });
      players.add(socket);
    });
  }

  function send(socket: WebSocket, message: ServerMessage): void {
    if (socket.readyState !== socket.OPEN) return;
    if (socket.bufferedAmount > MAX_BUFFERED_BYTES) socket.terminate();
    else socket.send(encode(message));
  }

  function dismiss(socket: WebSocket, reason: ClosingReason, code: number): void {
    send(socket, { type: 'closing', reason });
    socket.close(code);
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
      for (const socket of sockets.clients) dismiss(socket, 'maintenance', CLOSE_GOING_AWAY);
      const kill = setTimeout(() => {
        for (const socket of sockets.clients) socket.terminate();
        http.closeAllConnections();
      }, CLOSE_GRACE_MS);
      await new Promise<void>((resolve) => {
        http.close(() => resolve());
        http.closeIdleConnections();
      });
      clearTimeout(kill);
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
