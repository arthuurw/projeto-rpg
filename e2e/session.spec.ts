import { expect, type Page, test } from '@playwright/test';
import { type Game, startGame } from '../tools/game-server.ts';
import { enterAsNewcomer } from './helpers.ts';

let server: Game;
test.beforeEach(async () => {
  server = await startGame();
});
test.afterEach(async () => {
  await server.dispose();
});

const connected = (page: Page) =>
  expect(page.getByText('Conectado', { exact: true })).toBeVisible({ timeout: 30_000 });

test('logs in, creates a character, logs out and finds it again', async ({ page }) => {
  await page.goto(server.url);
  await expect(page.getByRole('link', { name: 'Entrar com Discord' })).toBeVisible();
  await expect(page.locator('#world')).toBeHidden();
  await enterAsNewcomer(page, server.url, 'Ana Maré');
  await expect(page.locator('#names .player')).toHaveText('Ana Maré');

  await page.getByRole('button', { name: 'Sair' }).click();
  await expect(page.getByRole('link', { name: 'Entrar com GitHub' })).toBeVisible();

  // The same person at the provider: no name is asked this time.
  await page.getByRole('link', { name: 'Entrar com GitHub' }).click();
  await connected(page);
  await expect(page.locator('#names .player')).toHaveText('Ana Maré');
});

test('says that a name is taken', async ({ browser }) => {
  const first = await (await browser.newContext({ locale: 'pt-BR' })).newPage();
  await enterAsNewcomer(first, server.url, 'Quito');
  const second = await (await browser.newContext({ locale: 'pt-BR' })).newPage();
  await second.goto(server.url);
  await second.getByRole('link', { name: 'Entrar com GitHub' }).click();
  await second.getByLabel('Nome do seu personagem').fill('quito');
  await second.getByRole('button', { name: 'Criar personagem' }).click();
  await expect(second.getByRole('alert').filter({ hasText: 'Este nome já está em uso.' })).toBeVisible();
  await first.context().close();
  await second.context().close();
});

test('a second tab takes the character and the first says so', async ({ page }) => {
  await enterAsNewcomer(page, server.url);
  const other = await page.context().newPage();
  await other.goto(server.url);
  await connected(other);
  await expect(page.getByText('Este personagem foi aberto em outro lugar.')).toBeVisible();
  await page.waitForTimeout(1500);
  await connected(other);
});

test('says why a login did not work', async ({ page }) => {
  await page.context().addCookies([{ name: 'fake_user', value: 'deny', url: server.url }]);
  await page.goto(server.url);
  await page.getByRole('link', { name: 'Entrar com GitHub' }).click();
  await expect(page.getByText('O login foi cancelado.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Entrar com GitHub' })).toBeVisible();
});

test('blames the server, not the browser, when the game cannot be reached', async ({ page }) => {
  await page.route('**/me', (route) => route.fulfill({ status: 503, json: { error: 'unavailable' } }));
  await page.goto(server.url);
  await expect(page.getByText('O servidor do jogo não respondeu.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Recarregar' })).toBeVisible();
});
