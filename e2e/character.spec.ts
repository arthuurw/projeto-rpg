import { expect, type Page, test } from '@playwright/test';
import { startGame } from '../tools/game-server.ts';
import { clickTile, enterAsNewcomer, walk, whereIs } from './helpers.ts';

interface Body {
  looks: { dye: number };
  wearing: { outfit: string; dye: number; hood: number | null };
  meshes: number;
  triangles: number;
  doing: string;
  holding: { weapon: string | null; shield: string | null };
}

const selfOf = (page: Page) => page.evaluate(() => Reflect.get(window, 'rpg').state.selfId as string);
const bodyOf = (page: Page, id: string) =>
  page.evaluate((who) => Reflect.get(window, 'rpg').people()[who] as Body | undefined, id);

test('a person has an adult body in one drawing, runs, and looks the same to everyone', async ({
  browser,
}) => {
  const server = await startGame();
  const [one, other] = await Promise.all([browser.newContext(), browser.newContext()]);
  try {
    const [mine, theirs] = await Promise.all([one.newPage(), other.newPage()]);
    for (const page of [mine, theirs]) {
      await enterAsNewcomer(page, `${server.url}/?debug`);
      await page.goto(`${server.url}/?debug`);
      await expect
        .poll(() => page.evaluate(() => Boolean(Reflect.get(window, 'rpg')?.state.self)))
        .toBe(true);
    }
    const me = await selfOf(mine);
    await expect.poll(async () => (await bodyOf(mine, me))?.doing).toBe('idle');
    const body = (await bodyOf(mine, me)) as Body;
    expect(body.meshes).toBe(1);
    expect(body.triangles).toBeGreaterThan(3000);
    expect(body.triangles).toBeLessThanOrEqual(6000);

    await expect.poll(async () => (await bodyOf(theirs, me))?.looks).toEqual(body.looks);

    const from = await whereIs(mine);
    const seen = mine.waitForFunction((id) => Reflect.get(window, 'rpg').people()[id]?.doing === 'run', me, {
      timeout: 60_000,
    });
    await walk(mine, { x: from.x < 45 ? from.x + 5 : from.x - 5, y: from.y });
    await seen;
    await expect.poll(async () => (await bodyOf(mine, me))?.doing).toBe('idle');
  } finally {
    await Promise.all([one.close(), other.close()]);
    await server.dispose();
  }
});

test('a body does what its person is doing, with the right thing in hand', async ({ page }) => {
  const server = await startGame();
  try {
    await enterAsNewcomer(page, `${server.url}/?debug`);
    await page.goto(`${server.url}/?debug`);
    await expect.poll(() => page.evaluate(() => Boolean(Reflect.get(window, 'rpg')?.state.self))).toBe(true);
    const me = await selfOf(page);
    const { x, y } = await whereIs(page);
    /** Has the page hear of someone else, and says what their body does in each of the next frames. */
    const show = (news: object) =>
      page.evaluate(async (change) => {
        const { state, people } = Reflect.get(window, 'rpg');
        state.apply({ type: 'tick', tick: state.tick, enter: [], move: [], leave: [], ...change });
        const seen = new Set<string>();
        for (let i = 0; i < 3; i++) {
          await new Promise(requestAnimationFrame);
          seen.add(people().twin?.doing);
        }
        return { seen: [...seen], holding: { ...people().twin?.holding } };
      }, news);
    const bare = { weapon: null, shield: null, head: null, body: null, doing: null, appearance: null };
    const twin = { id: 'twin', kind: 'player', name: 'Gêmeo', x: x + 1, y, look: bare };
    const armed = {
      weapon: 'iron_sword',
      shield: 'plank_shield',
      head: null,
      body: null,
      doing: null,
      appearance: null,
    };
    const look = (change: object) => show({ look: [{ id: 'twin', ...change }] });
    const blow = { by: 'twin', target: me, damage: 0, health: 10, max: 10 };

    expect(await show({ enter: [twin] })).toEqual({
      seen: ['idle'],
      holding: { weapon: null, shield: null },
    });
    expect((await show({ hits: [blow] })).seen).toContain('punch');
    expect((await look(armed)).holding).toEqual({ weapon: 'iron_sword', shield: 'plank_shield' });
    expect((await show({ hits: [blow] })).seen).toContain('strike');
    const hurt = { ...blow, by: me, target: 'twin', damage: 3, health: 7 };
    expect((await show({ hits: [hurt] })).seen).toContain('hurt');
    for (const [doing, pose, tool] of [
      ['mining', 'chop', 'tool:mining'],
      ['smithing', 'chop', 'tool:smithing'],
      ['cooking', 'use', 'iron_sword'],
      ['fishing', 'idle', 'tool:fishing'],
      ['dead', 'die', 'iron_sword'],
    ]) {
      const { seen, holding } = await look({ ...armed, doing });
      expect([doing, seen.at(-1), holding.weapon]).toEqual([doing, pose, tool]);
    }
    // Nothing gets a fallen body up but waking up.
    expect((await show({ hits: [hurt] })).seen).toEqual(['die']);
    expect((await look(armed)).seen.at(-1)).toBe('idle');
  } finally {
    await server.dispose();
  }
});

test('what one puts on shows on the body, for everyone, and comes off again', async ({ browser }) => {
  const server = await startGame();
  const [one, other] = await Promise.all([browser.newContext(), browser.newContext()]);
  try {
    const [mine, theirs] = await Promise.all([one.newPage(), other.newPage()]);
    for (const page of [mine, theirs]) {
      await enterAsNewcomer(page, `${server.url}/?debug`);
      await page.goto(`${server.url}/?debug`);
      await expect
        .poll(() => page.evaluate(() => Boolean(Reflect.get(window, 'rpg')?.state.self)))
        .toBe(true);
    }
    const me = await selfOf(mine);
    const { looks } = (await bodyOf(mine, me)) as Body;
    const common = { outfit: 'peasant', dye: looks.dye, hood: null };
    const bothSee = async (wearing: object) => {
      for (const page of [mine, theirs])
        await expect.poll(async () => (await bodyOf(page, me))?.wearing).toEqual(wearing);
      const { meshes, triangles } = (await bodyOf(theirs, me)) as Body;
      expect([meshes, triangles <= 6000]).toEqual([1, true]);
    };
    await bothSee(common);

    await walk(mine, { x: 48, y: 44 });
    await clickTile(mine, { x: 49, y: 42 }, 15);
    await mine.locator('#goods').getByRole('button', { name: 'Gorro de lã', exact: true }).click();
    await expect(mine.locator('#inventory').getByRole('button', { name: 'Gorro de lã' })).toBeVisible();
    // With the store open, a click on what one carries sells it.
    await mine.locator('#counter-close').click();
    await expect(mine.locator('#counter')).toBeHidden();
    await mine.locator('#inventory').getByRole('button', { name: 'Gorro de lã' }).click();
    await bothSee({ ...common, hood: 2 });
    // The rest costs more than a newcomer has, so this page only hears of it.
    await theirs.evaluate((id) => {
      const { state } = Reflect.get(window, 'rpg');
      const { look } = state.entities.get(id);
      const change = { id, ...look, head: 'keeper_hood', body: 'padded_vest' };
      state.apply({ type: 'tick', tick: state.tick, enter: [], move: [], leave: [], look: [change] });
    }, me);
    await expect
      .poll(async () => (await bodyOf(theirs, me))?.wearing)
      .toEqual({ outfit: 'ranger', dye: 2, hood: 1 });
    await mine.locator('#equipment').getByRole('button', { name: 'Gorro de lã' }).click();
    await bothSee(common);
  } finally {
    await Promise.all([one.close(), other.close()]);
    await server.dispose();
  }
});

test('the drowned sway, drag themselves along, and only hurry to a fight', async ({ page }) => {
  const server = await startGame();
  try {
    await enterAsNewcomer(page, `${server.url}/?debug`);
    await page.goto(`${server.url}/?debug`);
    await expect.poll(() => page.evaluate(() => Boolean(Reflect.get(window, 'rpg')?.state.self))).toBe(true);
    const { x, y } = await whereIs(page);
    /** Has the page hear of something, and says what each of the drowned was seen doing since. */
    const show = (news: object) =>
      page.evaluate(async (change) => {
        const { state, people } = Reflect.get(window, 'rpg');
        state.apply({ type: 'tick', tick: state.tick, enter: [], move: [], leave: [], ...change });
        const seen: Record<string, string[]> = {};
        for (let i = 0; i < 4; i++) {
          await new Promise(requestAnimationFrame);
          for (const [id, { doing }] of Object.entries(people() as Record<string, { doing: string }>))
            if (id.startsWith('drowned_') && !seen[id]?.includes(doing))
              seen[id] = [...(seen[id] ?? []), doing];
        }
        return seen;
      }, news);
    const kinds = ['drowned_deckhand', 'drowned_sailor', 'drowned_bosun'];
    const each = <T>(value: (id: string) => T) => Object.fromEntries(kinds.map((id) => [id, value(id)]));
    const enter = kinds.map((monster, i) => ({
      id: monster,
      kind: 'monster',
      monster,
      x: x + i,
      y: y + 2,
      health: 6,
    }));
    expect(await show({ enter })).toEqual(each(() => ['sway']));
    const bodies = await Promise.all(kinds.map((id) => bodyOf(page, id)));
    for (const body of bodies) {
      expect(body?.meshes).toBe(1);
      expect(body?.triangles).toBeGreaterThan(3000);
      expect(body?.triangles).toBeLessThanOrEqual(6000);
    }

    const step = (dy: number) => ({
      move: enter.map((one) => ({ id: one.id, steps: [[one.x, one.y + dy]] })),
    });
    for (const seen of Object.values(await show(step(1)))) {
      expect(seen).toContain('drag');
      expect(seen).not.toContain('run');
    }
    const me = await selfOf(page);
    const hits = kinds.map((by) => ({ by, target: me, damage: 0, health: 10, max: 10 }));
    for (const seen of Object.values(await show({ hits }))) expect(seen).toContain('claw');
    for (const seen of Object.values(await show(step(2)))) expect(seen).toContain('run');

    // It lies where it fell for a while, though it is no longer in the world.
    const last = kinds.map((target) => ({ by: me, target, damage: 6, health: 0, max: 6 }));
    expect(await show({ hits: last, leave: kinds })).toEqual(each(() => ['die']));
  } finally {
    await server.dispose();
  }
});
