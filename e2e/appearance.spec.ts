import { expect, type Page, test } from '@playwright/test';
import { startGame } from '../tools/game-server.ts';
import { inTheWorld } from './helpers.ts';

const selfOf = (page: Page) => page.evaluate(() => Reflect.get(window, 'rpg').state.selfId as string);
const looksOf = (page: Page, id: string) =>
  page.evaluate((who) => Reflect.get(window, 'rpg').people()[who]?.looks, id);

async function comeIn(page: Page, address: string): Promise<void> {
  await page.goto(address);
  await page.getByRole('link', { name: 'Entrar com GitHub' }).click();
  await expect(page.locator('#create')).toBeVisible();
}

async function create(page: Page, address: string, name: string): Promise<void> {
  await page.getByLabel('Nome do seu personagem').fill(name);
  await page.getByRole('button', { name: 'Criar personagem' }).click();
  await expect(page.getByText('Conectado', { exact: true })).toBeVisible({ timeout: 30_000 });
  await page.goto(`${address}/?debug`);
  await inTheWorld(page);
}

test('one chooses what to look like, sees it first, and is seen like that by everyone', async ({
  browser,
}) => {
  const server = await startGame();
  const [one, other] = await Promise.all([browser.newContext(), browser.newContext()]);
  try {
    const [mine, theirs] = await Promise.all([one.newPage(), other.newPage()]);
    await comeIn(mine, server.url);
    const portrait = mine.locator('#portrait');
    await expect(portrait).toHaveAttribute('data-shown', /^regular_[ab] \w+_\w+ tone_\d$/, {
      timeout: 60_000,
    });
    for (const [group, option] of [
      ['Corpo', 'Corpo B'],
      ['Cabelo', 'Coques'],
      ['Cor do cabelo', 'Ruivo'],
      ['Tom de pele', 'Tom 2'],
    ] as const)
      await mine
        .getByRole('group', { name: group, exact: true })
        .getByRole('radio', { name: option, exact: true })
        .check();
    await expect(portrait).toHaveAttribute('data-shown', 'regular_b buns_red tone_2');
    await create(mine, server.url, 'Escolhida');

    // Whoever touches nothing gets what the portrait was showing.
    await comeIn(theirs, server.url);
    await expect(theirs.locator('#portrait')).toHaveAttribute('data-shown', /tone/, { timeout: 60_000 });
    const drawn = await theirs
      .locator('#looks input:checked')
      .evaluateAll((all) => all.map((input) => (input as HTMLInputElement).value));
    const [body, style, color, skin] = drawn;
    await expect(theirs.locator('#portrait')).toHaveAttribute(
      'data-shown',
      `${body} ${style}_${color} ${skin}`,
    );
    await create(theirs, server.url, 'Sorteada');

    const [me, them] = [await selfOf(mine), await selfOf(theirs)];
    const chosen = { body: 'female', hair: 'buns', hairColor: '#8a3d1e', skin: '#dba77f' };
    for (const page of [mine, theirs]) await expect.poll(() => looksOf(page, me)).toMatchObject(chosen);
    const shown = { body: body === 'regular_a' ? 'male' : 'female', hair: style };
    for (const page of [mine, theirs]) await expect.poll(() => looksOf(page, them)).toMatchObject(shown);
  } finally {
    await Promise.all([one.close(), other.close()]);
    await server.dispose();
  }
});

test('nobody has to wait for the portrait, nor to have one', async ({ page }) => {
  const server = await startGame();
  try {
    await page.route('**/*.glb', (route) => route.abort());
    await comeIn(page, server.url);
    await expect(page.locator('#portrait')).toBeHidden({ timeout: 60_000 });
    await page.unroute('**/*.glb');
    await create(page, server.url, 'Sem Retrato');
  } finally {
    await server.dispose();
  }
});

test('on a small window the way out and the reason of a refusal are in sight', async ({ page }) => {
  const server = await startGame();
  try {
    await comeIn(page, server.url);
    for (const [width, height] of [
      [1280, 720],
      [1024, 600],
      [740, 360],
      [390, 664],
      [320, 568],
    ] as const) {
      await page.setViewportSize({ width, height });
      // Only tried: nothing is over it.
      await page.getByRole('button', { name: 'Sair' }).click({ trial: true });
      await page.getByLabel('Nome do seu personagem').fill('Jo');
      await page.getByRole('button', { name: 'Criar personagem' }).click();
      const refusal = page.getByRole('alert').filter({ hasText: 'Este nome não é permitido.' });
      await expect(refusal).toBeInViewport({ ratio: 1 });
    }
  } finally {
    await server.dispose();
  }
});
