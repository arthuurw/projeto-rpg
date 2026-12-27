import { expect, it } from 'vitest';
import { summarize } from '../src/tick-stats.ts';

it('summarizes durations in any order', () => {
  const durations = Array.from({ length: 100 }, (_, i) => 100 - i);
  expect(summarize(durations)).toEqual({ ticks: 100, p50Ms: 50, p95Ms: 95, maxMs: 100 });
});

it('covers a single tick and none', () => {
  expect(summarize([7])).toEqual({ ticks: 1, p50Ms: 7, p95Ms: 7, maxMs: 7 });
  expect(summarize([])).toEqual({ ticks: 0, p50Ms: 0, p95Ms: 0, maxMs: 0 });
});
