/** The real server with everything it needs to be played: a fresh database and the fake provider. */
import { startFakeProvider } from './fake-provider.ts';
import { type RunningServer, startServer } from './server-process.ts';
import { createTestDatabase } from './test-database.ts';

export interface Game extends Omit<RunningServer, 'exited'> {
  databaseUrl: string;
  /** Stops the server and starts another on the same port and database. */
  restart(env?: NodeJS.ProcessEnv): Promise<void>;
  kill(): Promise<void>;
  /** Stops everything and drops the database. */
  dispose(): Promise<void>;
}

export async function startGame({ port = 0, env = {} }: { port?: number; env?: NodeJS.ProcessEnv } = {}) {
  const database = await createTestDatabase();
  const provider = await startFakeProvider();
  const full = {
    DATABASE_URL: database.url,
    INVITES: '*',
    MAX_CONNECTIONS_PER_ADDRESS: '1000',
    AUTH_REQUESTS_PER_MINUTE: '10000',
    ...provider.env,
    ...env,
  };
  let server = await startServer({ port, env: full });
  const game: Game = {
    url: server.url,
    port: server.port,
    databaseUrl: database.url,
    stop: () => server.stop(),
    kill: () => server.kill(),
    async restart(changes = {}) {
      await server.stop();
      server = await startServer({ port: server.port, env: { ...full, ...changes } });
    },
    async dispose() {
      await server.stop();
      await provider.close();
      await database.drop();
    },
  };
  return game;
}
