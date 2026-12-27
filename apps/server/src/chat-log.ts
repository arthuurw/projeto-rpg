import type { Database } from './db/database.ts';
import { type SpokenMessage, saveMessage } from './db/moderation.ts';
import { log } from './log.ts';

const RETRY_MS = 1000;
/** SQLSTATE classes about what was sent, not about the state of the database. */
const REFUSED = /^(22|23)/;
/** Past this nothing else is heard: what cannot be kept could not be looked into either. */
const MOST_WAITING_MS = 10_000;

/** Writes down what is said, in order, waiting for a database that is away. */
export class ChatLog {
  private readonly database: Pick<Database, 'query'>;
  private readonly queue: Array<{ message: SpokenMessage; since: number }> = [];
  private running: Promise<void> | null = null;
  private closed = false;

  constructor(database: Pick<Database, 'query'>) {
    this.database = database;
  }

  /** False while what was said before is waiting for too long. */
  get keepsUp(): boolean {
    const [oldest] = this.queue;
    return !oldest || performance.now() - oldest.since < MOST_WAITING_MS;
  }

  add(message: SpokenMessage): void {
    this.queue.push({ message, since: performance.now() });
    this.running ??= this.drain().finally(() => {
      this.running = null;
    });
  }

  /** Waits for what is queued; gives up on whatever fails from now on. */
  async close(): Promise<void> {
    this.closed = true;
    await this.running;
  }

  private async drain(): Promise<void> {
    for (let next = this.queue[0]; next; next = this.queue[0]) {
      try {
        await saveMessage(this.database, next.message);
        this.queue.shift();
      } catch (error) {
        // Never the error itself: the database may quote what it was given.
        const code = codeOf(error);
        log('error', 'chat.not_stored', { waiting: this.queue.length, code });
        // It will never be taken, and must not silence everyone else.
        if (REFUSED.test(code)) {
          this.queue.shift();
          continue;
        }
        if (this.closed) return;
        await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
      }
    }
  }
}

export function codeOf(error: unknown): string {
  return String((error as { code?: unknown } | null)?.code ?? 'unknown');
}
