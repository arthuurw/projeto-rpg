import { randomUUID } from 'node:crypto';
import { type Appearance, isAppearance, SKILLS, type Skill } from '@rpg/content';
import {
  type Experience,
  type LedgerLine,
  type MarketOp,
  nameKey,
  type Offer,
  type OwnedStack,
  type Snapshot,
  STARTER_KIT,
  STYLES,
} from '@rpg/rules';
import pg from 'pg';
import { characterIdOf, playerIdOf } from '../ids.ts';
import { type GraveWrite, writeGrave } from './graves.ts';
import { affectedBy, applyMarket, type OffersByCharacter, offersOf } from './market.ts';
import { type Job, Refused } from './writer.ts';

export interface LoadedCharacter extends Omit<Snapshot, 'x' | 'y'> {
  id: string;
  name: string;
  /** Where it was last saved; `null` before the first time in the world. */
  position: { x: number; y: number } | null;
  /** What was chosen on creating it; `null` for whoever never chose. */
  appearance: Appearance | null;
  version: number;
  /** Offers in the market that still hold or owe something. */
  offers: Offer[];
}

export type CreateResult = 'created' | 'name_taken' | 'has_character';

/** One character as it is to be written, with what happened to its things since the last time. */
export interface CharacterWrite {
  characterId: string;
  snapshot: Snapshot;
  /**
   * Every line that explains the snapshot and is not known to be written yet, including those that
   * earlier writes still on their way also carry: whichever succeeds first records them.
   */
  ledger: readonly LedgerLine[];
}

/** What has been written so far, shared by all writes. */
export interface WrittenState {
  /** Version each character is at. */
  readonly versions: Map<string, number>;
  /** Lines already in the ledger, so that no other write repeats them. */
  readonly recorded: WeakSet<LedgerLine>;
}

export interface WriteRequest {
  /** Everyone involved: all of them are written, or none (D2). */
  characters: readonly CharacterWrite[];
  /** The change of hands this is about, if any. */
  change: { id: string; ledger: readonly LedgerLine[] } | null;
  /** Made, emptied or taken away by the change. */
  grave: GraveWrite | null;
  /** Stretch of play that ends with this. */
  ended: string | null;
  /** What the change does to the market, and who to tell what the offers became, once it is written. */
  market?: { op: MarketOp; tell(offers: OffersByCharacter): void };
}

/** Refusal: somebody else wrote one of the characters, which the server lock is there to prevent. */
export const STALE = 'stale_version';

/** Creates the character with what a newcomer receives, all recorded. */
export function createCharacter(
  accountId: string,
  name: string,
  appearance: Appearance | null,
): Job<CreateResult> {
  return {
    async run(client) {
      let id: string;
      try {
        const { rows } = await client.query<{ id: string }>(
          'INSERT INTO character (account_id, name, name_key, appearance) VALUES ($1, $2, $3, $4) RETURNING id',
          [accountId, name, nameKey(name), appearance],
        );
        id = (rows[0] as { id: string }).id;
      } catch (error) {
        const constraint = error instanceof pg.DatabaseError ? error.constraint : undefined;
        if (constraint === 'character_name_key_key') throw new Refused('name_taken' satisfies CreateResult);
        if (constraint === 'character_account_id_key')
          throw new Refused('has_character' satisfies CreateResult);
        throw error;
      }
      await insertStacks(client, id, STARTER_KIT);
      await insertLedger(
        client,
        randomUUID(),
        STARTER_KIT.map(({ item, quantity }) => ({
          item,
          quantity,
          reason: 'starter',
          from: 'game',
          fromId: null,
          to: 'character',
          toId: playerIdOf(id),
          origin: null,
        })),
      );
      return 'created';
    },
    async recover(client) {
      const { rows } = await client.query<{ name_key: string }>(
        'SELECT name_key FROM character WHERE account_id = $1',
        [accountId],
      );
      return rows[0]?.name_key === nameKey(name) ? 'created' : undefined;
    },
  };
}

export function loadCharacter(accountId: string): Job<LoadedCharacter | null> {
  return {
    async run(client) {
      const found = await client.query<{
        id: string;
        name: string;
        x: number | null;
        y: number | null;
        health: number | null;
        combat_style: string;
        version: string;
        fell_away: string | null;
        appearance: unknown;
      }>(
        'SELECT id, name, x, y, health, combat_style, version, fell_away, appearance FROM character WHERE account_id = $1',
        [accountId],
      );
      const row = found.rows[0];
      if (!row) return null;
      const { rows } = await client.query<Omit<OwnedStack, 'quantity'> & { quantity: string }>(
        'SELECT place, position, item, quantity FROM item_stack WHERE character_id = $1',
        [row.id],
      );
      const skills = await client.query<{ skill: Skill; xp: string }>(
        'SELECT skill, xp FROM character_skill WHERE character_id = $1',
        [row.id],
      );
      const quests = await client.query<{ quest: string; step: string; count: number }>(
        'SELECT quest, step, count FROM quest_progress WHERE character_id = $1',
        [row.id],
      );
      return {
        id: row.id,
        name: row.name,
        position: row.x === null || row.y === null ? null : { x: row.x, y: row.y },
        stacks: rows.map((stack) => ({ ...stack, quantity: Number(stack.quantity) })),
        xp: Object.fromEntries(skills.rows.map(({ skill, xp }) => [skill, Number(xp)])),
        quests: Object.fromEntries(quests.rows.map(({ quest, ...progress }) => [quest, progress])),
        health: row.health,
        fellAway: row.fell_away === 'grave' || row.fell_away === 'nothing' ? row.fell_away : null,
        style: STYLES.find((style) => style === row.combat_style) ?? 'attack',
        // Another version may have written options this one does not know; they stay in the database.
        appearance: isAppearance(row.appearance) ? row.appearance : null,
        version: Number(row.version),
        offers: await offersOf(client, row.id),
      };
    },
  };
}

/**
 * Writes whole characters over the version each one is known to have, with the ledger lines that
 * explain them. `state` is looked at when the job's turn comes, and advances when it is written.
 */
export function writeCharacters(request: WriteRequest, { versions, recorded }: WrittenState): Job<true> {
  const { characters, change, grave, ended, market } = request;
  /** The offers as they are once this is written. */
  let offers: OffersByCharacter | null = null;
  /** Version each character had when this started, so that a lost answer can be told from a lost write. */
  let before: number[] = [];
  return {
    async run(client) {
      before = characters.map(({ characterId }) => versions.get(characterId) ?? 0);
      for (const [index, { characterId, snapshot, ledger }] of characters.entries()) {
        const { rowCount } = await client.query(
          `UPDATE character SET x = $3, y = $4, health = $5, combat_style = $6, fell_away = $7, version = version + 1,
             saved_at = now()
           WHERE id = $1 AND version = $2`,
          [
            characterId,
            before[index],
            snapshot.x,
            snapshot.y,
            snapshot.health,
            snapshot.style,
            snapshot.fellAway ?? null,
          ],
        );
        if (rowCount !== 1) throw new Refused(STALE);
        await client.query('DELETE FROM item_stack WHERE character_id = $1', [characterId]);
        await insertStacks(client, characterId, snapshot.stacks);
        await writeSkills(client, characterId, snapshot.xp);
        await writeQuests(client, characterId, snapshot.quests);
        const missing = ledger.filter((line) => !recorded.has(line));
        await insertLedger(client, randomUUID(), missing);
      }
      if (grave) await writeGrave(client, grave);
      if (change) await insertLedger(client, change.id, change.ledger);
      const asker = characters[0]?.characterId;
      if (market && change && asker) {
        await applyMarket(client, asker, market.op, (lines) => insertLedger(client, change.id, lines));
        offers = await affectedBy(client, asker, market.op);
      }
      if (ended) {
        await client.query('UPDATE play_session SET ended_at = now() WHERE id = $1 AND ended_at IS NULL', [
          ended,
        ]);
        // Whoever had the account deleted while playing leaves no trace of when they did.
        await client.query(
          `DELETE FROM play_session s USING character c, account a
           WHERE s.id = $1 AND c.id = s.character_id AND a.id = c.account_id AND a.provider = 'deleted'`,
          [ended],
        );
      }
      return true;
    },
    async recover(client) {
      const first = characters[0];
      if (!first) {
        const found = await client.query('SELECT FROM value_ledger WHERE change_id = $1 LIMIT 1', [
          change?.id,
        ]);
        return found.rowCount === 1 ? true : undefined;
      }
      // All of them advanced together or not at all, so one answers for the rest.
      const { rows } = await client.query<{ version: string }>(
        'SELECT version FROM character WHERE id = $1',
        [first.characterId],
      );
      if (Number(rows[0]?.version) !== (before[0] ?? 0) + 1) return undefined;
      if (market) offers = await affectedBy(client, first.characterId, market.op);
      return true;
    },
    written() {
      characters.forEach(({ characterId, ledger }, index) => {
        versions.set(characterId, (before[index] ?? 0) + 1);
        for (const line of ledger) recorded.add(line);
      });
      if (offers) market?.tell(offers);
    },
  };
}

export function startPlaying(playSession: string, characterId: string, version: string): Job<null> {
  const startedAt = new Date();
  return {
    async run(client) {
      await client.query(
        'INSERT INTO play_session (id, character_id, started_at, version) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING',
        [playSession, characterId, startedAt, version],
      );
      return null;
    },
  };
}

/** After a crash nobody said goodbye: those sessions ended, for all we know, at the last save. */
export const closeAbandonedPlaySessions: Job<null> = {
  async run(client) {
    await client.query(
      `UPDATE play_session p SET ended_at = greatest(coalesce(c.saved_at, p.started_at), p.started_at)
       FROM character c WHERE c.id = p.character_id AND p.ended_at IS NULL`,
    );
    await client.query(
      `DELETE FROM play_session p USING character c, account a
       WHERE c.id = p.character_id AND a.id = c.account_id AND a.provider = 'deleted'`,
    );
    return null;
  },
};

async function writeSkills(client: pg.ClientBase, characterId: string, xp: Experience) {
  const skills = SKILLS.filter((skill) => xp[skill]);
  if (skills.length === 0) return;
  await client.query(
    `INSERT INTO character_skill (character_id, skill, xp)
     SELECT $1, * FROM unnest($2::text[], $3::bigint[])
     ON CONFLICT (character_id, skill) DO UPDATE SET xp = excluded.xp`,
    [characterId, skills, skills.map((skill) => xp[skill])],
  );
}

async function writeQuests(client: pg.ClientBase, characterId: string, quests: Snapshot['quests']) {
  const all = Object.entries(quests);
  if (all.length === 0) return;
  await client.query(
    `INSERT INTO quest_progress (character_id, quest, step, count)
     SELECT $1, * FROM unnest($2::text[], $3::text[], $4::integer[])
     ON CONFLICT (character_id, quest) DO UPDATE SET step = excluded.step, count = excluded.count`,
    [
      characterId,
      all.map(([quest]) => quest),
      all.map(([, { step }]) => step),
      all.map(([, { count }]) => count),
    ],
  );
}

async function insertStacks(client: pg.ClientBase, characterId: string, stacks: readonly OwnedStack[]) {
  if (stacks.length === 0) return;
  await client.query(
    `INSERT INTO item_stack (character_id, place, position, item, quantity)
     SELECT $1, * FROM unnest($2::text[], $3::integer[], $4::text[], $5::bigint[])`,
    [
      characterId,
      stacks.map(({ place }) => place),
      stacks.map(({ position }) => position),
      stacks.map(({ item }) => item),
      stacks.map(({ quantity }) => quantity),
    ],
  );
}

async function insertLedger(client: pg.ClientBase, changeId: string, lines: readonly LedgerLine[]) {
  if (lines.length === 0) return;
  const ownerIn = (kind: LedgerLine['from'], id: string | null) =>
    kind === 'character' && id !== null ? characterIdOf(id) : id;
  await client.query(
    `INSERT INTO value_ledger (change_id, reason, from_kind, from_id, to_kind, to_id, item, quantity, origin)
     SELECT $1, * FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[],
                              $8::bigint[], $9::uuid[])`,
    [
      changeId,
      lines.map(({ reason }) => reason),
      lines.map(({ from }) => from),
      lines.map(({ from, fromId }) => ownerIn(from, fromId)),
      lines.map(({ to }) => to),
      lines.map(({ to, toId }) => ownerIn(to, toId)),
      lines.map(({ item }) => item),
      lines.map(({ quantity }) => quantity),
      lines.map(({ origin }) => origin),
    ],
  );
}

export interface AuditDifference {
  owner: 'character' | 'grave' | 'offer';
  ownerId: string;
  item: string;
  /** What the owner has. */
  held: number;
  /** What came in minus what went out. */
  recorded: number;
}

/** Compares what every character and every grave has with what the ledger says they should (D8). */
export async function audit(client: Pick<pg.ClientBase, 'query'>): Promise<AuditDifference[]> {
  // One statement sees one moment, so the server may go on writing meanwhile.
  const { rows } = await client.query<{
    kind: AuditDifference['owner'];
    id: string;
    item: string;
    held: string;
    recorded: string;
  }>(`
    WITH held AS (
      SELECT 'character' AS kind, character_id::text AS id, item, sum(quantity) AS quantity
      FROM item_stack GROUP BY 2, 3
      UNION ALL
      SELECT 'grave', grave_id::text, item, sum(quantity) FROM grave_item GROUP BY 2, 3
      UNION ALL
      -- A sale holds what is still to be sold, and a purchase the coins to pay for what is still to come.
      SELECT 'offer', id::text, item, items + CASE side WHEN 'sell' THEN remaining ELSE 0 END
      FROM market_offer WHERE items + CASE side WHEN 'sell' THEN remaining ELSE 0 END > 0
      UNION ALL
      SELECT 'offer', id::text, 'coin', coins + CASE side WHEN 'buy' THEN remaining * price ELSE 0 END
      FROM market_offer WHERE coins + CASE side WHEN 'buy' THEN remaining * price ELSE 0 END > 0
    ), moved AS (
      SELECT to_kind AS kind, to_id AS id, item, quantity FROM value_ledger
      WHERE to_kind IN ('character', 'grave', 'offer')
      UNION ALL
      SELECT from_kind, from_id, item, -quantity FROM value_ledger
      WHERE from_kind IN ('character', 'grave', 'offer')
    ), recorded AS (
      SELECT kind, id, item, sum(quantity) AS quantity FROM moved GROUP BY 1, 2, 3
    )
    SELECT kind, id, item, coalesce(held.quantity, 0) AS held, coalesce(recorded.quantity, 0) AS recorded
    FROM held FULL JOIN recorded USING (kind, id, item)
    WHERE coalesce(held.quantity, 0) <> coalesce(recorded.quantity, 0)
    ORDER BY kind, id, item`);
  return rows.map(({ kind, id, item, held, recorded }) => ({
    owner: kind,
    ownerId: id,
    item,
    held: Number(held),
    recorded: Number(recorded),
  }));
}
