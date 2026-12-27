import { type Browser, type BrowserContext, expect, type Page, test } from '@playwright/test';
import { type Game, startGame } from '../tools/game-server.ts';
import { atRest, enterAsNewcomer } from './helpers.ts';

let game: Game;
let contexts: BrowserContext[] = [];
test.beforeEach(async () => {
  game = await startGame();
});
test.afterEach(async () => {
  await Promise.all(contexts.map((context) => context.close()));
  contexts = [];
  await game.dispose();
});

async function newcomer(browser: Browser, name: string): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 1100, height: 720 } });
  contexts.push(context);
  const page = await context.newPage();
  await enterAsNewcomer(page, game.url, name);
  await page.goto(`${game.url}/?debug`);
  await expect(page.getByText('Conectado', { exact: true })).toBeVisible({ timeout: 30_000 });
  return page;
}

const carried = (page: Page, name: string | RegExp) =>
  page.locator('#inventory').getByRole('button', { name, exact: typeof name === 'string' });
const choose = async (page: Page, item: string, action: string) => {
  await carried(page, item).first().click({ button: 'right' });
  await page.locator('#menu').getByRole('button', { name: action, exact: true }).click();
};
async function clickTile(page: Page, tile: { x: number; y: number }) {
  const { x, y } = await page.evaluate((t) => Reflect.get(window, 'rpg').screenOf(t), tile);
  await page.mouse.click(x, y);
}

/** Clicks over whatever has this name written above it. */
async function clickNamed(page: Page, name: string, below: number) {
  const label = page.locator('#names').getByText(name).first();
  await expect(label).toBeVisible({ timeout: 10_000 });
  const at = await atRest(page, async () => {
    const box = await label.boundingBox();
    if (!box) throw new Error(`${name} is not on screen`);
    return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height) };
  });
  await page.mouse.click(at.x, at.y + below);
}

test('wears a knife, and drops coins that only show up for others later', async ({ browser }) => {
  const ana = await newcomer(browser, 'Ana');
  await expect(carried(ana, 'Pão')).toHaveCount(3);
  await carried(ana, 'Faca de convés').click();
  await expect(ana.locator('#equipment').getByRole('button', { name: 'Faca de convés' })).toBeVisible();
  await expect(carried(ana, 'Faca de convés')).toHaveCount(0);

  await choose(ana, 'Vintém (25)', 'Largar');
  await expect(ana.locator('#names').getByText('Vintém (25)')).toBeVisible();
  await expect(carried(ana, /Vintém/)).toHaveCount(0);

  await clickNamed(ana, 'Vintém (25)', 14);
  await expect(carried(ana, 'Vintém (25)')).toBeVisible({ timeout: 10_000 });
  await expect(ana.locator('#names').getByText('Vintém (25)')).toBeHidden();
});

test('rearranges the backpack by dragging', async ({ browser }) => {
  const ana = await newcomer(browser, 'Ana');
  const spaces = ana.locator('#inventory button');
  await spaces.nth(0).dragTo(spaces.nth(9));
  await expect(spaces.nth(9)).toHaveAttribute('title', 'Faca de convés');
  await expect(spaces.nth(0)).not.toHaveAttribute('title');
});

test('buys only what was asked for: talking, other windows and the row itself', async ({ browser }) => {
  const ana = await newcomer(browser, 'Ana');
  const bread = () => carried(ana, 'Pão');
  await clickNamed(ana, 'Bigorna', 40);
  const counter = ana.locator('#counter');
  await expect(counter.getByRole('heading', { name: 'Bigorna' })).toBeVisible({ timeout: 15_000 });
  await counter.getByRole('button', { name: 'tudo', exact: true }).click();
  await expect(counter.getByRole('button', { name: 'tudo', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await ana.keyboard.press('Escape');
  await expect(counter).toBeHidden();

  await clickNamed(ana, 'Armazém do Cais', 40);
  await expect(counter.getByRole('heading', { name: 'Armazém do Cais' })).toBeVisible({ timeout: 15_000 });
  await expect(counter.getByRole('button', { name: '1', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // The name of the thing, and not its picture.
  await counter.locator('#goods').getByText('Pão', { exact: true }).click();
  await expect(bread()).toHaveCount(4);
  await counter.locator('#goods').getByRole('button', { name: 'Pão' }).click();
  await expect(bread()).toHaveCount(5);
  await ana.keyboard.press('Enter');
  await ana.keyboard.type('tem alguem ai');
  await ana.keyboard.press('Enter');
  await expect(ana.locator('#chat-lines')).toContainText('tem alguem ai');
  await expect(bread()).toHaveCount(5);
  await expect(carried(ana, 'Vintém (17)')).toBeVisible();

  // Dragging one thing over another leaves the keyboard to the conversation too.
  await carried(ana, 'Faca de convés').dragTo(bread().first());
  await ana.keyboard.press('Enter');
  await expect(ana.locator('#chat-input')).toBeFocused();
  await ana.keyboard.press('Escape');
  await expect(bread()).toHaveCount(5);

  // The menu opens where it was asked for.
  const row = counter.locator('#goods').getByRole('button', { name: 'Martelo' });
  await row.click({ button: 'right' });
  const [menu, asked] = [await ana.locator('#menu').boundingBox(), await row.boundingBox()];
  expect(Math.abs((menu?.y ?? 0) - ((asked?.y ?? 0) + (asked?.height ?? 0)))).toBeLessThan(3);
  await ana.keyboard.press('Escape');

  await ana.getByRole('button', { name: 'Dar opinião' }).click();
  await ana.keyboard.press('Escape');
  await ana.keyboard.press('Enter');
  await expect(ana.locator('#chat-input')).toBeFocused();
});

test('stores, takes back, buys and sells, quick clicks all counting', async ({ browser }) => {
  const ana = await newcomer(browser, 'Ana');
  await clickNamed(ana, 'Casa dos Baús', 40);
  const counter = ana.locator('#counter');
  await expect(counter.getByRole('heading', { name: 'Casa dos Baús' })).toBeVisible({ timeout: 15_000 });
  // All in the same instant, faster than the server takes orders.
  await carried(ana, 'Pão').evaluateAll((buttons) => {
    for (const button of buttons) (button as HTMLButtonElement).click();
  });
  await expect(counter.getByRole('button', { name: 'Pão (3)' })).toBeVisible();
  await expect(carried(ana, 'Pão')).toHaveCount(0);
  await counter.getByRole('button', { name: 'tudo', exact: true }).click();
  await counter.getByRole('button', { name: 'Pão (3)' }).click();
  await expect(carried(ana, 'Pão')).toHaveCount(3);
  await counter.getByRole('button', { name: 'Fechar' }).click();
  await expect(counter).toBeHidden();

  // Back to the middle of the plaza, from where the store is not behind the backpack.
  await clickTile(ana, { x: 46, y: 45 });
  await ana.waitForTimeout(4000);
  await clickNamed(ana, 'Armazém do Cais', 40);
  await expect(counter.getByRole('heading', { name: 'Armazém do Cais' })).toBeVisible({ timeout: 15_000 });
  await counter.getByRole('button', { name: '1', exact: true }).click();
  await counter.getByRole('button', { name: 'Escudo de tábuas' }).click();
  await expect(carried(ana, 'Vintém (7)')).toBeVisible();
  await counter.getByRole('button', { name: 'Picareta' }).click();
  await expect(ana.getByText('Você não tem vinténs suficientes.')).toBeVisible();
  await carried(ana, 'Faca de convés').click();
  await expect(carried(ana, 'Vintém (10)')).toBeVisible();

  await ana.reload();
  await expect(ana.getByText('Conectado', { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(carried(ana, 'Vintém (10)')).toBeVisible();
  await expect(carried(ana, 'Escudo de tábuas')).toBeVisible();
});

test('a click counts even when news arrives between press and release', async ({ browser }) => {
  const ana = await newcomer(browser, 'Ana');
  const coins = carried(ana, 'Vintém (25)');
  const box = await coins.boundingBox();
  if (!box) throw new Error('no coins');
  await ana.mouse.move(box.x + 10, box.y + 10);
  await ana.mouse.down();
  // The knife goes from one panel to the other, and both are drawn again.
  await carried(ana, 'Faca de convés').evaluate((button) => (button as HTMLButtonElement).click());
  await expect(ana.locator('#equipment').getByRole('button', { name: 'Faca de convés' })).toBeVisible();
  await ana.mouse.up();
  await expect(ana.locator('#menu').getByRole('button', { name: 'Largar' })).toBeVisible();
});
