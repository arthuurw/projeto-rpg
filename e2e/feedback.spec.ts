import { expect, type Page, test } from '@playwright/test';
import pg from 'pg';
import { type Game, startGame } from '../tools/game-server.ts';
import { enterAsNewcomer } from './helpers.ts';

// Where it is around noon now, so that people can have played for a while today at any time.
const ahead = 12 - new Date().getUTCHours();
process.env.GAME_TIME_ZONE = `Etc/GMT${ahead > 0 ? '-' : '+'}${Math.abs(ahead)}`;

let game: Game;
let client: pg.Client;
test.beforeEach(async () => {
  game = await startGame();
  client = new pg.Client(game.databaseUrl);
  await client.connect();
});
test.afterEach(async ({ page }) => {
  await page.close();
  await client.end();
  await game.dispose();
});

const form = (page: Page) => page.locator('form.feedback');
const liked = (page: Page) => page.getByLabel('O que você mais gostou?');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const answers = async () =>
  (await client.query('SELECT fun, will_return, liked, disliked FROM feedback ORDER BY at')).rows;

test('says what one thinks without leaving the world, and nothing written is lost', async ({ page }) => {
  await enterAsNewcomer(page, game.url);
  await button(page, 'Dar opinião').click();
  await expect(form(page)).toContainText('pode revelar quem é');
  await page.screenshot({ path: test.info().outputPath('form.png') });
  await button(page, 'Enviar').click();
  await expect(form(page).getByRole('alert')).toHaveText('Responda ao menos uma pergunta.');

  await page.getByRole('radio', { name: '4' }).check();
  await page.getByRole('radio', { name: 'Talvez' }).check();
  // Choosing it again takes it back.
  await page.getByRole('radio', { name: 'Talvez' }).click();
  await expect(page.getByRole('radio', { name: 'Talvez' })).not.toBeChecked();
  await liked(page).fill('O farol à noite.');
  await liked(page).press('Enter');
  await liked(page).pressSequentially('E o mar.');

  await client.query('ALTER TABLE feedback RENAME TO away');
  await button(page, 'Enviar').click();
  await expect(form(page).getByRole('alert')).toContainText('O que você escreveu continua aqui.');
  await client.query('ALTER TABLE away RENAME TO feedback');
  // Closed and opened again, it is still there.
  await button(page, 'Fechar').click();
  await button(page, 'Dar opinião').click();
  await expect(liked(page)).toHaveValue('O farol à noite.\nE o mar.');
  await button(page, 'Enviar').click();
  await expect(page.getByText('Obrigado! Sua opinião foi recebida.')).toBeVisible();
  expect(await answers()).toEqual([
    { fun: 4, will_return: null, liked: 'O farol à noite.\nE o mar.', disliked: null },
  ]);
  await button(page, 'Fechar').click();
  await expect(page.getByText('Conectado', { exact: true })).toBeVisible();

  // Answered again from somewhere else, while this one is being written.
  await button(page, 'Dar opinião').click();
  await expect(page.getByRole('radio', { name: '4' })).toBeChecked();
  await page.getByLabel('O que mais atrapalhou').fill('Andar muito.');
  await client.query("UPDATE feedback SET disliked = 'A fila.', at = now()");
  await button(page, 'Enviar').click();
  await expect(form(page).getByRole('alert')).toContainText('Juntamos os textos');
  await button(page, 'Enviar').click();
  await expect(page.getByText('Obrigado! Sua opinião foi recebida.')).toBeVisible();
  expect((await answers())[0]?.disliked).toBe('A fila.\n\nAndar muito.');
});

test('is asked once a day on the way out, already out of the world, and may say no', async ({ page }) => {
  await enterAsNewcomer(page, game.url);
  const playedEnough = () =>
    client.query("UPDATE play_session SET started_at = started_at - interval '21 minutes'");

  await playedEnough();
  await button(page, 'Sair').click();
  await expect(page.getByRole('heading', { name: 'Antes de sair: o que você achou?' })).toBeVisible();
  await expect(page.locator('#world')).toBeHidden();
  await page.screenshot({ path: test.info().outputPath('leaving.png') });
  await expect(async () => {
    expect((await client.query('SELECT FROM play_session WHERE ended_at IS NULL')).rowCount).toBe(0);
  }).toPass({ timeout: 20_000 });
  await liked(page).fill('Só meu.');
  await button(page, 'Agora não').click();
  await expect(page.getByRole('link', { name: 'Entrar com GitHub' })).toBeVisible();

  // The same tab does not keep what the last one here wrote.
  expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
  await page.getByRole('link', { name: 'Entrar com GitHub' }).click();
  await expect(page.getByText('Conectado', { exact: true })).toBeVisible({ timeout: 30_000 });
  await button(page, 'Sair').click();
  await expect(page.getByRole('link', { name: 'Entrar com GitHub' })).toBeVisible();

  await page.getByRole('link', { name: 'Entrar com GitHub' }).click();
  await expect(page.getByText('Conectado', { exact: true })).toBeVisible({ timeout: 30_000 });
  await client.query('UPDATE account SET feedback_declined_on = NULL');
  await button(page, 'Sair').click();
  await page.getByRole('radio', { name: 'Não', exact: true }).check();
  await button(page, 'Enviar e sair').click();
  await expect(page.getByRole('link', { name: 'Entrar com GitHub' })).toBeVisible();
  expect(await answers()).toEqual([{ fun: null, will_return: 'no', liked: null, disliked: null }]);
});

test('what was written is not thrown away, nor sent as someone else', async ({ page, context }) => {
  await enterAsNewcomer(page, game.url);
  await button(page, 'Dar opinião').click();
  await liked(page).fill('Escrito pela Ana.');
  await button(page, 'Fechar').click();
  // Not asked for the time played, but for what is still here.
  await button(page, 'Sair').click();
  await expect(button(page, 'Enviar e sair')).toBeEnabled();
  await expect(liked(page)).toHaveValue('Escrito pela Ana.');

  // Meanwhile somebody else logs in on another tab.
  const other = await context.newPage();
  await context.clearCookies({ name: 'fake_user' });
  await other.goto(`${game.url}/opiniao`);
  await button(other, 'Sair').click();
  await other.getByRole('link', { name: 'Entrar com GitHub' }).click();
  await expect(liked(other)).toHaveValue('');
  await other.close();

  await button(page, 'Enviar e sair').click();
  await expect(form(page).getByRole('alert')).toContainText('Esta não é a conta');
  await expect(liked(page)).toHaveValue('');
  expect(await answers()).toEqual([]);
});

test('a login that ends on the way out says that nothing was sent, and a server that does not answer holds nobody', async ({
  page,
}) => {
  await enterAsNewcomer(page, game.url);
  await button(page, 'Dar opinião').click();
  await liked(page).fill('O farol.');
  await button(page, 'Fechar').click();
  await button(page, 'Sair').click();
  // The form of the way out, once it has what was written.
  await expect(button(page, 'Enviar e sair')).toBeEnabled();
  await expect(liked(page)).toHaveValue('O farol.');
  await client.query('DELETE FROM login_session');
  await button(page, 'Enviar e sair').click();
  await expect(page.getByText('sua opinião ainda não foi enviada')).toBeVisible();
  await page.getByRole('link', { name: 'Entrar com GitHub' }).click();
  await expect(liked(page)).toHaveValue('O farol.');
  await button(page, 'Enviar').click();
  await expect(page.getByText('Obrigado! Sua opinião foi recebida.')).toBeVisible();

  await page.getByRole('link', { name: 'Ir para o jogo' }).click();
  await expect(page.getByText('Conectado', { exact: true })).toBeVisible({ timeout: 30_000 });
  await page.route(/\/(feedback|auth\/logout)$/, () => {});
  const clicked = Date.now();
  const left = page.waitForEvent('framenavigated');
  await button(page, 'Sair').click({ noWaitAfter: true });
  await left;
  expect(Date.now() - clicked).toBeLessThan(20_000);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('whoever stopped playing answers on a page of its own', async ({ page }) => {
  await page.goto(`${game.url}/opiniao`);
  await expect(page.getByText('Seu personagem não entra no mundo.')).toBeVisible();
  await page.getByRole('link', { name: 'Entrar com GitHub' }).click();
  await expect(page).toHaveURL(/\/opiniao$/);
  await liked(page).fill('A história da Quitéria.');
  await page.screenshot({ path: test.info().outputPath('page.png') });

  // The login ends while writing: what was written waits for the next one.
  await client.query('DELETE FROM login_session');
  await button(page, 'Enviar').click();
  await page.getByRole('link', { name: 'Entrar com GitHub' }).click();
  await expect(liked(page)).toHaveValue('A história da Quitéria.');
  await button(page, 'Enviar').click();
  await expect(page.getByText('Obrigado! Sua opinião foi recebida.')).toBeVisible();
  expect((await answers())[0]?.liked).toBe('A história da Quitéria.');
  expect((await client.query('SELECT FROM play_session')).rowCount).toBe(0);
});

test('leaving while the world is still being drawn for the first time stops the drawing', async ({
  page,
}) => {
  await enterAsNewcomer(page, game.url);
  await button(page, 'Dar opinião').click();
  await liked(page).fill('O farol.');
  await page.addInitScript(() => {
    const { drawElements } = WebGL2RenderingContext.prototype;
    Object.assign(window, { drawings: 0 });
    WebGL2RenderingContext.prototype.drawElements = function (...how) {
      const drawings = Reflect.get(window, 'drawings') + 1;
      Object.assign(window, { drawings });
      // Between the first drawing and the connection, faster than anybody could.
      if (drawings === 1) document.getElementById('logout')?.click();
      drawElements.apply(this, how);
    };
  });
  await page.reload();
  await expect(button(page, 'Enviar e sair')).toBeEnabled({ timeout: 30_000 });
  const drawings = () => page.evaluate(() => Number(Reflect.get(window, 'drawings')));
  const before = await drawings();
  expect(before).toBeGreaterThan(0);
  await liked(page).fill('O farol à noite.');
  await page.waitForTimeout(1500);
  expect(await drawings()).toBe(before);
});
