import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { startServer } from '../../../tools/server-process.ts';
import { newPlayer, startWorld, type World } from './harness.ts';
import { type InspectedDatabase, inspect } from './inspect.ts';
import { auditOf, enter } from './person.ts';

let world: World;
let database: InspectedDatabase;
beforeEach(async () => {
  world = await startWorld();
  database = await inspect(world.database.url);
});
afterEach(async () => {
  await database.drop();
  await world.dispose();
});

const quest = { action: 'quest', quest: 'last_lamp' } as const;
type Person = Awaited<ReturnType<typeof enter>>;
async function visit(person: Person) {
  await person.order({ action: 'use', target: 'quiteria' });
  await vi.waitFor(() => expect(person.window()).toBe('quiteria'), { timeout: 15_000 });
}
/** Puts something in everyone's bank-side pockets, on the books. */
async function give(item: string) {
  await database.query(
    `INSERT INTO item_stack (character_id, place, position, item, quantity)
     SELECT id, 'inventory', 20, $1, 1 FROM character`,
    [item],
  );
  await database.query(
    `INSERT INTO value_ledger (change_id, reason, from_kind, to_kind, to_id, item, quantity)
     SELECT gen_random_uuid(), 'produce', 'game', 'character', id::text, $1, 1 FROM character`,
    [item],
  );
}

it('goes on from the step one was at, days later, and leaves alone what it does not know', async () => {
  const account = await newPlayer(world.url);
  await give('lantern');
  await database.query("INSERT INTO quest_progress VALUES (1, 'from_tomorrow', 'x', 4)");
  const ana = await enter(world.url, account);
  expect(ana.quests()).toEqual([{ quest: 'from_tomorrow', step: 'x', count: 4 }]);
  await visit(ana);
  await ana.order(quest);
  await ana.order(quest);
  await world.restart();
  const back = await enter(world.url, account);
  expect(back.quests()).toContainEqual({ quest: 'last_lamp', step: 'meal', count: 0 });
  expect(back.inventory()).toContain('35 coin');
  expect(await database.query('SELECT quest, step, count FROM quest_progress ORDER BY quest')).toEqual([
    { quest: 'from_tomorrow', step: 'x', count: 4 },
    { quest: 'last_lamp', step: 'meal', count: 0 },
  ]);
  expect(await auditOf(world.database.url)).toEqual([]);
}, 30_000);

it('gives the reward and the end of the quest together, or neither, when the server is killed', async () => {
  await world.server.stop();
  const env = { ...world.env, PORT: '0' };
  let server = await startServer({ env });
  const account = await newPlayer(server.url);
  await server.kill();
  await database.query("INSERT INTO quest_progress VALUES (1, 'last_lamp', 'courage', 3)");
  let rewarded = false;
  for (let round = 0; round < 7; round++) {
    server = await startServer({ env });
    const ana = await enter(server.url, account);
    await visit(ana);
    await ana.order(quest);
    // Dropping something writes the whole character down at once.
    const dropping = ana.order({ action: 'drop', slot: round % 5 }).catch(() => {});
    if (round < 6) await new Promise((resolve) => setTimeout(resolve, 200 + Math.random() * 900));
    // And at the end surely after it has been written.
    else {
      await vi.waitFor(
        async () =>
          expect(await database.query("SELECT FROM quest_progress WHERE step = 'done'")).toHaveLength(1),
        { timeout: 20_000, interval: 50 },
      );
    }
    await server.kill();
    ana.socket.terminate();
    await dropping;
    const [row] = await database.query<{ step: string; hoods: number; xp: number; lines: number }>(
      `SELECT step,
         (SELECT count(*)::int FROM item_stack WHERE item = 'keeper_hood') AS hoods,
         (SELECT coalesce(sum(xp), 0)::int FROM character_skill WHERE skill = 'smithing') AS xp,
         (SELECT count(*)::int FROM value_ledger WHERE reason = 'quest' AND item = 'keeper_hood') AS lines
       FROM quest_progress`,
    );
    expect([
      { step: 'courage', hoods: 0, xp: 0, lines: 0 },
      { step: 'done', hoods: 1, xp: 200, lines: 1 },
    ]).toContainEqual(row);
    if (rewarded) expect(row?.step).toBe('done');
    rewarded = row?.step === 'done';
    expect(await auditOf(world.database.url)).toEqual([]);
  }
  expect(rewarded).toBe(true);
}, 120_000);
