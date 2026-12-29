import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import type { Duplex } from 'node:stream';
import { CONTENT_VERSION, worldMap } from '@rpg/content';
import {
  type ClientMessage,
  MAX_CLIENT_MESSAGE_BYTES,
  MAX_SPEECH_LENGTH,
  PROTOCOL_VERSION,
  type ServerMessage,
} from '@rpg/protocol';
import pg from 'pg';
import { type WebSocket, WebSocketServer } from 'ws';
import { Alerts } from './alerts.ts';
import { type Auth, createAuth, sendJson } from './auth.ts';
import { ChatLog, codeOf } from './chat-log.ts';
import type { Config } from './config.ts';
import { CLOSE_GOING_AWAY, CLOSE_POLICY, type Connection, openConnection } from './connection.ts';
import { createStore, type Store } from './db/accounts.ts';
import { audit, closeAbandonedPlaySessions } from './db/characters.ts';
import { connectDatabase, type Database } from './db/database.ts';
import { eraseOldFeedback } from './db/feedback.ts';
import { activeSanctions, eraseOldMessages, type Sanctions, saveReport } from './db/moderation.ts';
import { addToToday, gameNumbers, type Orders, readOrders, type Tally } from './db/operation.ts';
import { Writer } from './db/writer.ts';
import { createFeedback } from './feedback.ts';
import { type Client, createGame, type Game, type Seat } from './game.ts';
import { characterIdOf } from './ids.ts';
import { Keeper } from './keeper.ts';
import { log } from './log.ts';
import { Monitor, type Sample } from './monitor.ts';
import { isAllowedOrigin } from './origin.ts';
import { createPanel } from './panel.ts';
import { backupAge, diskShare, memoryShare } from './resources.ts';
import { cleanText, createLimiter, maskWords } from './speech.ts';
import { sendFile } from './static-files.ts';
import { createTickLoop } from './tick-loop.ts';
import { summarize } from './tick-stats.ts';

type Hello = Extract<ClientMessage, { type: 'hello' }>;

export const TICK_MS = 600;
const STALLED_AFTER_MS = 3000;
const HEARTBEAT_MS = 15_000;
/** How often the database hears that the server is in operation. */
const SEEN_EVERY_MS = 30_000;
const ERASE_EVERY_MS = 6 * 3_600_000;
const AUDIT_EVERY_MS = 24 * 3_600_000;
const RECHECK_MS = 3_600_000;
/** After starting, so that it does not compete with everyone coming back. */
const FIRST_AUDIT_MS = 30_000;
const AUDIT_TIMEOUT_MS = 10 * 60_000;
const TICKS_PER_REPORT = 60_000 / TICK_MS;
/** A write waiting this long means the database is away, whatever the connection says. */
const WRITES_STALLED_AFTER_MS = 10_000;
/** How long a stopping server waits for the database to take what is left. */
const FLUSH_MS = 10_000;

const SECURITY_HEADERS = {
  // The model loader reads embedded textures through `blob:` addresses it creates itself.
  'content-security-policy':
    "default-src 'self'; img-src 'self' blob:; connect-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
  'referrer-policy': 'same-origin',
  'x-content-type-options': 'nosniff',
};

/** A connection and whose login opened it. */
interface Player {
  connection: Connection;
  token: string;
  accountId: string;
  address: string;
  sanctions: Sanctions;
}

export interface GameServer {
  /** Resolves with the port in use. */
  start(): Promise<number>;
  /** Writes everyone down first; `false` when the database did not take it in time. */
  stop(): Promise<boolean>;
}

/** Said aloud and typed by hand, it comes with an accent or a slash at the end. */
function isOpinionPage(pathname: string): boolean {
  return ['/opiniao', '/opiniao/', '/opini%c3%a3o', '/opini%c3%a3o/'].includes(pathname.toLowerCase());
}

export function createGameServer(
  config: Config,
  { onLockStolen = () => {}, lockWaitMs }: { onLockStolen?: () => void; lockWaitMs?: number } = {},
): GameServer {
  const players = new Set<Player>();
  /** Open connections, and upgrades still being checked, by address. */
  const openByAddress = new Map<string, number>();
  /** By account, the newest request still loading: an older one that finishes later gives up. */
  const loading = new Map<string, { tab: string; resume: boolean }>();
  let database: Database;
  let store: Store;
  let writer: Writer;
  let keeper: Keeper;
  const maySpeak = createLimiter(5, 10_000);
  const mayReport = createLimiter(5, 600_000);
  let chatLog: ChatLog;
  let eraser: NodeJS.Timeout | undefined;
  let auditor: NodeJS.Timeout | undefined;
  let panel: Server | undefined;
  const since = new Date();
  const monitor = new Monitor();
  const alerts = new Alerts(config.alertWebhook);
  let sample: Sample | null = null;
  let missedBefore = 0;
  let audited: Sample['audit'] = null;
  /** Not written down yet, for the numbers of the day. */
  let tallies: Tally[] = [];
  let orders: Orders = { off: new Set(), maintenanceAt: null };
  /** Accounts that were playing when the entrance closed: a connection that drops does not leave them out. */
  let insiders: ReadonlySet<string> = new Set();
  /** Character of each account that has played since the server started. */
  const characterOf = new Map<string, string>();
  let game: Game;
  let auth: Auth;
  let feedback: ReturnType<typeof createFeedback>;
  let publicUrl = config.publicUrl ?? '';
  let durations: number[] = [];
  let stopping = false;
  let ending: Promise<boolean> | undefined;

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
    const summary = summarize(durations);
    log('info', 'tick.stats', { players: game.playerCount, missed: loop.missed, ...summary });
    durations = [];
    void measure(summary.p95Ms).catch((error: unknown) => {
      log('error', 'measure.failed', { message: String(error) });
    });
  }

  /** What the last minute was like, for whoever runs the game. */
  async function measure(tickP95Ms: number): Promise<void> {
    const missedTicks = loop.missed - missedBefore;
    missedBefore = loop.missed;
    sample = {
      tickP95Ms,
      missedTicks,
      writeWaitMs: writer.waitMs,
      writeFailures: keeper.takeFailures(),
      players: game.playerCount,
      memory: memoryShare(),
      disk: await diskShare(),
      backupAgeMs: await backupAge(config.backupDir),
      audit: audited,
    };
    for (const alert of monitor.check(sample, Date.now())) alerts.send(alert);
    await writeNumbers();
  }

  async function writeNumbers(): Promise<void> {
    const writing = [...tallies, ...game.takeTallies()];
    tallies = [];
    try {
      await addToToday(database, config.timeZone, writing, game.playerCount);
    } catch (error) {
      // For the next minute.
      tallies.push(...writing);
      log('error', 'numbers.not_written', { code: codeOf(error) });
    }
  }

  /** On a connection of its own: it reads everything there is, and may take minutes. */
  async function auditLedger(): Promise<void> {
    const client = new pg.Client({
      connectionString: config.databaseUrl,
      application_name: 'rpg-audit',
      statement_timeout: AUDIT_TIMEOUT_MS,
    });
    client.on('error', () => {});
    try {
      await client.connect();
      const differences = await audit(client);
      const items = differences.reduce((sum, { held, recorded }) => sum + Math.abs(held - recorded), 0);
      audited = { lines: differences.length, items };
      log(differences.length === 0 ? 'info' : 'error', 'ledger.audited', audited);
    } catch (error) {
      log('error', 'ledger.not_audited', { code: codeOf(error) });
    } finally {
      await client.end().catch(() => {});
    }
  }

  async function followOrders(): Promise<void> {
    const { maintenanceAt, off } = orders;
    orders = await readOrders(database);
    if (orders.off.has('entrance') && !off.has('entrance')) {
      insiders = new Set([...players].map(({ accountId }) => accountId));
    }
    if (orders.maintenanceAt === maintenanceAt) return;
    log('info', 'maintenance.planned', { at: orders.maintenanceAt });
    for (const { connection } of players) {
      connection.send(maintenanceNews());
    }
  }

  /** As time left: the clock of whoever is told may be wrong. */
  function maintenanceNews(): ServerMessage {
    const { maintenanceAt } = orders;
    return {
      type: 'maintenance',
      inMs: maintenanceAt === null ? null : Math.max(0, maintenanceAt - Date.now()),
    };
  }

  let heartbeat: NodeJS.Timeout | undefined;
  let seen: NodeJS.Timeout | undefined;

  /**
   * Finds connections whose other end vanished without closing, which TCP alone can take minutes to
   * notice, and those whose login expired or was erased.
   */
  function checkConnections(): void {
    // Without the database everything stays as it was.
    followOrders().catch(() => {});
    activeSanctions(
      database,
      [...players].map(({ accountId }) => accountId),
    ).then(
      (found) => {
        for (const player of players) {
          player.sanctions = found.get(player.accountId) ?? {};
          const { ban } = player.sanctions;
          if (ban !== undefined) player.connection.close(CLOSE_POLICY, 'banned', ban);
        }
      },
      () => {},
    );
    for (const { connection, token } of players) {
      connection.checkHealth();
      store.account(token).then(
        (accountId) => {
          if (!accountId) connection.close(CLOSE_POLICY, 'signed_out');
        },
        // Without the database whoever is playing goes on.
        () => {},
      );
    }
  }

  async function handleRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) response.setHeader(name, value);
    const url = new URL(request.url ?? '/', 'http://server');
    if (await auth.handle(request, response, url).catch((error: unknown) => unavailable(response, error))) {
      return;
    }
    if (await feedback(request, response, url.pathname)) return;
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.setHeader('allow', 'GET, HEAD');
      return sendJson(response, 405, { error: 'method_not_allowed' });
    }
    const pathname = pathOf(request);
    if (pathname === '/health') {
      const ok = loop.sinceLastTick() <= STALLED_AFTER_MS && canWrite() && (await database.answers());
      response.setHeader('cache-control', 'no-store');
      return sendJson(response, ok ? 200 : 503, {
        status: ok ? 'ok' : 'stalled',
        tick: loop.tick,
        version: config.version,
      });
    }
    const file = isOpinionPage(pathname) ? '/opiniao.html' : pathname;
    const sent = await sendFile(config.staticDir, file, response, request.method === 'HEAD');
    if (!sent) sendJson(response, 404, { error: 'not_found' });
  }

  function canWrite(): boolean {
    return writer.connected && writer.waitMs < WRITES_STALLED_AFTER_MS;
  }

  /** Login and character requests depend on the database; its absence is not a bug. */
  function unavailable(response: ServerResponse, error: unknown): true {
    log('error', 'http.unavailable', { message: String(error) });
    if (response.headersSent) response.destroy();
    else sendJson(response, 503, { error: 'unavailable' });
    return true;
  }

  http.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    upgrade(request, socket, head).catch((error: unknown) => {
      log('error', 'ws.upgrade_failed', { message: String(error) });
      refuseUpgrade(socket, '503 Service Unavailable');
    });
  });

  async function upgrade(request: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
    socket.on('error', () => {});
    if (stopping) return refuseUpgrade(socket, '503 Service Unavailable');
    if (!isAllowedOrigin(request.headers.origin, request.headers.host, config.allowedOrigins)) {
      return refuseUpgrade(socket, '403 Forbidden');
    }
    const address = auth.addressOf(request);
    const open = openByAddress.get(address) ?? 0;
    if (open >= config.maxConnectionsPerAddress) return refuseUpgrade(socket, '429 Too Many Requests');
    openByAddress.set(address, open + 1);
    socket.once('close', () => {
      const left = (openByAddress.get(address) ?? 1) - 1;
      if (left > 0) openByAddress.set(address, left);
      else openByAddress.delete(address);
    });
    const token = auth.token(request);
    const accountId = token ? await store.account(token) : null;
    if (!token || !accountId) return refuseUpgrade(socket, '401 Unauthorized');
    const sanctions = (await activeSanctions(database, [accountId])).get(accountId) ?? {};
    sockets.handleUpgrade(request, socket, head, (webSocket) =>
      accept(webSocket, request.socket, { token, accountId, address, sanctions }),
    );
  }

  function accept(socket: WebSocket, tcp: Socket, login: Omit<Player, 'connection'>): void {
    let seat: Seat | null = null;
    let arriving = false;
    let closed = false;
    const connection = openConnection(socket, () => tcp.bytesRead, {
      onMessage(message) {
        if (seat) {
          if (message.type === 'intent') seat.submit(message);
          else if (message.type === 'say') say(player, seat, message.text);
          else if (message.type === 'report') void takeReport(player, message);
          else connection.close(CLOSE_POLICY);
        } else if (arriving) {
          // Orders given before the world is on screen are dropped; a second `hello` is not a mistake a page makes.
          if (message.type === 'hello') connection.close(CLOSE_POLICY);
        } else if (greets(connection, message)) {
          arriving = true;
          enter(connection, login.accountId, message, () => closed).then(
            (taken) => {
              seat = taken;
              if (taken && orders.maintenanceAt !== null) {
                connection.send(maintenanceNews());
              }
            },
            (error: unknown) => {
              log('error', 'ws.enter_failed', { message: String(error) });
              connection.close(CLOSE_GOING_AWAY, 'maintenance');
            },
          );
        }
      },
      onClose() {
        closed = true;
        players.delete(player);
        seat?.leave();
      },
    });
    const player: Player = { connection, ...login };
    const { ban } = login.sanctions;
    if (ban !== undefined) connection.close(CLOSE_POLICY, 'banned', ban);
    else players.add(player);
  }

  function say(player: Player, seat: Seat, raw: string): void {
    const { connection, accountId, sanctions } = player;
    const text = cleanText(raw);
    if (text === '' || text.length > MAX_SPEECH_LENGTH) return;
    const { mute } = sanctions;
    const reason = isInForce(mute)
      ? 'muted'
      : !chatLog.keepsUp
        ? 'chat_down'
        : !maySpeak(accountId, performance.now())
          ? 'too_fast'
          : null;
    if (reason) {
      connection.send({
        type: 'rejected',
        seq: 0,
        reason,
        ...(reason === 'muted' && mute !== undefined && { until: mute }),
      });
      return;
    }
    const place = seat.say(maskWords(text));
    const characterId = characterOf.get(accountId);
    // Kept as it was written, which is what a report has to show.
    if (place && characterId) chatLog.add({ characterId, ...place, text, at: new Date() });
  }

  async function takeReport(
    { connection, accountId }: Player,
    { target, reason }: Extract<ClientMessage, { type: 'report' }>,
  ): Promise<void> {
    const outcome = await writeReport(accountId, target, reason);
    connection.send({ type: 'rejected', seq: 0, reason: outcome });
  }

  async function writeReport(accountId: string, target: string, reason: string) {
    const reporterId = characterOf.get(accountId);
    const targetId = /^p\d{1,18}$/.test(target) ? characterIdOf(target) : null;
    if (!reporterId || !targetId || targetId === reporterId) return 'not_there';
    if (!mayReport(accountId, performance.now())) return 'too_fast';
    try {
      if (!(await saveReport(database, { reporterId, targetId, reason }))) return 'not_there';
    } catch (error) {
      log('error', 'report.not_stored', { code: codeOf(error) });
      return 'not_saved';
    }
    log('info', 'player.reported', { reporter: reporterId, target: targetId, reason });
    return 'reported';
  }

  function eraseOld(): void {
    eraseOldFeedback(database).then(
      (erased) => log('info', 'feedback.erased', { answers: erased }),
      (error: unknown) => log('error', 'feedback.not_erased', { code: codeOf(error) }),
    );
    eraseOldMessages(database).then(
      (erased) => log('info', 'chat.erased', { messages: erased }),
      (error: unknown) => log('error', 'chat.not_erased', { code: codeOf(error) }),
    );
  }

  /** Whether the first message allows going on; hangs up otherwise. */
  function greets(connection: Connection, message: ClientMessage): message is Hello & { tab: string } {
    if (message.type !== 'hello') {
      connection.close(CLOSE_POLICY);
    } else if (message.protocol !== PROTOCOL_VERSION || message.content !== CONTENT_VERSION) {
      connection.close(CLOSE_POLICY, 'version_mismatch');
    } else if (!message.tab) {
      connection.close(CLOSE_POLICY);
    } else return true;
    return false;
  }

  /** Loads the account's character and puts it in the world, unless something got in the way meanwhile. */
  async function enter(
    connection: Connection,
    accountId: string,
    { tab, resume = false }: Hello & { tab: string },
    gone: () => boolean,
  ): Promise<Seat | null> {
    const taken = () => connection.close(CLOSE_POLICY, 'session_taken');
    const other = loading.get(accountId);
    // A page that is only reconnecting does not get ahead of another one that is still on its way in.
    if (resume && other && !other.resume && other.tab !== tab) {
      taken();
      return null;
    }
    const request = { tab, resume };
    loading.set(accountId, request);
    try {
      const known = characterOf.get(accountId);
      // Someone still in the world, or whose exit is still being written, is newer here than there.
      const remembered = known ? game.departed(known) : null;
      const isPresent = known !== undefined && game.isPresent(known);
      if (!isPresent && orders.off.has('entrance') && !insiders.has(accountId)) {
        connection.close(CLOSE_POLICY, 'closed');
        return null;
      }
      // Nobody enters while this process cannot write down what they do.
      if (!isPresent && !remembered && !canWrite()) throw new Error('the database is not available');
      const character = isPresent || remembered ? null : await keeper.load(accountId);
      if (gone()) return null;
      const characterId = known ?? character?.id;
      if (!characterId) {
        connection.close(CLOSE_POLICY, 'no_character');
        return null;
      }
      characterOf.set(accountId, characterId);
      const holder = game.holder(characterId);
      // Nor does it take the character from the page now holding it.
      if (loading.get(accountId) !== request || (resume && holder !== null && holder !== tab)) {
        taken();
        return null;
      }
      const client: Client = {
        send: connection.send,
        replaced: taken,
        expelled: () => connection.close(CLOSE_GOING_AWAY, 'maintenance'),
      };
      const present = game.takeOver(client, characterId, tab);
      if (present) return present;
      const newest = game.departed(characterId) ?? (character && { ...character, characterId });
      if (!newest) throw new Error(`character ${characterId} left while it was being taken over`);
      return game.join(client, { ...newest, playSession: randomUUID() }, tab);
    } finally {
      if (loading.get(accountId) === request) loading.delete(accountId);
    }
  }

  return {
    async start() {
      writer = await Writer.open({
        connectionString: config.databaseUrl,
        onLost(reason) {
          log('error', 'db.lost', { message: reason });
          onLockStolen();
        },
        ...(lockWaitMs !== undefined && { lockWaitMs }),
      });
      await writer.enqueue(closeAbandonedPlaySessions);
      database = connectDatabase(config.databaseUrl);
      store = createStore(database);
      chatLog = new ChatLog(database);
      keeper = new Keeper(writer, config.version);
      const graves = await keeper.resumeGraves();
      seen = setInterval(() => void keeper.markSeen(), SEEN_EVERY_MS);
      seen.unref();
      orders = await readOrders(database);
      game = createGame({
        map: worldMap,
        tickMs: TICK_MS,
        random: Math.random,
        recorder: keeper,
        tradesOff: () => orders.off.has('trades'),
        marketOff: () => orders.off.has('market'),
        entranceClosed: () => orders.off.has('entrance'),
        graves,
      });
      auth = createAuth({
        config,
        store,
        publicUrl: () => publicUrl,
        createCharacter: (accountId, name, appearance) => keeper.create(accountId, name, appearance),
        onSignedOut(token) {
          for (const player of players) {
            if (player.token === token) player.connection.close(CLOSE_POLICY, 'signed_out');
          }
        },
      });
      feedback = createFeedback({ config, auth, store, database });
      const port = await new Promise<number>((resolve, reject) => {
        http.once('error', reject);
        http.listen(config.port, config.host, () => {
          http.off('error', reject);
          resolve((http.address() as AddressInfo).port);
        });
      });
      publicUrl ||= `http://127.0.0.1:${port}`;
      loop.start();
      auditor = setTimeout(function again() {
        void auditLedger().then(() => {
          if (stopping) return;
          // Sooner when something is wrong, to know when it no longer is.
          auditor = setTimeout(again, audited?.lines ? RECHECK_MS : AUDIT_EVERY_MS);
          auditor.unref();
        });
      }, FIRST_AUDIT_MS);
      auditor.unref();
      if (config.opsPort !== null) await openPanel(config.opsPort);
      eraseOld();
      eraser = setInterval(eraseOld, ERASE_EVERY_MS);
      eraser.unref();
      heartbeat = setInterval(checkConnections, HEARTBEAT_MS);
      heartbeat.unref();
      return port;
    },
    stop() {
      ending ??= stop();
      return ending;
    },
  };

  async function openPanel(port: number): Promise<void> {
    const state = () => ({
      version: config.version,
      since,
      tick: loop.tick,
      connections: players.size,
      sample,
      off: [...orders.off],
    });
    const created = createPanel(state, () => gameNumbers(database, config.timeZone));
    panel = created;
    await new Promise<void>((resolve, reject) => {
      created.once('error', reject);
      created.listen(port, '127.0.0.1', resolve);
    });
  }

  async function stop(): Promise<boolean> {
    stopping = true;
    loop.stop();
    clearInterval(heartbeat);
    clearInterval(seen);
    clearInterval(eraser);
    clearTimeout(auditor);
    panel?.close();
    panel?.closeAllConnections();
    report();
    // Hanging up makes each character leave, and leaving writes it down.
    for (const { connection } of players) connection.close(CLOSE_GOING_AWAY, 'maintenance');
    await new Promise<void>((resolve) => {
      http.close(() => resolve());
      http.closeAllConnections();
    });
    let timer: NodeJS.Timeout | undefined;
    const tooLong = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, FLUSH_MS);
    });
    // Without the database there is nothing to wait for: the next start counts from the last time it was seen.
    const farewell = async () => {
      await game.drained();
      if (!writer.connected) return;
      await writeNumbers();
      if (game.lostSomething) await keeper.markSeen();
      else await keeper.markStopped();
    };
    await Promise.race([farewell(), tooLong]);
    clearTimeout(timer);
    // Nothing is left to write unless it took too long already.
    const written = await writer.close(0);
    await Promise.race([chatLog.close(), new Promise((resolve) => setTimeout(resolve, 1000))]);
    if (!written) log('error', 'save.lost_on_stop');
    await database.close();
    return written;
  }
}

/** `undefined` for no sanction, `null` for one with no end. */
function isInForce(until: number | null | undefined): boolean {
  return until === null || (until !== undefined && until > Date.now());
}

function pathOf(request: IncomingMessage): string {
  return (request.url ?? '/').split('?', 1)[0] ?? '/';
}

function refuseUpgrade(socket: Duplex, status: string): void {
  socket.on('error', () => {});
  // The peer may never close its side, and nothing else tracks this socket: it would outlive the server.
  socket.once('finish', () => socket.destroy());
  socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}
