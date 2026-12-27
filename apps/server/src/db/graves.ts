import type { Stack } from '@rpg/rules';
import type pg from 'pg';
import type { Job } from './writer.ts';

/** A grave as it is to be written, whole; with nothing in it, it goes away. */
export interface GraveWrite {
  id: string;
  characterId: string;
  x: number;
  y: number;
  /** Counted from the moment it is first written; ignored afterwards. */
  lastsMs: number;
  stacks: readonly Stack[];
}

export interface LoadedGrave extends GraveWrite {}

export async function writeGrave(client: pg.ClientBase, grave: GraveWrite): Promise<void> {
  const { id, characterId, x, y, lastsMs, stacks } = grave;
  if (stacks.length === 0) {
    await client.query('DELETE FROM grave WHERE id = $1', [id]);
    return;
  }
  await client.query(
    `INSERT INTO grave (id, character_id, x, y, expires_at)
     VALUES ($1, $2, $3, $4, now() + $5 * interval '1 millisecond') ON CONFLICT DO NOTHING`,
    [id, characterId, x, y, lastsMs],
  );
  await client.query('DELETE FROM grave_item WHERE grave_id = $1', [id]);
  await client.query(
    `INSERT INTO grave_item (grave_id, position, item, quantity)
     SELECT $1, * FROM unnest($2::integer[], $3::text[], $4::bigint[])`,
    [
      id,
      stacks.map((_, index) => index),
      stacks.map(({ item }) => item),
      stacks.map(({ quantity }) => quantity),
    ],
  );
}

/** Makes each of them last at least this long from now on. Safe to repeat. */
export function extendGraves(graves: ReadonlyArray<Pick<GraveWrite, 'id' | 'lastsMs'>>): Job<null> {
  return {
    async run(client) {
      await client.query(
        `UPDATE grave SET expires_at = greatest(expires_at, now() + lasts * interval '1 millisecond')
         FROM unnest($1::uuid[], $2::bigint[]) AS given (grave_id, lasts) WHERE id = grave_id`,
        [graves.map(({ id }) => id), graves.map(({ lastsMs }) => lastsMs)],
      );
      return null;
    },
  };
}

/** The last thing a server writes, once everyone is written down. */
export const markStopped: Job<null> = {
  async run(client) {
    await client.query('UPDATE server_epoch SET seen_at = now(), stopped_clean = true');
    return null;
  },
};

/** Says that the server is in operation now. Safe to repeat. */
export const markSeen: Job<null> = {
  async run(client) {
    await client.query('UPDATE server_epoch SET seen_at = now()');
    return null;
  },
};

/**
 * Every grave, with the time during which no server was in operation given back: nobody could have opened
 * them then. Marks the moment, so that repeating it gives nothing twice.
 */
export const resumeGraves: Job<LoadedGrave[]> = {
  async run(client) {
    await client.query(
      `UPDATE grave SET expires_at = expires_at + (now() - seen_at)
       FROM server_epoch WHERE seen_at < now()`,
    );
    await markSeen.run(client);
    const { rows } = await client.query<{
      id: string;
      character_id: string;
      x: number;
      y: number;
      lasts: string;
      items: string[];
      quantities: string[];
    }>(
      `SELECT id, character_id, x, y, greatest(0, extract(epoch FROM expires_at - now()) * 1000)::bigint AS lasts,
              array_agg(item ORDER BY position) AS items, array_agg(quantity::text ORDER BY position) AS quantities
       FROM grave JOIN grave_item ON grave_id = id GROUP BY id`,
    );
    return rows.map(({ id, character_id, x, y, lasts, items, quantities }) => ({
      id,
      characterId: character_id,
      x,
      y,
      lastsMs: Number(lasts),
      stacks: items.map((item, index) => ({ item, quantity: Number(quantities[index]) })),
    }));
  },
};
