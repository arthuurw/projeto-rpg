import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: Boolean(process.env.CI),
  // The world is drawn in software here and in CI, where it goes at a few frames per second, and every
  // click and check waits for some of them.
  timeout: 180_000,
  expect: { timeout: 15_000 },
  workers: 1,
  use: { browserName: 'chromium', locale: 'pt-BR' },
});
