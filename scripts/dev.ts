/** Runs the server and the page together, reloading both on change. */
import { type ChildProcess, spawn } from 'node:child_process';

const commands = [
  ['node', '--watch', 'apps/server/src/main.ts'],
  ['npm', 'exec', '-w', '@rpg/client', '--', 'vite'],
] as const;

const children: ChildProcess[] = commands.map(([command, ...args]) =>
  spawn(command, args, { stdio: 'inherit', shell: process.platform === 'win32' }),
);

let stopping = false;
function stop(code: number): void {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill('SIGTERM');
}

for (const child of children) child.once('exit', (code) => stop(code ?? 1));
process.once('SIGINT', () => stop(0));
process.once('SIGTERM', () => stop(0));
