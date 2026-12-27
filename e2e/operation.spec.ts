import { expect, test } from '@playwright/test';
import pg from 'pg';
import { type Game, startGame } from '../tools/game-server.ts';
import { enterAsNewcomer } from './helpers.ts';

let game: Game;
test.beforeEach(async () => {
  game = await startGame();
});
test.afterEach(async ({ page }) => {
  await page.close();
  await game.dispose();
});

test('players see that the game is about to stop, and that nobody comes in for now', async ({
  page,
  browser,
}) => {
  await enterAsNewcomer(page, game.url);
  const client = new pg.Client(game.databaseUrl);
  await client.connect();
  await client.query("UPDATE maintenance SET at = now() + interval '5 minutes'");
  await client.query("UPDATE switch SET off = true WHERE name = 'entrance'");
  const notice = page.locator('#maintenance');
  await expect(notice).toContainText(/para manutenção.* Faltam 4:\d\d/, { timeout: 30_000 });
  await page.screenshot({ path: test.info().outputPath('maintenance.png') });

  const context = await browser.newContext();
  const other = await context.newPage();
  await other.goto(game.url);
  await other.getByRole('link', { name: 'Entrar com GitHub' }).click();
  await other.getByLabel('Nome do seu personagem').fill('Atrasada');
  await other.getByRole('button', { name: 'Criar personagem' }).click();
  // As long as any other first load of the world.
  await expect(other.getByText('A entrada no jogo está fechada por enquanto.')).toBeVisible({
    timeout: 30_000,
  });
  await context.close();

  await client.query('UPDATE maintenance SET at = NULL');
  await client.end();
  await expect(notice).toBeHidden({ timeout: 30_000 });
  await expect(page.getByText('Conectado', { exact: true })).toBeVisible();
});
