import { type Browser, type BrowserContext, expect, type Page, test } from '@playwright/test';
import { type Game, startGame } from '../tools/game-server.ts';
import { clickTile, enterAsNewcomer, walk } from './helpers.ts';

interface Tile {
  x: number;
  y: number;
}
/** What the page exposes with `?debug`. */
interface Debug {
  screenOf(tile: Tile): Tile;
  ground: { seaSeconds: number; details: number };
  state: { selfId: string; self?: Tile; entities: Map<string, Tile & { monster: string | null }> };
}

let server: Game;
let contexts: BrowserContext[] = [];
let errors: string[] = [];
test.beforeEach(async () => {
  server = await startGame();
});
test.afterEach(async () => {
  // Every open page keeps drawing, and here the processor does the graphics card's work.
  await Promise.all(contexts.map((context) => context.close()));
  contexts = [];
  // Besides a server that is away on purpose, the browser reports the 401 of `/me` before the login.
  expect(errors.filter((text) => !/ERR_CONNECTION_REFUSED|401 \(Unauthorized\)/.test(text))).toEqual([]);
  errors = [];
  await server.dispose();
});

/** A separate person, with their own browser session. */
async function join(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ locale: 'pt-BR', viewport: { width: 800, height: 600 } });
  contexts.push(context);
  const page = await context.newPage();
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  await enterAsNewcomer(page, server.url);
  await page.goto(`${server.url}/?debug`);
  await expect(page.getByText('Conectado', { exact: true })).toBeVisible({ timeout: 30_000 });
  return page;
}

const selfTile = (page: Page) =>
  page.evaluate(() => {
    const { self } = (Reflect.get(window, 'rpg') as Debug).state;
    return self ? { x: self.x, y: self.y } : null;
  });

/** Close to the middle of the screen, where no panel, nor Quitéria, is in front of it. */
async function threeStepsAside(page: Page): Promise<Tile> {
  const here = await selfTile(page);
  if (!here) throw new Error('not in the world');
  return { x: here.x > 45 ? here.x - 3 : here.x + 3, y: here.y };
}

/** Where the people in sight are; the drowned may wander close to the plaza. */
const tilesSeen = (page: Page) =>
  page.evaluate(() =>
    [...(Reflect.get(window, 'rpg') as Debug).state.entities]
      .filter(([, { monster }]) => !monster)
      .map(([id, { x, y }]) => ({ id, x, y })),
  );

test('two people walk the same world and see each other', async ({ browser }) => {
  const ana = await join(browser);
  const bia = await join(browser);
  await expect(ana.locator('#region')).toHaveText('Porto Candeia');
  await expect.poll(async () => (await tilesSeen(ana)).length).toBe(2);

  const target = await threeStepsAside(ana);
  await clickTile(ana, target);
  await expect.poll(() => selfTile(ana), { timeout: 10_000 }).toEqual(target);
  await expect.poll(async () => (await tilesSeen(bia)).map(({ x, y }) => ({ x, y }))).toContainEqual(target);

  await bia.context().close();
  await expect.poll(async () => (await tilesSeen(ana)).length).toBe(1);
});

test('a click on a building walks up to it', async ({ browser }) => {
  const page = await join(browser);
  // Seen from the side, the click lands on the far half of the well, and the closest place is beside it.
  await walk(page, { x: 45, y: 47 });
  await clickTile(page, { x: 45, y: 42 });
  await expect.poll(() => selfTile(page), { timeout: 10_000 }).toMatchObject({ y: 44 });
  await page.waitForTimeout(1500);
  expect(await selfTile(page)).toMatchObject({ y: 44 });
});

test('the sea moves without leaps, and there are things on the ground', async ({ browser }) => {
  const page = await join(browser);
  const ground = () => page.evaluate(() => ({ ...(Reflect.get(window, 'rpg') as Debug).ground }));
  await expect.poll(async () => (await ground()).details).toBeGreaterThan(50);
  const { seaSeconds } = await ground();
  await expect.poll(async () => (await ground()).seaSeconds).toBeGreaterThan(seaSeconds);

  /** How far the sea went while the page drew nothing for 3 seconds, as a hidden one does. */
  const leap = await page.evaluate(async () => {
    const { ground } = Reflect.get(window, 'rpg') as Debug;
    const before = ground.seaSeconds;
    const until = performance.now() + 3000;
    while (performance.now() < until);
    for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
    return ground.seaSeconds - before;
  });
  expect(leap).toBeGreaterThan(0);
  expect(leap).toBeLessThan(1);
});

test('the camera turns, zooms, and clicks still land on the right tile', async ({ browser }) => {
  const page = await join(browser);
  const mark = () => page.evaluate(() => (Reflect.get(window, 'rpg') as Debug).screenOf({ x: 45, y: 55 }));
  const start = await mark();
  await page.mouse.move(500, 300);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(300, 300, { steps: 5 });
  await page.mouse.up({ button: 'middle' });
  await expect.poll(async () => Math.abs((await mark()).x - start.x)).toBeGreaterThan(50);

  /** Width of the plaza on screen: shrinks as the camera moves away, wherever it is looking from. */
  const plazaWidth = () =>
    page.evaluate(() => {
      const { screenOf } = Reflect.get(window, 'rpg') as Debug;
      const [west, east] = [screenOf({ x: 40, y: 47 }), screenOf({ x: 50, y: 47 })];
      return Math.hypot(east.x - west.x, east.y - west.y);
    });
  await page.waitForTimeout(500);
  const near = await plazaWidth();
  await page.mouse.wheel(0, 600);
  await expect.poll(plazaWidth).toBeLessThan(near * 0.95);
  await page.waitForTimeout(500);
  const zoomed = await mark();
  await page.keyboard.down('ArrowRight');
  await expect
    .poll(async () => {
      const { x, y } = await mark();
      return Math.hypot(x - zoomed.x, y - zoomed.y);
    })
    .toBeGreaterThan(30);
  await page.keyboard.up('ArrowRight');
  await page.waitForTimeout(500);

  const target = await threeStepsAside(page);
  await clickTile(page, target);
  await expect.poll(() => selfTile(page), { timeout: 10_000 }).toEqual(target);
});

test('comes back to a clean world after the server restarts', async ({ browser }) => {
  const page = await join(browser);
  await server.stop();
  await expect(page.getByText('Sem conexão. Tentando de novo…')).toBeVisible();
  await expect(page.locator('#world')).toBeVisible();
  await server.restart();
  await expect(page.getByText('Conectado', { exact: true })).toBeVisible({ timeout: 15_000 });
  expect(await tilesSeen(page)).toHaveLength(1);
});

test('the first load is light and the second reuses the models', async ({ browser }) => {
  const context = await browser.newContext();
  contexts.push(context);
  const page = await context.newPage();
  const client = await context.newCDPSession(page);
  await client.send('Network.enable');
  let bytes = 0;
  client.on('Network.loadingFinished', ({ encodedDataLength }) => {
    bytes += encodedDataLength;
  });
  await enterAsNewcomer(page, server.url);
  expect(bytes).toBeGreaterThan(1_000_000);
  expect(bytes).toBeLessThan(30 * 1024 * 1024);

  bytes = 0;
  await page.goto(server.url);
  await expect(page.getByText('Conectado', { exact: true })).toBeVisible({ timeout: 30_000 });
  expect(bytes).toBeLessThan(50_000);
});
