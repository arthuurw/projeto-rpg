import type { Database } from './database.ts';
import { log } from './log.ts';

const RETRY_MS = 1000;

export interface Position {
  x: number;
  y: number;
  version: number;
}

export interface SaveQueue {
  /** Keeps only the newest position of each character until it is written. */
  position(characterId: string, position: Position): void;
  /** The newest position this process has recorded, written or not yet. */
  latest(characterId: string): Position | undefined;
  startPlaying(playSession: string, characterId: string): void;
  stopPlaying(playSession: string): void;
  /** Resolves when everything asked so far is written, or after `timeoutMs` with `false`. */
  flush(timeoutMs: number): Promise<boolean>;
  stop(): void;
}

interface Job {
  sql: string;
  values: unknown[];
}

/**
 * Writes behind the tick, which never waits for it (D3): jobs run one at a time, in the order asked,
 * and a failed one is repeated until the database takes it.
 */
export function createSaveQueue(database: Database): SaveQueue {
  /** By key, in the order first asked; a newer position replaces the one still waiting. */
  const jobs = new Map<string, Job>();
  /** Never pruned: a read that started before a write may come back after it, with the old row. */
  const positions = new Map<string, Position>();
  const idle: Array<() => void> = [];
  let running = false;
  let stopped = false;
  let retry: NodeJS.Timeout | undefined;

  async function run(): Promise<void> {
    if (running || stopped) return;
    running = true;
    for (const [key, job] of jobs) {
      try {
        await database.write(job.sql, job.values);
      } catch (error) {
        log('warn', 'save.failed', { job: key, message: String(error) });
        running = false;
        retry = setTimeout(() => {
          retry = undefined;
          void run();
        }, RETRY_MS);
        return;
      }
      if (jobs.get(key) === job) jobs.delete(key);
    }
    running = false;
    // A job replaced while it was being written is still there.
    if (jobs.size > 0) return void run();
    for (const done of idle.splice(0)) done();
  }

  function add(key: string, job: Job): void {
    jobs.set(key, job);
    if (!retry) void run();
  }

  return {
    position(characterId, position) {
      positions.set(characterId, position);
      add(`position:${characterId}`, {
        // The version check keeps an old state from undoing a newer one.
        sql: 'UPDATE character SET x = $2, y = $3, version = $4, saved_at = $5 WHERE id = $1 AND version < $4',
        values: [characterId, position.x, position.y, position.version, new Date()],
      });
    },
    latest: (characterId) => positions.get(characterId),
    startPlaying(playSession, characterId) {
      add(`start:${playSession}`, {
        sql: 'INSERT INTO play_session (id, character_id, started_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
        values: [playSession, characterId, new Date()],
      });
    },
    stopPlaying(playSession) {
      add(`stop:${playSession}`, {
        sql: 'UPDATE play_session SET ended_at = $2 WHERE id = $1 AND ended_at IS NULL',
        values: [playSession, new Date()],
      });
    },
    flush(timeoutMs) {
      if (jobs.size === 0) return Promise.resolve(true);
      return new Promise((resolve) => {
        const timer = setTimeout(() => resolve(false), timeoutMs);
        idle.push(() => {
          clearTimeout(timer);
          resolve(true);
        });
      });
    },
    stop() {
      stopped = true;
      clearTimeout(retry);
    },
  };
}
