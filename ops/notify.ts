/**
 * Run by systemd each time the game ends (`ExecStopPost`): tells when nobody asked it to.
 *
 * ALERT_WEBHOOK_URL; SERVICE_RESULT and EXIT_STATUS come from systemd, and RUNTIME_DIRECTORY too: there it
 * keeps when it last told, so that a game that cannot start does not fill the channel.
 */
import { stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { post } from '../apps/server/src/alerts.ts';
import { isMain, main, say } from './lib.ts';

const QUIET_MS = 10 * 60_000;

export async function notifyEnd(): Promise<void> {
  const { ALERT_WEBHOOK_URL, SERVICE_RESULT = 'unknown', EXIT_STATUS = '?', RUNTIME_DIRECTORY } = process.env;
  if (SERVICE_RESULT === 'success') return;
  say(`the game ended by itself: ${SERVICE_RESULT}, ${EXIT_STATUS}`);
  if (!ALERT_WEBHOOK_URL) return;
  const told = join(RUNTIME_DIRECTORY ?? '/tmp', 'told');
  const last = await stat(told).then(
    ({ mtimeMs }) => mtimeMs,
    () => 0,
  );
  if (Date.now() - last < QUIET_MS) return;
  const unsent = await post(
    ALERT_WEBHOOK_URL,
    `**[CRÍTICA] queda**: o jogo terminou sozinho (${SERVICE_RESULT}, ${EXIT_STATUS}) e está sendo reiniciado`,
  );
  if (unsent === null) await writeFile(told, '');
}

if (isMain(import.meta.url)) await main(notifyEnd);
