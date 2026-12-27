import { items, resources } from '@rpg/content';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startServer } from '../../../tools/server-process.ts';
import { newPlayer, startWorld, type World } from './harness.ts';
import { type InspectedDatabase, inspect } from './inspect.ts';
import { auditOf, enter, refuseNextSave } from './person.ts';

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

const WEED = 'seaweed_bed_2';
const XP = resources.seaweed_bed?.xp ?? 0;
const eventually = (check: () => unknown, timeout = 20_000) => vi.waitFor(check, { timeout, interval: 30 });
const count = (held: string[], item: string) => held.filter((stack) => stack === `1 ${item}`).length;

/** Someone whose character starts beside the seaweed, and by the oven's shorter way. */
async function onTheBeach(url = world.url) {
  const account = await newPlayer(url);
  await database.query('UPDATE character SET x = 22, y = 43 WHERE x IS NULL OR x <> 22');
  return account;
}

/** What each character has, has earned and has on the books, all of which has to agree. */
async function stored() {
  return database.query<{ id: string; weed: number; xp: number; gathered: number }>(`
    SELECT c.id,
      (SELECT coalesce(sum(quantity), 0)::int FROM item_stack WHERE character_id = c.id AND item = 'seaweed') AS weed,
      (SELECT coalesce(sum(xp), 0)::int FROM character_skill WHERE character_id = c.id AND skill = 'fishing') AS xp,
      (SELECT coalesce(sum(quantity), 0)::int FROM value_ledger
        WHERE reason = 'gather' AND to_kind = 'character' AND to_id = c.id::text) AS gathered
    FROM character c ORDER BY c.id`);
}

describe('earning experience', () => {
  it('gathers by itself, and keeps items and experience after a restart', async () => {
    const account = await onTheBeach();
    const ana = await enter(world.url, account);
    await ana.order({ action: 'gather', target: WEED });
    await eventually(() => expect(count(ana.inventory(), 'seaweed')).toBeGreaterThanOrEqual(2), 40_000);
    await world.restart();
    const [row] = await stored();
    expect(row?.weed).toBeGreaterThanOrEqual(2);
    expect(row).toMatchObject({ xp: (row?.weed ?? 0) * XP, gathered: row?.weed });
    const back = await enter(world.url, account);
    expect(back.skills()).toEqual({ fishing: row?.xp });
    expect(count(back.inventory(), 'seaweed')).toBe(row?.weed);
    expect(await auditOf(world.database.url)).toEqual([]);
  }, 80_000);

  it('is kept when the person is back before the last save is over, or after it was refused', async () => {
    const account = await onTheBeach();
    const ana = await enter(world.url, account);
    await ana.order({ action: 'gather', target: WEED });
    await eventually(() => expect(ana.skills().fishing).toBeGreaterThan(0), 40_000);
    await ana.order({ action: 'walk', target: { x: 23, y: 44 } });
    const earned = ana.skills();
    await refuseNextSave(database, 2);
    ana.socket.close();
    await ana.closed;
    const back = await enter(world.url, account);
    expect(back.skills()).toEqual(earned);
    await new Promise((resolve) => setTimeout(resolve, 2500));
    expect(await world.server.stop()).toBe(true);
    const [row] = await stored();
    expect(row).toMatchObject({ xp: earned.fishing, weed: (earned.fishing ?? 0) / XP });
    expect(await auditOf(world.database.url)).toEqual([]);
  }, 80_000);
});

it('goes back in time as a whole when the server is killed', async () => {
  await world.server.stop();
  const env = { ...world.env, PORT: '0' };
  let server = await startServer({ env });
  const accounts = [await onTheBeach(server.url), await onTheBeach(server.url)];
  for (let round = 0; round < 4; round++) {
    const people = await Promise.all(accounts.map((account) => enter(server.url, account)));
    for (const person of people) await person.order({ action: 'gather', target: WEED });
    await eventually(
      () => expect(people.some(({ skills }) => Object.keys(skills()).length > 0)).toBe(true),
      40_000,
    );
    // Dropping something is written at once, along with everything else about whoever did it.
    for (const person of people) person.order({ action: 'drop', slot: 0 }).catch(() => {});
    // At any moment around the write, and at the end surely after one.
    if (round < 3) await new Promise((resolve) => setTimeout(resolve, 300 + Math.random() * 900));
    else await eventually(async () => expect((await stored()).some(({ xp }) => xp > 0)).toBe(true));
    await server.kill();
    for (const { socket } of people) socket.terminate();
    for (const { weed, xp, gathered } of await stored()) {
      expect(xp).toBe(gathered * XP);
      expect(weed).toBeLessThanOrEqual(gathered);
    }
    expect(await auditOf(world.database.url)).toEqual([]);
    server = await startServer({ env });
  }
  expect((await stored()).some(({ xp }) => xp > 0)).toBe(true);
  await server.stop();
}, 200_000);

it('pays for what bare hands can gather', () => {
  expect(items.seaweed?.value).toBeGreaterThan(2);
});
