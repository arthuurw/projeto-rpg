import { expect, type Page } from '@playwright/test';

let characters = 0;

/** Logs in through the fake provider and creates a character, as a new person would. */
export async function enterAsNewcomer(page: Page, address: string, name?: string): Promise<string> {
  const chosen = name ?? `Visitante ${++characters}`;
  await page.goto(address);
  await page.getByRole('link', { name: 'Entrar com GitHub' }).click();
  await page.getByLabel('Nome do seu personagem').fill(chosen);
  await page.getByRole('button', { name: 'Criar personagem' }).click();
  await expect(page.getByText('Conectado', { exact: true })).toBeVisible({ timeout: 30_000 });
  return chosen;
}

/** The same, and then comes back with `?debug`, which the login leaves out; the page can be asked about itself. */
export async function enterToLook(page: Page, address: string, name?: string): Promise<string> {
  const chosen = await enterAsNewcomer(page, address, name);
  await page.goto(`${address}/?debug`);
  await inTheWorld(page);
  return chosen;
}

/** Waits for the world as long as `enterAsNewcomer` does, and more: here two pages may be drawing at once. */
export async function inTheWorld(page: Page): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => Boolean(Reflect.get(window, 'rpg')?.state.self)), { timeout: 60_000 })
    .toBe(true);
}

interface Tile {
  x: number;
  y: number;
}

/**
 * Where something is on the screen once the camera has stopped. By frames, and not by the clock: where the
 * world is drawn at two of them per second, two looks in the same frame are always the same.
 */
export async function atRest(page: Page, find: () => Promise<Tile>): Promise<Tile> {
  let at = await find();
  await expect(async () => {
    const before = at;
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          let left = 3;
          const next = () => (left-- > 0 ? requestAnimationFrame(next) : resolve());
          next();
        }),
    );
    at = await find();
    expect(at).toEqual(before);
  }).toPass({ timeout: 30_000 });
  return at;
}

/** Clicks on a tile of the world; the page has to be open with `?debug`. */
export async function clickTile(page: Page, tile: Tile, above = 0): Promise<void> {
  // The camera glides after the player, and a tile found on the way is somewhere else by the click.
  const at = await atRest(page, () =>
    page.evaluate((t) => {
      const { x, y } = Reflect.get(window, 'rpg').screenOf(t);
      return { x: Math.round(x), y: Math.round(y) };
    }, tile),
  );
  await page.mouse.click(at.x, at.y - above);
}

export function whereIs(page: Page): Promise<Tile> {
  return page.evaluate(() => {
    const { x, y } = Reflect.get(window, 'rpg').state.self;
    return { x, y };
  });
}

/** Goes to a tile however far it is; clicking all the way there is for the tests about walking. */
export async function walk(page: Page, target: Tile): Promise<void> {
  await expect(async () => {
    const from = await whereIs(page);
    await page.evaluate((t) => Reflect.get(window, 'rpg').orders.go({ action: 'walk', target: t }), target);
    const steps = Math.max(Math.abs(target.x - from.x), Math.abs(target.y - from.y));
    await expect.poll(() => whereIs(page), { timeout: 5000 + steps * 600 }).toEqual(target);
  }).toPass({ timeout: 90_000 });
}
