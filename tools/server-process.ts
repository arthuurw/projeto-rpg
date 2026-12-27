import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

export type LogLine = { event: string } & Record<string, unknown>;

export interface RunningServer {
  readonly url: string;
  readonly port: number;
  /** Asks the process to finish and returns everything it logged. */
  stop(): Promise<LogLine[]>;
  /** Resolves with the exit code, or `null` when it was killed. */
  readonly exited: Promise<number | null>;
  /** Ends the process on the spot, as a crash would. */
  kill(): Promise<void>;
}

/** Starts the real server in its own process; port 0 lets the system choose. */
export async function startServer({ port = 0, env = {} }: { port?: number; env?: NodeJS.ProcessEnv } = {}) {
  const main = fileURLToPath(new URL('../apps/server/src/main.ts', import.meta.url));
  const child = spawn(process.execPath, [main], {
    env: { ...process.env, ...env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const exited = once(child, 'exit').then(([code]) => code as number | null);
  const lines: LogLine[] = [];
  const actual = await new Promise<number>((resolve, reject) => {
    child.once('exit', (code) => reject(new Error(`server exited with ${code}`)));
    createInterface({ input: child.stdout }).on('line', (text) => {
      const line = JSON.parse(text) as LogLine;
      lines.push(line);
      if (line.event === 'server.started') resolve(Number(line.port));
    });
  });
  const server: RunningServer = {
    url: `http://127.0.0.1:${actual}`,
    port: actual,
    exited,
    async stop() {
      child.kill('SIGTERM');
      await exited;
      return lines;
    },
    async kill() {
      child.kill('SIGKILL');
      await exited;
    },
  };
  return server;
}
