import { spawnSync } from 'node:child_process';
import { type Browser, type BrowserContext, expect, type Page, test } from '@playwright/test';
import { type Game, startGame } from '../tools/game-server.ts';
import { enterToLook } from './helpers.ts';

let game: Game;
let contexts: BrowserContext[] = [];
test.beforeEach(async () => {
  test.setTimeout(300_000);
  game = await startGame();
});
test.afterEach(async () => {
  await Promise.all(contexts.map((context) => context.close()));
  contexts = [];
  await game.dispose();
});

async function atCounter(browser: Browser, name: string): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 1200, height: 760 } });
  contexts.push(context);
  const page = await context.newPage();
  await enterToLook(page, game.url, name);
  await page.evaluate(() => Reflect.get(window, 'rpg').orders.go({ action: 'use', target: 'market' }));
  await expect(page.locator('#counter-title')).toHaveText('Banca do Mercado', { timeout: 60_000 });
  return page;
}

async function offer(page: Page, side: string, price: number) {
  const form = page.locator('#goods .offer-form');
  await form.getByLabel('Quero').selectOption({ label: side });
  await form.getByLabel('Item').selectOption({ label: 'Pão' });
  await form.getByLabel('Preço de cada').fill(String(price));
  await form.getByRole('button', { name: 'Fazer oferta' }).click();
}

const bread = (page: Page) => page.locator('#inventory').getByRole('button', { name: /^Pão/ });
const offers = (page: Page) => page.locator('#goods .offer');

test('the market is born closed', async ({ browser }) => {
  const ana = await atCounter(browser, 'Ana');
  await expect(ana.locator('#goods')).toContainText('O mercado ainda não abriu.');
  await expect(ana.locator('#goods .offer-form')).toBeHidden();
});

test('a sale and a purchase cross, and each collects what came of it', async ({ browser }) => {
  const opened = spawnSync(process.execPath, ['apps/server/src/operator.ts', 'open', 'market'], {
    env: { ...process.env, DATABASE_URL: game.databaseUrl },
  });
  expect(opened.status).toBe(0);
  await game.restart();

  const ana = await atCounter(browser, 'Ana');
  await offer(ana, 'Vender', 5);
  await expect(offers(ana)).toContainText('Vender: Pão, 5 cada');
  await expect(bread(ana)).toHaveCount(2);

  const bia = await atCounter(browser, 'Bia');
  await bia.locator('#goods .offer-form').getByLabel('Quero').selectOption({ label: 'Comprar' });
  await bia.locator('#goods .offer-form').getByLabel('Item').selectOption({ label: 'Pão' });
  await expect(bia.locator('#goods .prices')).toContainText('À venda por: 5 (1)');
  await offer(bia, 'Comprar', 6);
  await expect(offers(bia)).toContainText('A coletar: 1 × Pão, 1 ×');
  await offers(bia).getByRole('button', { name: 'Coletar' }).click();
  await expect(offers(bia)).toHaveCount(0);
  await expect(bread(bia)).toHaveCount(4);

  // Ana hears of it without doing anything.
  await expect(offers(ana)).toContainText('A coletar: 5 ×');
  await offers(ana).getByRole('button', { name: 'Coletar' }).click();
  await expect(offers(ana)).toHaveCount(0);
  await ana.screenshot({ path: test.info().outputPath('market.png') });
});
