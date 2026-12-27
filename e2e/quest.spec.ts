import { expect, type Page, test } from '@playwright/test';
import pg from 'pg';
import { type Game, startGame } from '../tools/game-server.ts';
import { clickTile, enterAsNewcomer, walk } from './helpers.ts';

let game: Game;
test.beforeEach(async () => {
  test.setTimeout(300_000);
  game = await startGame();
});
test.afterEach(async ({ page }) => {
  await page.close();
  await game.dispose();
});

async function open(page: Page): Promise<void> {
  await page.goto(`${game.url}/?debug`);
  await expect(page.getByText('Conectado', { exact: true })).toBeVisible({ timeout: 30_000 });
}

/** What was done between one visit and the next; the ways of doing it have tests of their own. */
async function meanwhile(page: Page, ...changes: string[]): Promise<void> {
  await page.goto('about:blank');
  const client = new pg.Client(game.databaseUrl);
  await client.connect();
  await expect(async () => {
    const { rowCount } = await client.query('SELECT FROM play_session WHERE ended_at IS NULL');
    expect(rowCount).toBe(0);
  }).toPass({ timeout: 20_000 });
  for (const change of changes) await client.query(change);
  await client.end();
  await open(page);
}
const carrying = (item: string) =>
  `INSERT INTO item_stack (character_id, place, position, item, quantity) VALUES (1, 'inventory', 20, '${item}', 1)`;

async function talk(page: Page): Promise<void> {
  // From where some are born, the panel of the conversation nearby is in front of her.
  await walk(page, { x: 44, y: 48 });
  await clickTile(page, { x: 42, y: 50 }, 15);
  await expect(page.locator('#counter-title')).toHaveText('Quitéria, a faroleira', { timeout: 15_000 });
}
const answer = (page: Page) => page.locator('#goods .answer');
const mark = (page: Page) => page.locator('#names .mark');

test('the last lamp, from the first word to the hood', async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 760 });
  await enterAsNewcomer(page, game.url);
  await open(page);
  await expect(page.getByText('Clique no chão para andar.')).toBeVisible();
  await expect(mark(page)).toHaveText('!');
  await page.locator('#journal-tab').click();
  await expect(page.locator('#journal')).toContainText('Nenhuma missão aceita');

  await talk(page);
  await expect(page.getByText('Clique no chão para andar.')).toBeHidden();
  await expect(page.locator('#goods')).toContainText('última candeia acesa?');
  await page.locator('#counter-close').click();
  await expect(page.locator('#journal')).toContainText('Nenhuma missão aceita');
  await page.locator('#inventory-tab').click();
  await talk(page);
  await answer(page).click();
  // Accepting shows what to do next.
  await expect(page.locator('#journal')).toBeVisible();
  await expect(page.locator('#journal')).toContainText('Lanterna de cobre: 0/1');
  await expect(page.locator('#journal')).toContainText('Mina da Encosta, a nordeste');
  await expect(answer(page)).toBeDisabled();
  await expect(mark(page)).toHaveCount(0);

  await meanwhile(page, carrying('lantern'));
  await expect(mark(page)).toHaveText('?');
  await page.locator('#journal-tab').click();
  await expect(page.locator('#journal')).toContainText('✓ Lanterna de cobre: 1/1');
  await talk(page);
  await answer(page).click();
  await expect(page.locator('#journal')).toContainText('Sardinha assada: 0/1');

  await meanwhile(page, carrying('cooked_sardine'));
  await talk(page);
  await answer(page).click();
  await page.locator('#journal-tab').click();
  await expect(page.locator('#journal')).toContainText('Grumete Afogado: 0/3');

  const filler = `INSERT INTO item_stack (character_id, place, position, item, quantity)
    SELECT 1, 'inventory', free, 'copper_ore', 1 FROM generate_series(0, 27) AS free
    WHERE free NOT IN (SELECT position FROM item_stack WHERE character_id = 1 AND place = 'inventory')`;
  await meanwhile(page, "UPDATE quest_progress SET count = 3 WHERE step = 'courage'", filler);
  await talk(page);
  await answer(page).click();
  await expect(page.locator('#toast')).toContainText('Libere espaço');
  await expect(answer(page)).toBeEnabled();

  // Left by a later version, before going back to this one.
  await meanwhile(page, "UPDATE quest_progress SET step = 'a_step_from_tomorrow'");
  await talk(page);
  await expect(page.locator('#goods')).toContainText('Seu progresso está guardado');
  await expect(answer(page)).toHaveCount(0);
  await page.locator('#journal-tab').click();
  await expect(page.locator('#journal')).toContainText('Seu progresso está guardado');

  await meanwhile(
    page,
    "UPDATE quest_progress SET step = 'courage', count = 3",
    "DELETE FROM item_stack WHERE item = 'copper_ore'",
  );
  await talk(page);
  await answer(page).click();
  await expect(page.locator('#goods')).toContainText('Agora é seu.');
  await expect(answer(page)).toHaveCount(0);
  await expect(mark(page)).toHaveCount(0);
  await expect(page.locator('#inventory').getByRole('button', { name: 'Capuz da Faroleira' })).toBeVisible();
  await expect(page.locator('#inventory').getByRole('button', { name: 'Vintém (135)' })).toBeVisible();
  await page.locator('#journal-tab').click();
  await expect(page.locator('#journal')).toContainText('Concluída.');
  await page.screenshot({ path: test.info().outputPath('done.png') });
});
