import { spawnSync } from 'node:child_process';
import { type Browser, type BrowserContext, expect, type Page, test } from '@playwright/test';
import { type Game, startGame } from '../tools/game-server.ts';
import { enterAsNewcomer, walk } from './helpers.ts';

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

async function newcomer(browser: Browser, name: string): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 1200, height: 760 } });
  contexts.push(context);
  const page = await context.newPage();
  await enterAsNewcomer(page, game.url, name);
  await page.goto(`${game.url}/?debug`);
  await expect(page.getByText('Conectado', { exact: true })).toBeVisible({ timeout: 30_000 });
  return page;
}

const carried = (page: Page, name: string | RegExp) =>
  page.locator('#inventory').getByRole('button', { name });
const say = async (page: Page, text: string) => {
  await page.locator('#world').press('Enter');
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
};
const operator = (...args: string[]) =>
  spawnSync(process.execPath, ['apps/server/src/operator.ts', ...args], {
    env: { ...process.env, DATABASE_URL: game.databaseUrl },
    encoding: 'utf8',
  });

test('two people talk, trade in two stages, and one is reported and silenced', async ({ browser }) => {
  const ana = await newcomer(browser, 'Ana');
  const bia = await newcomer(browser, 'Bia');
  await walk(ana, { x: 44, y: 46 });
  await walk(bia, { x: 47, y: 46 });

  await say(ana, '<b>oi</b>, quer trocar?');
  await expect(bia.locator('#chat-lines')).toHaveText('Ana: <b>oi</b>, quer trocar?');
  await expect(bia.locator('#names .speech')).toHaveText('<b>oi</b>, quer trocar?');
  expect(await bia.locator('#chat-lines b').count()).toBe(0);

  // The right button over the person, not over the ground.
  await expect(async () => {
    const box = await ana.locator('#names .player', { hasText: 'Bia' }).boundingBox();
    if (!box) throw new Error('Bia is out of sight');
    await ana.mouse.click(box.x + box.width / 2, box.y + box.height + 25, { button: 'right' });
    await expect(ana.locator('#menu')).toContainText('Bia', { timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  await ana.locator('#menu').getByRole('button', { name: 'Trocar itens' }).click();
  await expect(bia.locator('#asked')).toContainText('Ana quer trocar itens com você.');
  await bia.locator('#asked-yes').click();
  await expect(ana.locator('#trade-title')).toHaveText('Troca com Bia');
  await expect(bia.locator('#trade-title')).toHaveText('Troca com Ana');
  // On a phone it stays beside the panel, and everything in it stays inside.
  const large = bia.viewportSize();
  await bia.setViewportSize({ width: 390, height: 844 });
  const room = await bia.evaluate(() => {
    const boxOf = (id: string) => document.getElementById(id)?.getBoundingClientRect() as DOMRect;
    const trade = document.getElementById('trade') as HTMLElement;
    return {
      gap: boxOf('surroundings').left - boxOf('trade').right,
      spill: trade.scrollWidth - trade.clientWidth,
    };
  });
  expect(room.gap).toBeGreaterThanOrEqual(0);
  expect(room.spill).toBeLessThanOrEqual(0);
  if (large) await bia.setViewportSize(large);

  await carried(ana, /Vintém/).click({ button: 'right' });
  await ana.locator('#menu').getByRole('button', { name: 'Oferecer 10' }).click();
  await expect(bia.locator('#trade-theirs')).toContainText('Vintém (10)');
  await expect(bia.locator('#trade-theirs-box')).toHaveClass('changed');
  await expect(bia.locator('#trade-confirm')).toBeDisabled();
  await carried(bia, 'Faca de convés').click();
  await expect(ana.locator('#trade-theirs')).toContainText('Faca de convés (1)');
  await expect(ana.locator('#trade-theirs-value')).toHaveText('Valor de referência: 8');

  await ana.locator('#trade-confirm').click();
  await expect(ana.locator('#trade-hint')).toHaveText('Esperando a outra pessoa confirmar…');
  // A change at the last moment undoes it and is pointed out.
  await ana.locator('#trade-mine button').first().click();
  await expect(bia.locator('#trade-hint')).toHaveText('A oferta mudou. Confira de novo.');
  // Nor does confirming right after hide it.
  await ana.locator('#trade-confirm').click();
  await expect(ana.locator('#trade-hint')).toHaveText('Esperando a outra pessoa confirmar…');
  await expect(bia.locator('#trade-theirs-box')).toHaveClass('changed');
  await carried(ana, /Vintém/).click({ button: 'right' });
  await ana.locator('#menu').getByRole('button', { name: 'Oferecer 5' }).click();
  await expect(bia.locator('#trade-theirs')).toContainText('Vintém (5)');

  for (const page of [ana, bia]) await page.locator('#trade-confirm').click();
  for (const page of [ana, bia]) await expect(page.locator('#trade-confirm')).toHaveText('Trocar agora');
  await ana.locator('#trade-back').click();
  await expect(bia.locator('#trade-confirm')).toHaveText('Confirmar');
  await expect(ana.locator('#trade-back')).toBeHidden();
  for (const page of [ana, bia]) await page.locator('#trade-confirm').click();
  for (const page of [ana, bia]) await expect(page.locator('#trade-confirm')).toHaveText('Trocar agora');
  for (const page of [ana, bia]) await page.locator('#trade-confirm').click();
  await expect(ana.locator('#toast')).toHaveText('Troca concluída.');
  await expect(carried(ana, 'Vintém (20)')).toBeVisible();
  await expect(carried(ana, 'Faca de convés')).toHaveCount(2);
  await expect(carried(bia, 'Vintém (30)')).toBeVisible();
  await expect(ana.locator('#trade')).toBeHidden();

  // From the history, which works also for whoever is no longer around.
  await bia.locator('#chat-lines').getByRole('button', { name: 'Ana' }).click();
  await bia.locator('#menu').getByRole('button', { name: 'Denunciar: ofensa' }).click();
  await expect(bia.locator('#toast')).toHaveText('Denúncia registrada. Obrigado por avisar.');
  expect(operator('reports').stdout).toMatch(/abuse: "Ana", reported by "Bia"\n.*quer trocar\?/);

  expect(operator('mute', 'Ana', '--hours', '1').status).toBe(0);
  await ana.reload();
  await expect(ana.getByText('Conectado', { exact: true })).toBeVisible({ timeout: 30_000 });
  await say(ana, 'ainda aqui');
  await expect(ana.locator('#toast')).toHaveText(
    /^Você está impedido de falar\. Até \d\d\/\d\d\/\d{4}, \d\d:\d\d\.$/,
  );
  await expect(bia.locator('#chat-lines')).not.toContainText('ainda aqui');
});

test('a trade ends when one walks away, and a ban says until when', async ({ browser }) => {
  const ana = await newcomer(browser, 'Ana');
  const bia = await newcomer(browser, 'Bia');
  await say(bia, 'oi');
  await ana.locator('#chat-lines').getByRole('button', { name: 'Bia' }).click();
  await ana.locator('#menu').getByRole('button', { name: 'Trocar itens' }).click();
  await bia.locator('#asked-yes').click();
  await expect(ana.locator('#trade')).toBeVisible();
  await walk(bia, { x: 40, y: 48 });
  await expect(ana.locator('#toast')).toHaveText('A troca foi encerrada. Nada mudou de mãos.');
  await expect(ana.locator('#trade')).toBeHidden();

  expect(operator('ban', 'Bia').status).toBe(0);
  await expect(bia.locator('#notice')).toContainText('Esta conta está suspensa. Sem prazo para acabar.', {
    timeout: 30_000,
  });
  await bia.locator('#reload').click();
  await expect(bia.locator('#notice')).toContainText('Esta conta está suspensa.', { timeout: 30_000 });
});
