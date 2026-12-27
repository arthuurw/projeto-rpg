import { expect, test } from '@playwright/test';
import { startGame } from '../tools/game-server.ts';
import { enterAsNewcomer } from './helpers.ts';

test('the page connects, follows the tick and survives a restart', async ({ page }) => {
  const server = await startGame();
  await enterAsNewcomer(page, server.url);
  const tick = page.locator('#tick');
  const first = Number(await tick.textContent());
  await expect.poll(async () => Number(await tick.textContent())).toBeGreaterThanOrEqual(first + 3);

  await server.stop();
  await expect(page.getByText('Sem conexão. Tentando de novo…')).toBeVisible();
  await expect(tick).toBeHidden();

  await server.restart();
  await expect(page.getByText('Conectado', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(tick).toBeVisible();
  await server.dispose();
});

test('a page of another version asks for a reload', async ({ page }) => {
  const server = await startGame();
  // The account is made in another tab, so that no earlier page is around to take the route below.
  const setup = await page.context().newPage();
  await enterAsNewcomer(setup, server.url);
  await setup.close();
  let connections = 0;
  await page.routeWebSocket('**/ws', (socket) => {
    connections += 1;
    if (connections > 1) {
      socket.connectToServer();
      return;
    }
    const upstream = socket.connectToServer();
    socket.onMessage(() => upstream.send('{"type":"hello","protocol":999}'));
  });
  await page.goto(server.url);
  // The world has to load before the page says hello, which takes long in software rendering.
  await expect(page.getByText('Recarregue a página para continuar.')).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  expect(connections).toBe(1);

  await page.getByRole('button', { name: 'Recarregar' }).click();
  await expect(page.getByText('Conectado', { exact: true })).toBeVisible({ timeout: 30_000 });
  await server.dispose();
});

test.describe('in another language', () => {
  test.use({ locale: 'en-US' });
  test('the page reads in English', async ({ page }) => {
    const server = await startGame();
    await page.goto(server.url);
    await expect(page.getByText('Each service opens a separate account.')).toBeVisible();
    await page.getByRole('link', { name: 'Log in with Discord' }).click();
    await page.getByLabel('Name your character').fill('ab');
    await page.getByRole('button', { name: 'Create character' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'This name is not allowed.' })).toBeVisible();
    await page.getByLabel('Name your character').fill('Visitor');
    await page.getByRole('button', { name: 'Create character' }).click();
    await expect(page.getByText('Connected', { exact: true })).toBeVisible({ timeout: 30_000 });
    await server.dispose();
  });
});

test('a machine that takes long to draw the first time still connects at once', async ({ page }) => {
  const server = await startGame();
  // Longer than the server waits for a page to say hello.
  await page.addInitScript(() => {
    const said: string[] = [];
    Object.assign(window, { said });
    const { linkProgram } = WebGL2RenderingContext.prototype;
    let slow = true;
    WebGL2RenderingContext.prototype.linkProgram = function (program) {
      if (slow) {
        slow = false;
        for (const until = performance.now() + 7000; performance.now() < until; );
      }
      linkProgram.call(this, program);
    };
    document.addEventListener('DOMContentLoaded', () => {
      const notice = document.getElementById('notice-text');
      if (!notice) return;
      new MutationObserver(() => said.push(notice.textContent ?? '')).observe(notice, { childList: true });
    });
  });
  await enterAsNewcomer(page, server.url);
  expect(await page.evaluate(() => Reflect.get(window, 'said'))).not.toContain(
    'Sem conexão. Tentando de novo…',
  );
  await page.close();
  await server.dispose();
});
