/** Runs the server and the page together, reloading both on change. */
import { type ChildProcess, spawn } from 'node:child_process';
import { startFakeProvider } from '../tools/fake-provider.ts';

// Real credentials, when set, replace the fake provider.
const provider =
  process.env.GITHUB_CLIENT_ID || process.env.DISCORD_CLIENT_ID ? null : await startFakeProvider();
const env = {
  DATABASE_URL: 'postgres://postgres:postgres@127.0.0.1:5432/postgres',
  PUBLIC_URL: 'http://localhost:5173',
  INVITES: '*',
  ...provider?.env,
  ...process.env,
};

const commands = [
  ['node', '--watch', 'apps/server/src/main.ts'],
  ['npm', 'exec', '-w', '@rpg/client', '--', 'vite'],
] as const;

const children: ChildProcess[] = commands.map(([command, ...args]) =>
  spawn(command, args, { env, stdio: 'inherit', shell: process.platform === 'win32' }),
);

let stopping = false;
function stop(code: number): void {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill('SIGTERM');
  void provider?.close();
}

for (const child of children) child.once('exit', (code) => stop(code ?? 1));
process.once('SIGINT', () => stop(0));
process.once('SIGTERM', () => stop(0));
