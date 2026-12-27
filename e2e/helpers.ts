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

interface Tile {
  x: number;
  y: number;
}

/** Clicks on a tile of the world; the page has to be open with `?debug`. */
export async function clickTile(page: Page, tile: Tile, above = 0): Promise<void> {
  const find = (): Promise<Tile> =>
    page.evaluate((t) => {
      const { x, y } = Reflect.get(window, 'rpg').screenOf(t);
      return { x: Math.round(x), y: Math.round(y) };
    }, tile);
  // The camera glides after the player, and a tile found on the way is somewhere else by the click.
  let at = await find();
  await expect(async () => {
    const before = at;
    await page.waitForTimeout(250);
    at = await find();
    expect(at).toEqual(before);
  }).toPass({ timeout: 20_000 });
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
