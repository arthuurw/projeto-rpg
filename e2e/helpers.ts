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
  const { x, y } = await page.evaluate((t) => Reflect.get(window, 'rpg').screenOf(t), tile);
  await page.mouse.click(x, y - above);
}

export function whereIs(page: Page): Promise<Tile> {
  return page.evaluate(() => {
    const { x, y } = Reflect.get(window, 'rpg').state.self;
    return { x, y };
  });
}

/** Walks through each of the stops, clicking as far as the screen shows at a time. */
export async function walk(page: Page, ...stops: Tile[]): Promise<void> {
  for (const stop of stops) {
    await expect(async () => {
      const at = await whereIs(page);
      const reach = (distance: number, most: number) => Math.max(-most, Math.min(most, distance));
      const next = { x: at.x + reach(stop.x - at.x, 6), y: at.y + reach(stop.y - at.y, 4) };
      if (next.x !== at.x || next.y !== at.y) await clickTile(page, next);
      await expect.poll(() => whereIs(page), { timeout: 6000 }).toEqual(next);
      expect(next).toEqual(stop);
    }).toPass({ timeout: 90_000 });
  }
}
