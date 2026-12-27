export interface TickLoopOptions {
  intervalMs: number;
  /** Monotonic clock, in milliseconds. */
  now: () => number;
  /** Runs `callback` once after `delayMs`; returns a function that cancels it. */
  schedule: (callback: () => void, delayMs: number) => () => void;
  onTick: (tick: number) => void;
}

export interface TickLoop {
  start(): void;
  stop(): void;
  readonly tick: number;
  /** Intervals skipped because the process was late by one interval or more. */
  readonly missed: number;
  /** Milliseconds since the last tick began, or since `start` when none has. */
  sinceLastTick(): number;
}

/**
 * Ticks on a fixed grid, so the time a tick takes does not push the next one back. When the process
 * stalls past a whole interval the grid moves instead of replaying the lost ticks in a burst (AD-005).
 */
export function createTickLoop({ intervalMs, now, schedule, onTick }: TickLoopOptions): TickLoop {
  let tick = 0;
  let missed = 0;
  let lastStart = now();
  let nextAt = 0;
  let cancel: (() => void) | null = null;

  function run(): void {
    const startedAt = now();
    const late = Math.floor((startedAt - nextAt) / intervalMs);
    if (late > 0) {
      missed += late;
      nextAt = startedAt;
    }
    lastStart = startedAt;
    tick += 1;
    nextAt += intervalMs;
    onTick(tick);
    if (cancel) arm();
  }

  function arm(): void {
    cancel = schedule(run, Math.max(0, nextAt - now()));
  }

  return {
    start() {
      if (cancel) return;
      lastStart = now();
      nextAt = lastStart + intervalMs;
      arm();
    },
    stop() {
      cancel?.();
      cancel = null;
    },
    get tick() {
      return tick;
    },
    get missed() {
      return missed;
    },
    sinceLastTick: () => now() - lastStart,
  };
}
