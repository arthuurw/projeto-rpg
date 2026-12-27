import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { Refusal, runLine, setting, sleep } from './lib.ts';

/** The two lines that say how this machine runs the game, such as `systemctl start rpg`. */
export const stopService = () => runLine(setting('RPG_STOP'));
export const startService = () => runLine(setting('RPG_START'));

/** Whether the game is well, and is this version. */
export async function answersAs(version: string): Promise<boolean> {
  return waitForVersion(version, 1).then(
    () => true,
    () => false,
  );
}

/** Waits for the game to answer as this version. */
export async function waitForVersion(version: string, timeoutMs = 60_000): Promise<void> {
  const url = setting('HEALTH_URL');
  let last = 'no answer';
  for (const deadline = Date.now() + timeoutMs; Date.now() < deadline; await sleep(500)) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(3000) });
      const health = (await response.json()) as { status?: string; version?: string };
      if (response.status === 200 && health.version === version) return;
      last = `${response.status} ${JSON.stringify(health)}`;
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
  }
  throw new Refusal(`${url} did not answer as ${version} in ${timeoutMs / 1000} s; last answer: ${last}`);
}

/** Starts a version by itself, out of the way of the one in operation, and ends it after `use`. */
export async function withServer<T>(
  root: string,
  databaseUrl: string,
  use: (url: string) => Promise<T>,
): Promise<T> {
  // Only what it needs: nothing of the real game, such as who is told of its problems.
  const env = { PATH: process.env.PATH, HOST: '127.0.0.1', PORT: '0', DATABASE_URL: databaseUrl };
  const child = spawn(process.execPath, [join(root, 'apps/server/src/main.ts')], {
    env,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const ended = new Promise<number | null>((resolve) => child.once('exit', resolve));
  try {
    const port = await new Promise<number>((resolve, reject) => {
      child.once('exit', (code) => reject(new Refusal(`the server ended with ${code} before starting`)));
      createInterface({ input: child.stdout }).on('line', (line) => {
        const { event, port: actual } = JSON.parse(line) as { event: string; port?: number };
        if (event === 'server.started') resolve(Number(actual));
      });
    });
    return await use(`http://127.0.0.1:${port}`);
  } finally {
    child.kill('SIGTERM');
    await ended;
  }
}
