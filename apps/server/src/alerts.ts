import { log } from './log.ts';
import type { Alert } from './monitor.ts';

const RETRY_MS = 30_000;
const MOST_WAITING = 50;
const NAMES = { critical: 'CRÍTICA', high: 'ALTA', medium: 'MÉDIA' };

/** Tells whoever runs the game, through a Discord webhook. The game never waits for it. */
export class Alerts {
  private readonly webhook: string | null;
  private readonly queue: string[] = [];
  private sending = false;

  constructor(webhook: string | null) {
    this.webhook = webhook;
  }

  send({ id, severity, message }: Alert): void {
    log(severity === 'medium' ? 'warn' : 'error', 'alert', { id, severity, message });
    if (!this.webhook) return;
    this.queue.push(`**[${NAMES[severity]}] ${id}**: ${message}`);
    if (this.queue.length > MOST_WAITING) this.queue.shift();
    void this.drain(this.webhook);
  }

  private async drain(webhook: string): Promise<void> {
    if (this.sending) return;
    this.sending = true;
    for (let [next] = this.queue; next !== undefined; [next] = this.queue) {
      const waitMs = await post(webhook, next);
      if (waitMs === null) this.queue.shift();
      else await new Promise((resolve) => setTimeout(resolve, waitMs).unref());
    }
    this.sending = false;
  }
}

/** Returns how long to wait before trying again, or `null` when there is nothing more to do about it. */
export async function post(webhook: string, content: string): Promise<number | null> {
  try {
    const response = await fetch(webhook, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      // Nothing it says can call anyone's attention by itself.
      body: JSON.stringify({ content: content.slice(0, 2000), allowed_mentions: { parse: [] } }),
      signal: AbortSignal.timeout(10_000),
    });
    if (response.ok) return null;
    log('error', 'alert.not_sent', { status: response.status });
    if (response.status === 429)
      return Math.min(600, Number(response.headers.get('retry-after')) || 30) * 1000;
    // The address is wrong or no longer exists: trying again would not help.
    return response.status < 500 ? null : RETRY_MS;
  } catch {
    // Not the error itself: it could quote the address, which is a secret.
    log('error', 'alert.not_sent', { status: 0 });
    return RETRY_MS;
  }
}
