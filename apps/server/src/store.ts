import { createHash, randomBytes } from 'node:crypto';
import { nameKey } from '@rpg/rules';
import type { Database } from './database.ts';

export const SESSION_DAYS = 30;

export interface Identity {
  provider: string;
  providerId: string;
}

export interface Character {
  id: string;
  name: string;
  /** Where it was last saved; `null` before the first time in the world. */
  position: { x: number; y: number } | null;
  version: number;
}

export type CreateResult = 'created' | 'name_taken' | 'has_character';

export interface Store {
  findAccount(identity: Identity): Promise<string | null>;
  createAccount(identity: Identity): Promise<string>;
  /** Returns the token the browser keeps; only its digest is stored. */
  openSession(accountId: string): Promise<string>;
  /** The account a valid token belongs to. */
  account(token: string): Promise<string | null>;
  closeSession(token: string): Promise<void>;
  character(accountId: string): Promise<Character | null>;
  createCharacter(accountId: string, name: string): Promise<CreateResult>;
  /** Closes the sessions a crash left open, at the last moment their character was saved. */
  closeAbandonedPlaySessions(): Promise<void>;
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

    async character(accountId) {
      const { rows } = await database.query<{
        id: string;
        name: string;
        x: number | null;
        y: number | null;
        version: string;
      }>('SELECT id, name, x, y, version FROM character WHERE account_id = $1', [accountId]);
      const row = rows[0];
      if (!row) return null;
      const position = row.x === null || row.y === null ? null : { x: row.x, y: row.y };
      return { id: row.id, name: row.name, position, version: Number(row.version) };
    },

    async createCharacter(accountId, name) {
      try {
        await database.query('INSERT INTO character (account_id, name, name_key) VALUES ($1, $2, $3)', [
          accountId,
          name,
          nameKey(name),
        ]);
        return 'created';
      } catch (error) {
        const constraint = (error as { constraint?: string }).constraint;
        if (constraint === 'character_name_key_key') return 'name_taken';
        if (constraint === 'character_account_id_key') return 'has_character';
        throw error;
      }
    },

    async closeAbandonedPlaySessions() {
      await database.write(
        `UPDATE play_session p SET ended_at = greatest(coalesce(c.saved_at, p.started_at), p.started_at)
         FROM character c WHERE c.id = p.character_id AND p.ended_at IS NULL`,
      );
    },
  };
}

/** Erases who the account belongs to and gives its character a name nobody can register. */
export async function deleteAccount(
  database: Pick<Database, 'query'>,
  target: { name: string } | Identity,
): Promise<boolean> {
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
  if (!accountId) return false;
  await database.query(
    `WITH erased AS (
       UPDATE account SET provider = 'deleted', provider_id = id::text WHERE id = $1
     ), signed_out AS (
       DELETE FROM login_session WHERE account_id = $1
     )
     UPDATE character SET name = 'Jogador#' || id, name_key = 'jogador#' || id WHERE account_id = $1`,
    [accountId],
  );
  return true;
}
