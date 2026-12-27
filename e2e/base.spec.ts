import { expect, test } from '@playwright/test';
import { startServer } from '../tools/server-process.ts';

test('the page connects, follows the tick and survives a restart', async ({ page }) => {
  const server = await startServer();
  await page.goto(server.url);
  await expect(page.getByText('Conectado', { exact: true })).toBeVisible();
  const tick = page.locator('#tick');
  const first = Number(await tick.textContent());
  await expect.poll(async () => Number(await tick.textContent())).toBeGreaterThanOrEqual(first + 3);

  await server.stop();
  await expect(page.getByText('Sem conexão. Tentando de novo…')).toBeVisible();
  await expect(tick).toBeHidden();

  const restarted = await startServer({ port: server.port });
  await expect(page.getByText('Conectado', { exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(tick).toBeVisible();
  await restarted.stop();
});

test('a page of another version asks for a reload', async ({ page }) => {
  const server = await startServer();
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
  await expect(page.getByText('Recarregue a página para continuar.')).toBeVisible();
  await page.waitForTimeout(1500);
  expect(connections).toBe(1);

  await page.getByRole('button', { name: 'Recarregar' }).click();
  await expect(page.getByText('Conectado', { exact: true })).toBeVisible();
  await server.stop();
});

test.describe('in another language', () => {
  test.use({ locale: 'en-US' });
  test('the page reads in English', async ({ page }) => {
    const server = await startServer();
    await page.goto(server.url);
    await expect(page.getByText('Connected', { exact: true })).toBeVisible();
    await server.stop();
  });
});
