import { expect, type Page, test } from '@playwright/test';
import { startGame } from '../tools/game-server.ts';
import { enterAsNewcomer, walk, whereIs } from './helpers.ts';

interface Body {
  looks: unknown;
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
    const bare = { weapon: null, shield: null, doing: null };
    const twin = { id: 'twin', kind: 'player', name: 'Gêmeo', x: x + 1, y, look: bare };
    const armed = { weapon: 'iron_sword', shield: 'plank_shield', doing: null };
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
