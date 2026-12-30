import { expect, type Page, test } from '@playwright/test';
import { type Game, startGame } from '../tools/game-server.ts';
import { clickTile, enterAsNewcomer, whereIs } from './helpers.ts';

let game: Game;
test.beforeEach(async () => {
  game = await startGame();
});
test.afterEach(async ({ page }) => {
  await page.close();
  await game.dispose();
});

interface Heard {
  state: string;
  played: Record<string, number>;
  sides: Record<string, number>;
  sea: number;
  town: number;
  coast: number;
}
const heard = (page: Page) => page.evaluate(() => structuredClone(Reflect.get(window, 'rpg').sound as Heard));

/** The world as someone finds it on coming back: with the page open, and nothing touched yet. */
async function comeBack(page: Page): Promise<void> {
  await page.goto(`${game.url}/?debug`);
  await expect(page.getByText('Conectado', { exact: true })).toBeVisible({ timeout: 30_000 });
}

/** Beside the player, on the side where nobody stands. */
async function step(page: Page): Promise<void> {
  const { x, y } = await whereIs(page);
  await clickTile(page, { x: x > 45 ? x - 3 : x + 3, y });
}

test('the world is silent until the first click, and then it is heard as loud as one likes', async ({
  page,
}) => {
  const asked: string[] = [];
  page.on('request', (request) => request.url().includes('.mp3') && asked.push(request.url()));
  await enterAsNewcomer(page, game.url);
  await comeBack(page);
  const volume = page.getByRole('slider', { name: 'Volume' });
  const mute = page.getByRole('button', { name: 'Sem som' });
  await expect(volume).toHaveValue('50');
  await expect(mute).toHaveAttribute('aria-pressed', 'false');
  // Something happens in front of whoever has not touched the page.
  await page.evaluate(() => {
    const { state } = Reflect.get(window, 'rpg');
    const hit = { by: state.selfId, target: state.selfId, damage: 1, health: 9, max: 10 };
    state.apply({ type: 'tick', tick: state.tick, enter: [], move: [], leave: [], hits: [hit] });
  });
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'rpg').state.noises.length)).toBe(0);
  expect(await heard(page)).toMatchObject({ state: 'off', played: {} });
  asked.length = 0;

  await expect(async () => {
    await step(page);
    await expect.poll(async () => (await heard(page)).played.step_hard ?? 0).toBeGreaterThan(0);
  }).toPass({ timeout: 60_000 });
  expect(await heard(page)).toMatchObject({ state: 'running', town: 1, coast: 0 });
  expect(asked).toHaveLength(2);

  // As the browser tells a page that it is hidden. What goes on meanwhile is not heard later either.
  const hide = (hidden: boolean) =>
    page.evaluate((value) => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => value });
      document.dispatchEvent(new Event('visibilitychange'));
      if (!value) return;
      const { state } = Reflect.get(window, 'rpg');
      const hit = { by: state.selfId, target: state.selfId, damage: 1, health: 9, max: 10 };
      state.apply({ type: 'tick', tick: state.tick, enter: [], move: [], leave: [], hits: [hit] });
    }, hidden);
  await hide(true);
  await expect.poll(async () => (await heard(page)).state).toBe('suspended');
  await hide(false);
  await expect.poll(async () => (await heard(page)).state).toBe('running');
  expect((await heard(page)).played.punch).toBeUndefined();

  await mute.click();
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  const before = (await heard(page)).played;
  const from = await whereIs(page);
  await step(page);
  await expect.poll(() => whereIs(page)).not.toEqual(from);
  await page.waitForTimeout(1500);
  expect((await heard(page)).played).toEqual(before);

  // Moving the slider is asking to hear it, and both are remembered.
  await volume.fill('20');
  await expect(mute).toHaveAttribute('aria-pressed', 'false');
  await mute.click();
  await comeBack(page);
  await expect(volume).toHaveValue('20');
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
});

test('a page that is no longer in the world is silent', async ({ page }) => {
  await enterAsNewcomer(page, game.url);
  await comeBack(page);
  await step(page);
  await expect.poll(async () => (await heard(page)).state).toBe('running');
  const other = await page.context().newPage();
  await comeBack(other);
  await expect(page.locator('#notice')).toContainText('foi aberto em outro lugar', { timeout: 30_000 });
  await expect.poll(async () => (await heard(page)).state).toBe('off');
  await other.close();
});

test('the game goes on without sounds, and asks for them again', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await enterAsNewcomer(page, game.url);
  await page.route('**/*.mp3', (route) => route.abort());
  await comeBack(page);
  const from = await whereIs(page);
  await step(page);
  await expect.poll(() => whereIs(page)).not.toEqual(from);
  expect((await heard(page)).played).toEqual({});

  await page.unroute('**/*.mp3');
  await expect(async () => {
    await step(page);
    await expect.poll(async () => (await heard(page)).played.step_hard ?? 0).toBeGreaterThan(0);
  }).toPass({ timeout: 60_000 });
  expect(errors).toEqual([]);
});

test('what happens to the player is heard: somebody speaking, and dying', async ({ page, browser }) => {
  await enterAsNewcomer(page, game.url);
  await comeBack(page);
  await step(page);
  await expect.poll(async () => (await heard(page)).state).toBe('running');

  const context = await browser.newContext({ locale: 'pt-BR' });
  const other = await context.newPage();
  await enterAsNewcomer(other, game.url);
  await expect(async () => {
    await other.locator('#world').press('Enter');
    await other.keyboard.type('oi');
    await other.keyboard.press('Enter');
    await expect.poll(async () => (await heard(page)).played.said ?? 0, { timeout: 3000 }).toBeGreaterThan(0);
  }).toPass({ timeout: 60_000 });
  await context.close();

  // As the server tells a page that its player fell.
  await page.evaluate(() => {
    const { state } = Reflect.get(window, 'rpg');
    const you = { health: { now: 0, max: state.health.max } };
    state.apply({ type: 'tick', tick: state.tick, enter: [], move: [], leave: [], you });
  });
  await expect.poll(async () => (await heard(page)).played.death ?? 0).toBe(1);
});

test('what is to the right on the screen is heard to the right', async ({ page }) => {
  await enterAsNewcomer(page, game.url);
  await comeBack(page);
  await step(page);
  await expect.poll(async () => (await heard(page)).state).toBe('running');
  // Someone at work some tiles east, as the server would tell of them.
  const across = await page.evaluate(() => {
    const { state, screenOf } = Reflect.get(window, 'rpg');
    const { x, y } = state.self;
    const look = { weapon: null, shield: null, head: null, body: null, appearance: null, doing: 'mining' };
    const enter = [{ id: 'far', kind: 'player', name: 'Longe', x: x + 8, y, look }];
    state.apply({ type: 'tick', tick: state.tick, enter, move: [], leave: [] });
    return screenOf({ x: x + 8, y }).x - screenOf({ x, y }).x;
  });
  expect(across).toBeGreaterThan(0);
  await expect.poll(async () => (await heard(page)).sides.mining ?? 0).toBeGreaterThan(0.2);
});
