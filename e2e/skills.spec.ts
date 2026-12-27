import { expect, type Page, test } from '@playwright/test';
import { type Game, startGame } from '../tools/game-server.ts';
import { clickTile, enterAsNewcomer, walk } from './helpers.ts';

let game: Game;
test.beforeEach(async () => {
  // These go across the map at the pace of the game.
  test.setTimeout(480_000);
  game = await startGame();
});
test.afterEach(async ({ page }) => {
  await page.close();
  await game.dispose();
});

async function newcomer(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1200, height: 760 });
  await enterAsNewcomer(page, game.url);
  await page.goto(`${game.url}/?debug`);
  await expect(page.getByText('Conectado', { exact: true })).toBeVisible({ timeout: 30_000 });
}

const carried = (page: Page, name: string) =>
  page.locator('#inventory').getByRole('button', { name, exact: true });
const make = (page: Page, name: string) =>
  page.locator('#goods').getByRole('button', { name, exact: true }).click();

async function buy(page: Page, ...names: string[]): Promise<void> {
  await walk(page, { x: 48, y: 44 });
  await clickTile(page, { x: 49, y: 42 }, 15);
  await expect(page.locator('#counter-title')).toHaveText('Armazém do Cais');
  for (const name of names) {
    await page.locator('#goods').getByRole('button', { name, exact: true }).click();
    await expect(carried(page, name)).toBeVisible();
  }
  await page.locator('#counter-close').click();
  await expect(page.locator('#counter')).toBeHidden();
}

test('from the vein to the weapon in hand', async ({ page }) => {
  await newcomer(page);
  await buy(page, 'Picareta', 'Martelo');
  await walk(page, { x: 57, y: 40 }, { x: 66, y: 34 }, { x: 71, y: 26 }, { x: 71, y: 23 });

  await clickTile(page, { x: 70, y: 21 }, 5);
  await expect(page.locator('#activity')).toHaveText(/Veio de cobre: (trabalhando|esgotado)/);
  await expect(page.locator('#gains')).toContainText('+18 Mineração', { timeout: 60_000 });
  await expect(page.locator('#activity')).toContainText('esgotado');
  await expect(carried(page, 'Minério de cobre')).toHaveCount(4, { timeout: 180_000 });
  await page.getByRole('button', { name: 'Habilidades' }).click();
  await expect(page.locator('#skills')).toContainText('Mineração2');
  await page.getByRole('button', { name: 'Mochila' }).click();

  await walk(page, { x: 71, y: 26 }, { x: 66, y: 34 }, { x: 57, y: 40 }, { x: 51, y: 41 });
  await clickTile(page, { x: 50, y: 39 }, 12);
  await expect(page.locator('#counter-title')).toHaveText('Bigorna');
  await make(page, 'Barra de ferro');
  await expect(page.locator('#toast')).toHaveText('Seu nível ainda não basta. Precisa de Forja 15.');
  await page.locator('#amounts').getByRole('button', { name: 'tudo' }).click();
  await make(page, 'Barra de cobre');
  await expect(page.locator('#activity')).toHaveText('Barra de cobre: 1 de 2');
  await expect(carried(page, 'Barra de cobre')).toHaveCount(2);
  await make(page, 'Espada de cobre');
  await carried(page, 'Espada de cobre').click();
  await expect(page.locator('#equipment').getByRole('button', { name: 'Espada de cobre' })).toBeVisible();
  await expect(page.locator('#activity')).toBeHidden();
});

test('from the pier to the dish, or to the ashes', async ({ page }) => {
  await newcomer(page);
  await buy(page, 'Linha de pesca');
  await walk(page, { x: 40, y: 48 }, { x: 27, y: 42 }, { x: 20, y: 38 }, { x: 14, y: 38 });
  await clickTile(page, { x: 13, y: 40 });
  await expect(page.locator('#activity')).toHaveText('Cardume de sardinhas: trabalhando…');
  await expect(carried(page, 'Sardinha crua')).toHaveCount(3, { timeout: 120_000 });

  await walk(page, { x: 20, y: 38 }, { x: 27, y: 42 }, { x: 31, y: 47 }, { x: 39, y: 46 });
  await clickTile(page, { x: 38, y: 44 }, 12);
  await expect(page.locator('#counter-title')).toHaveText('Forno da taverna');
  const raw = await carried(page, 'Sardinha crua').count();
  await page.locator('#amounts').getByRole('button', { name: 'tudo' }).click();
  await make(page, 'Sardinha assada');
  await expect(carried(page, 'Sardinha crua')).toHaveCount(0, { timeout: 60_000 });
  const cooked = await carried(page, 'Sardinha assada').count();
  const burnt = await carried(page, 'Peixe queimado').count();
  expect(cooked + burnt).toBe(raw);
});
