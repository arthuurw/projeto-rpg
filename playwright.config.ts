import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: Boolean(process.env.CI),
  // The world is drawn in software here and in CI, so loading it takes seconds.
  timeout: 60_000,
  workers: 1,
  use: { browserName: 'chromium', locale: 'pt-BR' },
});
