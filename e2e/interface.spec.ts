import { expect, type Page, test } from '@playwright/test';
import { type Game, startGame } from '../tools/game-server.ts';

let game: Game;
test.beforeEach(async () => {
  game = await startGame();
});
test.afterEach(async ({ page }) => {
  await page.close();
  await game.dispose();
});

/**
 * Every text in sight, over the world aside, that stands out less than 4.5 to 1 from what is behind it. The
 * background of an element is the plain colour under its gradient, and a see-through one mixes with its parent's.
 */
const faint = (page: Page) =>
  page.evaluate(() => {
    type Color = [number, number, number, number];
    const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const read = (css: string): Color => {
      if (!pen) throw new Error('no 2d context');
      pen.clearRect(0, 0, 1, 1);
      pen.fillStyle = css;
      pen.fillRect(0, 0, 1, 1);
      const [r = 0, g = 0, b = 0, a = 0] = pen.getImageData(0, 0, 1, 1).data;
      return [r, g, b, a / 255];
    };
    const over = (top: Color, bottom: Color): Color => {
      const mix = (i: 0 | 1 | 2) => top[i] * top[3] + bottom[i] * (1 - top[3]);
      return [mix(0), mix(1), mix(2), 1];
    };
    const light = ([r, g, b]: Color) => {
      const [x = 0, y = 0, z = 0] = [r, g, b].map((byte) => {
        const share = byte / 255;
        return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * x + 0.7152 * y + 0.0722 * z;
    };
    const behind = (element: Element | null): Color => {
      if (!element) return [20, 32, 43, 1];
      const own = read(getComputedStyle(element).backgroundColor);
      return own[3] === 1 ? own : over(own, behind(element.parentElement));
    };
    const found: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let texts = 0;
    while (walker.nextNode()) {
      const text = walker.currentNode.textContent?.trim();
      const element = walker.currentNode.parentElement;
      if (!text || !element?.checkVisibility() || element.closest('#names, #gains, #fallen, :disabled'))
        continue;
      texts += 1;
      // The number of the health is over the bar, which is beside it in the page and not around it.
      const bar = element.id === 'health-text' && getComputedStyle(element).getPropertyValue('--health');
      const back = bar ? read(bar) : behind(element);
      let opacity = 1;
      for (let at: Element | null = element; at; at = at.parentElement)
        opacity *= Number(getComputedStyle(at).opacity);
      const ink = read(getComputedStyle(element).color);
      const [a, b] = [light(over([ink[0], ink[1], ink[2], ink[3] * opacity], back)), light(back)];
      const contrast = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      if (contrast < 4.5) found.push(`${text}: ${contrast.toFixed(1)}`);
    }
    if (texts === 0) throw new Error('nothing to read');
    return found;
  });

test('everything there is to read stands out from what is behind it', async ({ page }) => {
  await page.goto(game.url);
  await expect(page.getByRole('link', { name: 'Entrar com GitHub' })).toBeVisible();
  expect(await faint(page)).toEqual([]);
  // The harbour covers the window, whatever its size.
  for (const size of [
    { width: 380, height: 700 },
    { width: 1600, height: 700 },
  ]) {
    await page.setViewportSize(size);
    const body = await page.locator('body').boundingBox();
    expect(body).toMatchObject(size);
    const box = await page.locator('#entry').boundingBox();
    expect(box?.x).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(size.width);
  }
  await page.setViewportSize({ width: 1200, height: 760 });
  await page.getByRole('link', { name: 'Entrar com GitHub' }).click();
  await expect(page.getByLabel('Nome do seu personagem')).toBeVisible();
  expect(await faint(page)).toEqual([]);
  await page.getByLabel('Nome do seu personagem').fill('Ana');
  await page.getByRole('button', { name: 'Criar personagem' }).click();
  await expect(page.getByText('Conectado', { exact: true })).toBeVisible({ timeout: 30_000 });

  await page.goto(`${game.url}/?debug`);
  await expect(page.getByText('Conectado', { exact: true })).toBeVisible({ timeout: 30_000 });
  const tell = (news: object) =>
    page.evaluate((change) => {
      const { state } = Reflect.get(window, 'rpg');
      state.apply({ type: 'tick', tick: state.tick, enter: [], move: [], leave: [], ...change });
    }, news);
  const grave = { id: 'g', x: 45, y: 50, expiresAt: 1500, items: [{ item: 'coin', quantity: 3 }] };
  const met = [{ quest: 'last_lamp', step: 'done', count: 0 }];
  await tell({
    said: [{ id: 'x', name: 'Ana', text: 'Alguém troca ferro por peixe?' }],
    you: { graves: [grave], quests: met, skills: { mining: 60 }, asked: { id: 'x', name: 'Ana' } },
  });
  await expect(page.locator('#asked')).toBeVisible();
  await expect(page.locator('#toast')).not.toBeEmpty();
  expect(await faint(page)).toEqual([]);
  for (const tab of ['Habilidades', 'Diário', 'Mochila']) {
    await page.getByRole('button', { name: tab }).click();
    expect(await faint(page)).toEqual([]);
  }
  for (const window of ['general_store', 'bank', 'forge', 'stove', 'quiteria']) {
    await tell({ you: { window, bank: [{ slot: 0, item: 'iron_bar', quantity: 3 }] } });
    await expect(page.locator('#counter')).toBeVisible();
    await page.locator('#goods').hover();
    expect([window, await faint(page)]).toEqual([window, []]);
  }
  const offer = { mine: [{ item: 'iron_bar', quantity: 3 }], theirs: [{ item: 'coin', quantity: 5 }] };
  const trade = { state: 'open', with: 'Ana', stage: 'offer', revision: 1, changed: true, noRoom: 'theirs' };
  await tell({
    you: { window: null, trade: { ...trade, ...offer, confirmed: { mine: false, theirs: true } } },
  });
  await expect(page.locator('#trade')).toBeVisible();
  expect(await faint(page)).toEqual([]);
  await tell({ you: { trade: { state: 'cancelled' } } });
  await page.getByRole('button', { name: 'Dar opinião' }).click();
  await expect(page.getByLabel('O que você mais gostou?')).toBeVisible();
  expect(await faint(page)).toEqual([]);

  await page.goto(`${game.url}/opiniao`);
  await expect(page.getByLabel('O que você mais gostou?')).toBeVisible();
  expect(await faint(page)).toEqual([]);
});
