import { expect, test } from '@playwright/test';
import { worldMap } from '@rpg/content';
import { startBot } from '../tools/load/bot.ts';
import { startServer } from '../tools/server-process.ts';

test('100 people in sight fit the drawing budget', async ({ page }) => {
  const server = await startServer();
  // 5 tiles around the plaza keeps all of them within the 16 the player sees.
  const bots = await Promise.all(Array.from({ length: 100 }, () => startBot(server.url, worldMap.spawn, 5)));
  try {
    await page.goto(`${server.url}/?debug`);
    await expect(page.locator('#debug')).toContainText('entities 101', { timeout: 40_000 });
    const text = (await page.locator('#debug').textContent()) ?? '';
    console.log(text.replaceAll('\n', ', '));
    const read = (name: string) => Number(new RegExp(`${name} (\\d+)`).exec(text)?.[1]);
    expect(read('calls')).toBeLessThanOrEqual(400);
    expect(read('triangles')).toBeLessThanOrEqual(1_000_000);
  } finally {
    for (const bot of bots) bot.stop();
    await server.stop();
  }
});
