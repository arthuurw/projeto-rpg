import { type Browser, type BrowserContext, expect, type Page, test } from '@playwright/test';
import pg from 'pg';
import { type Game, startGame } from '../tools/game-server.ts';
import { atRest, enterAsNewcomer } from './helpers.ts';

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

/** Someone new whose character is put where the test needs it, instead of walking there. */
async function someoneAt(
  browser: Browser,
  name: string,
  x: number,
  y: number,
  health: number | null = null,
  things = 5,
) {
  const context = await browser.newContext({ viewport: { width: 1200, height: 760 } });
  contexts.push(context);
  const page = await context.newPage();
  await enterAsNewcomer(page, game.url, name);
  await page.goto('about:blank');
  const client = new pg.Client(game.databaseUrl);
  await client.connect();
  await expect(async () => {
    const { rowCount } = await client.query(
      'SELECT FROM play_session s JOIN character c ON c.id = character_id WHERE ended_at IS NULL AND name = $1',
      [name],
    );
    expect(rowCount).toBe(0);
  }).toPass({ timeout: 20_000 });
  await client.query('UPDATE character SET x = $2, y = $3, health = $4 WHERE name = $1', [
    name,
    x,
    y,
    health,
  ]);
  // Only the first ones are left to them; nothing here looks at the books.
  await client.query('DELETE FROM item_stack WHERE position >= $1', [things]);
  await client.end();
  await page.goto(`${game.url}/?debug`);
  await expect(page.getByText('Conectado', { exact: true })).toBeVisible({ timeout: 30_000 });
  return page;
}

const carried = (page: Page, name: string | RegExp) =>
  page.locator('#inventory').getByRole('button', { name });

/** Clicks on the closest monster; they wander, so it may take more than one try. */
async function attackNearest(page: Page): Promise<void> {
  await expect(async () => {
    const at = await page.evaluate(() => {
      const { state, screenOf } = Reflect.get(window, 'rpg');
      const { x, y } = state.self;
      const monsters = [...state.entities.values()].filter(({ monster }) => monster);
      const far = (other: { x: number; y: number }) => Math.hypot(other.x - x, other.y - y);
      const [closest] = monsters.sort((a, b) => far(a) - far(b));
      return screenOf(closest.motion);
    });
    await page.mouse.click(at.x, at.y - 15);
    await expect(page.locator('#names .damage, #names .miss').first()).toBeVisible({ timeout: 6000 });
  }).toPass({ timeout: 60_000 });
}

test('a monster does not get in the way of what lies at its feet, standing or fallen', async ({
  browser,
}) => {
  // In the plaza, where no other monster comes.
  const ana = await someoneAt(browser, 'Ana', 45, 50);
  const lying = ana.locator('#names .item').filter({ hasText: 'Pão' });
  const drop = async () => {
    await carried(ana, 'Pão').first().click({ button: 'right' });
    await ana.locator('#menu').getByRole('button', { name: 'Largar', exact: true }).click();
    await expect(lying).toBeVisible();
  };
  const tell = (change: object) =>
    ana.evaluate((news) => {
      const { state } = Reflect.get(window, 'rpg');
      state.apply({ type: 'tick', tick: state.tick, enter: [], move: [], leave: [], ...news });
    }, change);
  const take = async () => {
    const box = await lying.boundingBox();
    if (!box) throw new Error('out of sight');
    await ana.mouse.click(box.x + box.width / 2, box.y + box.height + 14);
    await expect(lying).toBeHidden({ timeout: 10_000 });
  };
  const monster = { id: 'm-test', kind: 'monster', monster: 'drowned_deckhand', health: 6 };

  await drop();
  // One tile nearer to the camera than the bread, so that its body covers it.
  await tell({ enter: [{ ...monster, x: 45, y: 51 }] });
  await expect(ana.locator('#names .monster')).toBeVisible();
  await take();

  await drop();
  const blow = { by: 'x', target: monster.id, damage: 6, health: 0, max: 6 };
  await tell({ hits: [blow], leave: [monster.id] });
  await take();
});

test('a blow is felt by those in it, and seen by the others', async ({ browser }) => {
  // In the plaza, where no other monster comes.
  const ana = await someoneAt(browser, 'Ana', 45, 50);
  const monster = { id: 'm-test', kind: 'monster', monster: 'drowned_deckhand', health: 6, x: 45, y: 52 };
  /**
   * Has the page hear of some blows, and returns what they set off, where a mark of the world was meanwhile and
   * what was written in sight. It looks at every frame: the numbers are gone in four of the slowest.
   */
  const strike = (...changes: object[]) =>
    ana.evaluate(async (all) => {
      const { state, effects, screenOf } = Reflect.get(window, 'rpg');
      const before = { ...effects };
      const places = new Set<string>();
      const read = new Set<string>();
      for (const news of all)
        state.apply({ type: 'tick', tick: state.tick, enter: [], move: [], leave: [], ...news });
      for (let i = 0; i < 4; i++) {
        await new Promise(requestAnimationFrame);
        places.add(JSON.stringify(screenOf({ x: 45, y: 47 })));
        for (const label of document.querySelectorAll('#names .damage, #names .miss')) {
          const { left, top } = label.getBoundingClientRect();
          if (left > 0 && top > 0 && left < innerWidth && top < innerHeight) read.add(label.textContent);
        }
      }
      const { flashes, sparks, shakes } = effects;
      return {
        flashes: flashes - before.flashes,
        sparks: sparks > before.sparks,
        shakes: shakes - before.shakes,
        places: places.size,
        read: [...read],
      };
    }, changes);
  const self = await ana.evaluate(() => Reflect.get(window, 'rpg').state.selfId);
  const blow = { by: 'x', target: monster.id, damage: 1, health: 4, max: 6 };
  const landed = { flashes: 1, sparks: true, shakes: 0, places: 1 };
  await atRest(ana, () => ana.evaluate(() => Reflect.get(window, 'rpg').screenOf({ x: 45, y: 47 })));

  // Hit in the very tick it came into sight, before it was ever drawn. Each blow has a number of its own.
  expect(await strike({ enter: [monster], hits: [blow] })).toEqual({ ...landed, read: ['1'] });
  expect(await strike({ hits: [{ ...blow, by: self, damage: 0 }] })).toMatchObject({
    flashes: 0,
    sparks: false,
    shakes: 0,
    read: expect.arrayContaining(['errou']),
  });

  const given = await strike({ hits: [{ ...blow, by: self, damage: 2 }] });
  expect(given).toMatchObject({ ...landed, shakes: 1, read: expect.arrayContaining(['2']) });
  const taken = await strike({ hits: [{ ...blow, by: monster.id, target: self, damage: 3, max: 10 }] });
  expect(taken).toMatchObject({ ...landed, shakes: 1, read: expect.arrayContaining(['3']) });
  await ana.emulateMedia({ reducedMotion: 'reduce' });
  const calm = await strike({ hits: [{ ...blow, by: self, damage: 4 }] });
  expect(calm).toMatchObject({ ...landed, read: expect.arrayContaining(['4']) });

  // Between two frames of a slow page: someone comes into sight and falls,
  const passing = { ...monster, id: 'm-passing', x: 47 };
  const last = { ...blow, target: passing.id, damage: 5, health: 0 };
  const passed = await strike({ enter: [passing] }, { hits: [last], leave: [passing.id] });
  expect(passed).toMatchObject({ ...landed, read: expect.arrayContaining(['5']) });
  // and the player falls far away and wakes up in town, where the camera already is.
  const me = {
    id: self,
    kind: 'player',
    name: 'Ana',
    look: { weapon: null, shield: null, head: null, body: null, doing: null, appearance: null },
  };
  await strike({ enter: [{ ...me, x: 70, y: 20 }], leave: [self] });
  await expect(ana.locator('#region')).toHaveText('Mina da Encosta');
  const death = { hits: [{ ...blow, by: monster.id, target: self, damage: 6, health: 0, max: 10 }] };
  const fell = await strike(death, { enter: [{ ...me, x: 45, y: 50 }], leave: [self] });
  expect(fell.read).toContain('6');
});

test('beats one of the drowned and takes what it left', async ({ browser }) => {
  const ana = await someoneAt(browser, 'Ana', 65, 46);
  await expect(ana.locator('#toast')).toBeEmpty();
  await expect(ana.locator('#health-text')).toHaveText('10 / 10');
  await expect(ana.locator('#names .monster').first()).toContainText('Grumete Afogado (nível 1)');
  await carried(ana, 'Faca de convés').click();
  await ana.locator('#styles').getByRole('button', { name: 'Força' }).click();
  await expect(ana.locator('#styles').getByRole('button', { name: 'Força' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await attackNearest(ana);
  await expect(ana.locator('#names meter').first()).toBeVisible();
  await expect(ana.locator('#gains')).toContainText('Força', { timeout: 60_000 });
  const loot = ana.locator('#names .item').filter({ hasText: 'Vintém' });
  await expect(loot).toBeVisible({ timeout: 120_000 });
  await expect(async () => {
    const box = await loot.boundingBox();
    if (!box) throw new Error('out of sight');
    await ana.mouse.click(box.x + box.width / 2, box.y + box.height + 14);
    await expect(loot).toBeHidden({ timeout: 6000 });
  }).toPass({ timeout: 60_000 });
  await expect(carried(ana, /Vintém \((2[7-9]|3\d)\)/)).toBeVisible();
});

test('falls, wakes up in town and goes back for the rest', async ({ browser }) => {
  const ana = await someoneAt(browser, 'Ana', 70, 40, 0);
  await expect(ana.locator('#graves li')).toContainText('Seu túmulo: Charco dos Náufragos', {
    timeout: 20_000,
  });
  await expect(ana.locator('#toast')).toContainText('acordou na cidade, com seus 3 itens de maior valor');
  await expect(ana.locator('#region')).toHaveText('Porto Candeia');
  await expect(ana.locator('#health-text')).toHaveText('10 / 10');
  await expect(ana.locator('#graves time')).toHaveText(/^14:\d\d$/);
  await expect(carried(ana, /./)).toHaveCount(3);

  await ana.locator('#graves').getByRole('button', { name: 'Ir buscar' }).click();
  await expect(ana.locator('#graves li')).toHaveCount(0, { timeout: 60_000 });
  await expect(carried(ana, /./)).toHaveCount(5);
  await expect(carried(ana, 'Vintém (25)')).toBeVisible();
});

test('says so to whoever falls with nothing to lose', async ({ browser }) => {
  const ana = await someoneAt(browser, 'Ana', 82, 50, 1, 1);
  await expect(ana.locator('#toast')).toHaveText('Você caiu e acordou na cidade. Não perdeu nada.', {
    timeout: 90_000,
  });
  await expect(ana.locator('#region')).toHaveText('Porto Candeia');
  await expect(ana.locator('#graves li')).toHaveCount(0);
});

test('says so to whoever was away when it happened, and what became of the rest', async ({ browser }) => {
  const ana = await someoneAt(browser, 'Ana', 45, 47, null, 1);
  const client = new pg.Client(game.databaseUrl);
  await client.connect();
  for (const [left, said] of [
    ['nothing', 'Não perdeu nada.'],
    ['grave', 'o prazo para buscar já acabou'],
  ] as const) {
    await ana.goto('about:blank');
    await expect(async () => {
      expect((await client.query('SELECT FROM play_session WHERE ended_at IS NULL')).rowCount).toBe(0);
    }).toPass({ timeout: 20_000 });
    await client.query('UPDATE character SET fell_away = $1', [left]);
    await ana.goto(`${game.url}/?debug`);
    const toast = ana.locator('#toast');
    await expect(toast).toContainText('Enquanto você estava fora, seu personagem caiu', { timeout: 30_000 });
    await expect(toast).toContainText(said);
  }
  await client.end();
});

test('eats to get better, and only then', async ({ browser }) => {
  const ana = await someoneAt(browser, 'Ana', 45, 47, 5);
  await expect(ana.locator('#health-text')).toHaveText('5 / 10');
  await carried(ana, 'Pão').first().click();
  await expect(ana.locator('#health-text')).toHaveText('8 / 10');
  await carried(ana, 'Pão').first().click();
  await expect(ana.locator('#health-text')).toHaveText('10 / 10');
  await carried(ana, 'Pão').first().click();
  await expect(ana.locator('#toast')).toHaveText('Você já está com a vida cheia.');
  await expect(carried(ana, 'Pão')).toHaveCount(1);
});
