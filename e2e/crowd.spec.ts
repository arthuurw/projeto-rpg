import { expect, test } from '@playwright/test';
import { worldMap } from '@rpg/content';
import { startGame } from '../tools/game-server.ts';
import { startBot } from '../tools/load/bot.ts';
import { enterAsNewcomer } from './helpers.ts';

test('100 people in sight fit the drawing budget', async ({ page }) => {
  const server = await startGame();
  // 5 tiles around the plaza keeps all of them within the 16 the player sees.
  const bots = await Promise.all(Array.from({ length: 100 }, () => startBot(server.url, worldMap.spawn, 5)));
  try {
    await enterAsNewcomer(page, `${server.url}/?debug`);
    // The login comes back to the address without `?debug`.
    await page.goto(`${server.url}/?debug`);
    // Everyone, and maybe some of the drowned who came close.
    await expect(page.locator('#debug')).toContainText(/entities 1(0[1-9]|1\d)\b/, { timeout: 40_000 });
    const text = (await page.locator('#debug').textContent()) ?? '';
    console.log(text.replaceAll('\n', ', '));
    const read = (name: string) => Number(new RegExp(`${name} (\\d+)`).exec(text)?.[1]);
    expect(read('calls')).toBeLessThanOrEqual(400);
    expect(read('triangles')).toBeLessThanOrEqual(1_000_000);
  } finally {
    for (const bot of bots) bot.stop();
    await server.dispose();
  }
});
