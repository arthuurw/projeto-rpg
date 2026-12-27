/** A real server over a fresh database and the fake provider, and the pieces to play on it. */
import { randomBytes, randomUUID } from 'node:crypto';
import { CONTENT_VERSION } from '@rpg/content';
import {
  type ClientMessage,
  encode,
  PROTOCOL_VERSION,
  parseServerMessage,
  type ServerMessage,
} from '@rpg/protocol';
import { expect, vi } from 'vitest';
import { WebSocket } from 'ws';
import { type FakeProvider, startFakeProvider } from '../../../tools/fake-provider.ts';
import { type Account, createCharacter, logIn } from '../../../tools/player.ts';
import { createTestDatabase, type TestDatabase } from '../../../tools/test-database.ts';
import { readConfig } from '../src/config.ts';
import { createGameServer, type GameServer } from '../src/server.ts';

export interface World {
  server: GameServer;
  port: number;
  url: string;
  database: TestDatabase;
  provider: FakeProvider;
  env: NodeJS.ProcessEnv;
  /** Stops the server and starts another over the same database. */
  restart(changes?: NodeJS.ProcessEnv): Promise<void>;
  dispose(): Promise<void>;
}

export async function startWorld(changes: NodeJS.ProcessEnv = {}): Promise<World> {
  const database = await createTestDatabase();
  const provider = await startFakeProvider();
  const env: NodeJS.ProcessEnv = {
    PORT: '0',
    DATABASE_URL: database.url,
    INVITES: '*',
    MAX_CONNECTIONS_PER_ADDRESS: '1000',
    AUTH_REQUESTS_PER_MINUTE: '10000',
    ...provider.env,
    ...changes,
  };
  async function start(using: NodeJS.ProcessEnv) {
    world.server = createGameServer(readConfig(using));
    world.port = await world.server.start();
    world.url = `http://127.0.0.1:${world.port}`;
  }
  const world: World = {
    server: undefined as unknown as GameServer,
    port: 0,
    url: '',
    database,
    provider,
    env,
    async restart(more = {}) {
      await world.server.stop();
      await start({ ...env, ...more });
    },
    async dispose() {
      await world.server.stop();
      await provider.close();
      await database.drop();
    },
  };
  await start(env);
  return world;
}

/** Logs a new person in and creates their character. */
export async function newPlayer(url: string, name = `P ${randomBytes(5).toString('hex')}`): Promise<Account> {
  const account = await logIn(url);
  const response = await createCharacter(url, account, name);
  expect(response.status).toBe(201);
  return account;
}

export function hello(changes: Partial<Extract<ClientMessage, { type: 'hello' }>> = {}): string {
  return encode({
    type: 'hello',
    protocol: PROTOCOL_VERSION,
    content: CONTENT_VERSION,
    tab: randomUUID(),
    ...changes,
  });
}

export function open(url: string, cookie: string, origin: string | undefined = url) {
  const socket = new WebSocket(`${url.replace('http', 'ws')}/ws`, {
    ...(origin === undefined ? {} : { origin }),
    headers: { cookie },
  });
  const messages: ServerMessage[] = [];
  socket.on('message', (data) => {
    const message = parseServerMessage(data.toString());
    if (!message) throw new Error(`message outside the protocol: ${data}`);
    messages.push(message);
  });
  const opened = new Promise<void>((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  const closed = new Promise<number>((resolve) => socket.once('close', resolve));
  return { socket, messages, opened, closed };
}

export async function play(url: string, account: Account, changes: Parameters<typeof hello>[0] = {}) {
  const client = open(url, account.cookie);
  await client.opened;
  client.socket.send(hello(changes));
  await vi.waitFor(() => expect(client.messages[0]?.type).toBe('welcome'), { timeout: 3000 });
  return client;
}
