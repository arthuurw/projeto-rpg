/**
 * Fills the world with bots and says whether the server stayed within the targets of the TDD, section 11.
 *
 *   npm run load -- --bots 100 --seconds 60 [--port 3000] [--crowd]
 *
 * `--crowd` keeps everyone in the plaza, the worst case for sight and for drawing.
 */
import { parseArgs } from 'node:util';
import { worldMap } from '@rpg/content';
import { percentile } from '../../apps/server/src/tick-stats.ts';
import { startGame } from '../game-server.ts';
import { startBot } from './bot.ts';

const { values } = parseArgs({
  options: {
    bots: { type: 'string', default: '100' },
    seconds: { type: 'string', default: '60' },
    port: { type: 'string', default: '0' },
    crowd: { type: 'boolean', default: false },
  },
});
const count = positive('bots', values.bots);
const seconds = positive('seconds', values.seconds);

function positive(name: string, text: string): number {
  const value = Number(text);
  if (!Number.isInteger(value) || value < 1)
    throw new Error(`--${name} takes a positive whole number, not ${text}`);
  return value;
}

const reach = values.crowd ? 7 : 40;
// Needs a PostgreSQL where it may create a database; see `TEST_DATABASE_URL` in the README.
const server = await startGame({ port: Number(values.port) });
console.log(`${count} bots for ${seconds} s; watch at ${server.url}/?debug`);
const bots = await Promise.all(
  Array.from({ length: count }, () => startBot(server.url, worldMap.spawn, reach)),
);
await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
const reports = bots.map((bot) => bot.stop());
const windows = (await server.stop()).filter(({ event }) => event === 'tick.stats');
await server.dispose();

const worst = (field: string) => Math.max(...windows.map((line) => Number(line[field])));
const delays = reports.flatMap((report) => report.delays).sort((a, b) => a - b);
const bytes = reports.reduce((sum, report) => sum + report.bytes, 0);
const dropped = reports.filter((report) => report.dropped).length;
const limitMs = count <= 50 ? 100 : 200;
const checks: Array<[name: string, value: number, limit: number, unit: string]> = [
  ['tick p95 (worst minute)', worst('p95Ms'), limitMs, 'ms'],
  ['intent to confirmation p95', Math.round(percentile(delays, 0.95)), 1000, 'ms'],
  ['ticks missed', worst('missed'), 0, ''],
  ['bots dropped', dropped, 0, ''],
];

console.log(`tick p50 ${worst('p50Ms')} ms, max ${worst('maxMs')} ms`);
console.log(
  `confirmation p50 ${Math.round(percentile(delays, 0.5))} ms, max ${Math.round(delays.at(-1) ?? 0)} ms`,
);
console.log(`traffic ${(bytes / count / seconds / 1024).toFixed(2)} KiB/s per player`);
let failed = delays.length === 0 || windows.length === 0;
for (const [name, value, limit, unit] of checks) {
  const ok = value <= limit;
  failed ||= !ok;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${value} ${unit} (limit ${limit})`);
}
process.exit(failed ? 1 : 0);
