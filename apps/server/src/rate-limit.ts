const WINDOW_MS = 60_000;

/** Counts requests by key in fixed one-minute windows. */
export function createRateLimit(perMinute: number, now: () => number = Date.now) {
  const counts = new Map<string, number>();
  let windowStart = now();
  return (key: string): boolean => {
    if (now() - windowStart >= WINDOW_MS) {
      counts.clear();
      windowStart = now();
    }
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    return count <= perMinute;
  };
}
