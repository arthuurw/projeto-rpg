/** Stands in for `systemd` in the tests: starts and stops whatever `$RPG_HOME/current` points at. */
import { spawn } from 'node:child_process';
import { openSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const home = process.env.RPG_HOME ?? '';
const pidFile = join(home, 'pid');
const running = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

if (process.argv[2] === 'start') {
  const log = openSync(join(home, 'log'), 'a');
  const child = spawn(process.execPath, [join(home, 'current/apps/server/src/main.ts')], {
    detached: true,
    stdio: ['ignore', log, log],
  });
  writeFileSync(pidFile, String(child.pid));
  child.unref();
} else {
  let pid = 0;
  try {
    pid = Number(readFileSync(pidFile, 'utf8'));
  } catch {}
  if (pid && running(pid)) process.kill(pid, process.argv[2] === 'kill' ? 'SIGKILL' : 'SIGTERM');
  while (pid && running(pid)) await new Promise((resolve) => setTimeout(resolve, 50));
}
