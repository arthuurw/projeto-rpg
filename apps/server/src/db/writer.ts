import pg from 'pg';
import { log } from '../log.ts';
import { migrate } from './migrate.ts';

/** Identifies this game's lock among any others in the same database server. */
export const LOCK_KEY = 0x72_70_67;
const LOCK_WAIT_MS = 30_000;
const LOCK_RETRY_MS = 250;
const QUERY_TIMEOUT_MS = 10_000;
const RETRY_MIN_MS = 100;
const RETRY_MAX_MS = 2000;

/** SQLSTATE classes that will fail the same way however many times they are tried. */
const PERMANENT = /^(21|22|23|42|P0)/;

/** Refusal decided by the job itself: nothing was written and there is no point in trying again. */
export class Refused extends Error {
  readonly reason: string;
  constructor(reason: string) {
    super(reason);
    this.reason = reason;
  }
}

export interface Job<T> {
  /** Runs inside a transaction of its own. */
  run(client: pg.ClientBase): Promise<T>;
  /**
   * Called when the connection died while committing, to tell whether that attempt took effect: returns
   * its result if so, or `undefined` for it to run again. Without it the job must be safe to repeat.
   */
  recover?(client: pg.ClientBase): Promise<T | undefined>;
  /** Runs once it is known to be written, before any later job starts. */
  written?(result: T): void;
}

interface Pending {
  job: Job<unknown>;
  since: number;
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
}

export interface WriterOptions {
  connectionString: string;
  /** Another process took over, so this one must stop at once; nothing else will be written. */
  onLost: (reason: string) => void;
  lockWaitMs?: number;
  /** Replaced in tests, to make connections fail at chosen moments. */
  createClient?: (config: pg.ClientConfig) => pg.Client;
}

/**
 * The only way anything about characters and items reaches the database (TDD 4.4).
 *
 * Jobs run one at a time, in order, on the same connection that holds the lock that makes this the only
 * server in operation: a process that lost the lock has also lost the means to write. A job that fails
 * because the database is away is tried again, before any later one, until it succeeds.
 */
export class Writer {
  private readonly options: WriterOptions;
  private readonly queue: Pending[] = [];
  private client: pg.Client | null = null;
  private epoch: string | null = null;
  private running = false;
  private lost: Error | null = null;
  private closing = false;

  private constructor(options: WriterOptions) {
    this.options = options;
  }

  /** Waits for the lock, migrates the database and takes over. */
  static async open(options: WriterOptions): Promise<Writer> {
    const writer = new Writer(options);
    writer.client = await writer.connect();
    return writer;
  }

  /** How long the oldest job has been waiting. */
  get waitMs(): number {
    const oldest = this.queue[0];
    return oldest ? performance.now() - oldest.since : 0;
  }

  get connected(): boolean {
    return this.client !== null;
  }

  enqueue<T>(job: Job<T>): Promise<T> {
    if (this.lost) return Promise.reject(this.lost);
    if (this.closing) return Promise.reject(new Error('writer is closing'));
    return new Promise<T>((resolve, reject) => {
      this.queue.push({
        job,
        since: performance.now(),
        resolve: resolve as (value: unknown) => void,
        reject,
      });
      void this.drain();
    });
  }

  /** Finishes what is queued and lets go of the lock. Returns false when it could not finish in time. */
  async close(timeoutMs: number): Promise<boolean> {
    const last = this.queue.at(-1);
    const settled = last
      ? new Promise<void>((resolve) => {
          const { resolve: onResolve, reject: onReject } = last;
          last.resolve = (value) => {
            onResolve(value);
            resolve();
          };
          last.reject = (error) => {
            onReject(error);
            resolve();
          };
        })
      : Promise.resolve();
    this.closing = true;
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, timeoutMs);
    });
    await Promise.race([settled, timeout]);
    clearTimeout(timer);
    const finished = this.queue.length === 0 && !this.lost;
    if (!finished) this.giveUp(new Error('writer closed before finishing'));
    await this.client?.end().catch(() => {});
    this.client = null;
    return finished;
  }

  private async drain(): Promise<void> {
    if (this.running) return;
    this.running = true;
    for (let next = this.queue[0]; next && !this.lost; next = this.queue[0]) {
      try {
        const result = await this.attemptUntilSettled(next.job);
        next.job.written?.(result);
        this.queue.shift();
        next.resolve(result);
      } catch (error) {
        if (this.lost) break;
        this.queue.shift();
        next.reject(error);
      }
    }
    this.running = false;
  }

  private async attemptUntilSettled<T>(job: Job<T>): Promise<T> {
    let uncertain = false;
    for (let failures = 0; ; ) {
      let committing = false;
      try {
        this.client ??= await this.connect();
        const { client } = this;
        if (uncertain) {
          const recovered = await job.recover?.(client);
          if (recovered !== undefined) return recovered;
          uncertain = false;
        }
        await client.query('BEGIN');
        const result = await job.run(client);
        committing = true;
        await client.query('COMMIT');
        return result;
      } catch (error) {
        if (this.lost) throw this.lost;
        if (!committing && isPermanent(error)) {
          await this.rollback();
          throw error;
        }
        uncertain ||= committing;
        failures += 1;
        log('error', 'write.retry', {
          failures,
          message: error instanceof Error ? error.message : String(error),
        });
        this.discardClient();
        await sleep(Math.min(RETRY_MIN_MS * 2 ** (failures - 1), RETRY_MAX_MS));
        if (this.lost) throw this.lost;
      }
    }
  }

  private async rollback(): Promise<void> {
    try {
      await this.client?.query('ROLLBACK');
    } catch {
      this.discardClient();
    }
  }

  /** Drops the connection without waiting: the server side may already be gone. */
  private discardClient(): void {
    const { client } = this;
    this.client = null;
    client?.end().catch(() => {});
  }

  private async connect(): Promise<pg.Client> {
    const config: pg.ClientConfig = {
      connectionString: this.options.connectionString,
      application_name: 'rpg-writer',
      connectionTimeoutMillis: QUERY_TIMEOUT_MS,
      query_timeout: QUERY_TIMEOUT_MS,
      statement_timeout: QUERY_TIMEOUT_MS,
      keepAlive: true,
      // Without these the database could hold the lock for hours on behalf of a machine that vanished.
      options: '-c tcp_keepalives_idle=10 -c tcp_keepalives_interval=5 -c tcp_keepalives_count=3',
    };
    const client = this.options.createClient?.(config) ?? new pg.Client(config);
    client.on('error', (error) => {
      log('error', 'writer.connection_lost', { message: error.message });
      if (this.client !== client) return;
      this.client = null;
      // Nobody can come in without this connection, so it is taken back even with nothing to write.
      if (!this.closing) this.enqueue({ run: async () => null }).catch(() => {});
    });
    await client.connect();
    try {
      await this.lock(client);
      await this.checkEpoch(client);
    } catch (error) {
      client.end().catch(() => {});
      throw error;
    }
    return client;
  }

  private async lock(client: pg.Client): Promise<void> {
    const deadline = performance.now() + (this.options.lockWaitMs ?? LOCK_WAIT_MS);
    for (;;) {
      const { rows } = await client.query<{ locked: boolean }>('SELECT pg_try_advisory_lock($1) AS locked', [
        LOCK_KEY,
      ]);
      if (rows[0]?.locked) return;
      if (performance.now() > deadline) {
        const error = new Error('another server is in operation on this database');
        if (this.epoch !== null) this.giveUp(error);
        throw error;
      }
      await sleep(LOCK_RETRY_MS);
    }
  }

  /** Whoever operated in between left a newer world behind, and this memory is no longer worth saving. */
  private async checkEpoch(client: pg.Client): Promise<void> {
    if (this.epoch === null) {
      const applied = await migrate(client);
      if (applied.length > 0) log('info', 'database.migrated', { applied: applied.join(', ') });
      const { rows } = await client.query<{ epoch: string }>(
        'UPDATE server_epoch SET epoch = epoch + 1, stopped_clean = false RETURNING epoch',
      );
      this.epoch = rows[0]?.epoch ?? null;
      return;
    }
    const { rows } = await client.query<{ epoch: string }>('SELECT epoch FROM server_epoch');
    if (rows[0]?.epoch === this.epoch) return;
    const error = new Error('another server operated on this database meanwhile');
    this.giveUp(error);
    throw error;
  }

  private giveUp(error: Error): void {
    if (this.lost) return;
    this.lost = error;
    for (const { reject } of this.queue.splice(0)) reject(error);
    if (!this.closing) this.options.onLost(error.message);
  }
}

function isPermanent(error: unknown): boolean {
  if (error instanceof Refused) return true;
  return error instanceof pg.DatabaseError && error.code !== undefined && PERMANENT.test(error.code);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
