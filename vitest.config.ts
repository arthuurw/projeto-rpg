import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globalSetup: 'tools/test-setup.ts',
    // Most of them wait for the clock of the game, so there may be more of them than processors.
    maxWorkers: 3,
    include: ['{packages,apps}/*/test/**/*.test.ts', 'tools/test/**/*.test.ts', 'ops/test/**/*.test.ts'],
  },
});
