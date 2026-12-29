import { createHash, randomBytes } from 'node:crypto';
import { nameKey } from '@rpg/rules';
import type { Database } from './database.ts';
import { activeSanctions } from './moderation.ts';
import { DEFAULT_TIME_ZONE, returns } from './operation.ts';

export const SESSION_DAYS = 30;

export interface Identity {
  provider: string;
  providerId: string;
}

export interface Store {
  findAccount(identity: Identity): Promise<string | null>;
  createAccount(identity: Identity): Promise<string>;
  /** Returns the token the browser keeps; only its digest is stored. */
  openSession(accountId: string): Promise<string>;
  /** The account a valid token belongs to. */
  account(token: string): Promise<string | null>;
  closeSession(token: string): Promise<void>;
  characterName(accountId: string): Promise<string | null>;
}

export function digest(token: string): Buffer {
  return createHash('sha256').update(token).digest();
}

export function createStore(database: Database): Store {
  return {
    async findAccount({ provider, providerId }) {
      const { rows } = await database.query<{ id: string }>(
        'SELECT id FROM account WHERE provider = $1 AND provider_id = $2',
        [provider, providerId],
      );
      return rows[0]?.id ?? null;
    },

    async createAccount({ provider, providerId }) {
      // The no-op update makes a concurrent first login return the row instead of failing.
      const { rows } = await database.query<{ id: string }>(
        `INSERT INTO account (provider, provider_id) VALUES ($1, $2)
         ON CONFLICT (provider, provider_id) DO UPDATE SET provider = excluded.provider RETURNING id`,
        [provider, providerId],
      );
      return (rows[0] as { id: string }).id;
    },

    async openSession(accountId) {
      const token = randomBytes(32).toString('base64url');
      await database.query('DELETE FROM login_session WHERE account_id = $1 AND expires_at < now()', [
        accountId,
      ]);
      await database.query(
        `INSERT INTO login_session (token_hash, account_id, expires_at)
         VALUES ($1, $2, now() + make_interval(days => $3))`,
        [digest(token), accountId, SESSION_DAYS],
      );
      return token;
    },

    async account(token) {
      const { rows } = await database.query<{ account_id: string }>(
        'SELECT account_id FROM login_session WHERE token_hash = $1 AND expires_at > now()',
        [digest(token)],
      );
      return rows[0]?.account_id ?? null;
    },

    async closeSession(token) {
      await database.query('DELETE FROM login_session WHERE token_hash = $1', [digest(token)]);
    },

    async characterName(accountId) {
      const { rows } = await database.query<{ name: string }>(
        'SELECT name FROM character WHERE account_id = $1',
        [accountId],
      );
      return rows[0]?.name ?? null;
    },
  };
}

/** Erases who the account belongs to and gives its character a name nobody can register. */
export async function deleteAccount(
  database: Pick<Database, 'query'>,
  target: { name: string } | Identity,
  { liftSanctions = false, timeZone = DEFAULT_TIME_ZONE } = {},
): Promise<'deleted' | 'not_found' | 'sanctioned'> {
  const found =
    'name' in target
      ? await database.query<{ account_id: string }>('SELECT account_id FROM character WHERE name_key = $1', [
          nameKey(target.name),
        ])
      : await database.query<{ account_id: string }>(
          'SELECT id AS account_id FROM account WHERE provider = $1 AND provider_id = $2',
          [target.provider, target.providerId],
        );
  const accountId = found.rows[0]?.account_id;
  if (!accountId) return 'not_found';
  // Without the account nothing would tell them from someone new.
  const { size } = await activeSanctions(database, [accountId]);
  if (size > 0 && !liftSanctions) return 'sanctioned';
  await database.query(
    `WITH ${returns("provider <> 'deleted' AND account.id = $1", '$2')}, counted AS (
       -- Whether they came back still counts, with nothing left that says who it was.
       INSERT INTO daily_stat (day, kind, key, value)
       SELECT part.day, part.kind, part.key, part.value FROM people, today, LATERAL (VALUES
         (first + 7, 'gone', 'accounts', 1), (first + 7, 'gone', 'three_days', (second_week >= 3)::int),
         (first + 7, 'gone', 'seventh_day', seventh::int), (today.day, 'gone_active', '', (last = today.day)::int)
       ) AS part (day, kind, key, value) WHERE part.value > 0
       ON CONFLICT (day, kind, key) DO UPDATE SET value = daily_stat.value + excluded.value
     ), erased AS (
       UPDATE account SET provider = 'deleted', provider_id = id::text WHERE id = $1
     ), signed_out AS (
       DELETE FROM login_session WHERE account_id = $1
     ), unplayed AS (
       DELETE FROM play_session USING character c
       WHERE c.id = character_id AND c.account_id = $1 AND ended_at IS NOT NULL
     ), unopined AS (
       DELETE FROM feedback WHERE account_id = $1
     ), withdrawn AS (
       -- Nobody is left to trade with; what was left of the offers waits in their boxes.
       UPDATE market_offer o SET remaining = 0,
         items = items + CASE side WHEN 'sell' THEN remaining ELSE 0 END,
         coins = coins + CASE side WHEN 'buy' THEN remaining * price ELSE 0 END
       FROM character c WHERE c.id = o.character_id AND c.account_id = $1 AND remaining > 0
     ), unsaid AS (
       DELETE FROM chat_message USING character c WHERE c.id = character_id AND c.account_id = $1
     )
     UPDATE character SET name = 'Jogador#' || id, name_key = 'jogador#' || id, appearance = NULL WHERE account_id = $1`,
    [accountId, timeZone],
  );
  return 'deleted';
}
