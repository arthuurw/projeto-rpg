import { nameKey } from '@rpg/rules';
import type { Database } from './database.ts';

/** What people said is kept this long, only to look into reports. */
export const MESSAGE_DAYS = 30;
/** How far around a report its messages are shown, in minutes. */
const AROUND_MINUTES = 10;

export type SanctionKind = 'mute' | 'ban';
/** By name of the character, or by who the account belongs to. */
export type AccountTarget = { name: string } | { provider: string; providerId: string };

/** Sanctions in force; the time each one ends, or `null` for one with no end. */
export interface Sanctions {
  mute?: number | null;
  ban?: number | null;
}

type Queryable = Pick<Database, 'query'>;

/** Those of each account that has any. */
export async function activeSanctions(
  database: Queryable,
  accountIds: readonly string[],
): Promise<Map<string, Sanctions>> {
  const { rows } = await database.query<{ account_id: string; kind: SanctionKind; until: Date | null }>(
    `SELECT account_id, kind, CASE WHEN bool_or(expires_at IS NULL) THEN NULL ELSE max(expires_at) END AS until
     FROM sanction
     WHERE account_id = ANY($1::bigint[]) AND lifted_at IS NULL AND (expires_at IS NULL OR expires_at > now())
     GROUP BY account_id, kind`,
    [accountIds],
  );
  const found = new Map<string, Sanctions>();
  for (const { account_id, kind, until } of rows) {
    found.set(account_id, { ...found.get(account_id), [kind]: until?.getTime() ?? null });
  }
  return found;
}

export interface SpokenMessage {
  characterId: string;
  x: number;
  y: number;
  text: string;
  /** When it was said, which may be long before it can be written down. */
  at: Date;
}

/** Nothing is kept of someone whose account was deleted while they were still connected. */
export async function saveMessage(
  database: Queryable,
  { characterId, x, y, text, at }: SpokenMessage,
): Promise<void> {
  await database.query(
    `INSERT INTO chat_message (character_id, x, y, text, at)
     SELECT c.id, $2, $3, $4, $5 FROM character c JOIN account a ON a.id = c.account_id
     WHERE c.id = $1 AND a.provider <> 'deleted'`,
    [characterId, x, y, text, at],
  );
}

export async function eraseOldMessages(database: Queryable): Promise<number> {
  const { rowCount } = await database.query(
    'DELETE FROM chat_message WHERE at < now() - make_interval(days => $1)',
    [MESSAGE_DAYS],
  );
  return rowCount ?? 0;
}

/** The target may be anywhere, or gone: leaving is no way out of it. Returns whether they exist. */
export async function saveReport(
  database: Queryable,
  { reporterId, targetId, reason }: { reporterId: string; targetId: string; reason: string },
): Promise<boolean> {
  const { rowCount } = await database.query(
    `INSERT INTO player_report (reporter_id, target_id, reason)
     SELECT $1, id, $3 FROM character WHERE id = $2`,
    [reporterId, targetId, reason],
  );
  return rowCount === 1;
}

async function accountOf(database: Queryable, target: AccountTarget): Promise<string | null> {
  const { rows } =
    'name' in target
      ? await database.query<{ id: string }>('SELECT account_id AS id FROM character WHERE name_key = $1', [
          nameKey(target.name),
        ])
      : await database.query<{ id: string }>(
          'SELECT id FROM account WHERE provider = $1 AND provider_id = $2',
          [target.provider, target.providerId],
        );
  return rows[0]?.id ?? null;
}

/** Puts one on top of any other; `hours` is `null` for one with no end. Returns whether there is such an account. */
export async function sanction(
  database: Queryable,
  target: AccountTarget,
  kind: SanctionKind,
  hours: number | null,
): Promise<boolean> {
  const accountId = await accountOf(database, target);
  if (!accountId) return false;
  await database.query(
    `INSERT INTO sanction (account_id, kind, expires_at)
     VALUES ($1, $2, now() + $3::double precision * interval '1 hour')`,
    [accountId, kind, hours],
  );
  return true;
}

/** Takes back all of a kind that are in force. Returns how many there were. */
export async function lift(database: Queryable, target: AccountTarget, kind: SanctionKind): Promise<number> {
  const accountId = await accountOf(database, target);
  if (!accountId) return 0;
  const { rowCount } = await database.query(
    `UPDATE sanction SET lifted_at = now()
     WHERE account_id = $1 AND kind = $2 AND lifted_at IS NULL AND (expires_at IS NULL OR expires_at > now())`,
    [accountId, kind],
  );
  return rowCount ?? 0;
}

export interface Report {
  at: Date;
  reason: string;
  reporter: string;
  target: string;
  /** What the target said around that time. */
  messages: Array<{ at: Date; text: string }>;
}

/** The oldest first. */
export async function recentReports(database: Queryable, days: number): Promise<Report[]> {
  const { rows } = await database.query<Omit<Report, 'messages'> & { target_id: string }>(
    `SELECT r.at, r.reason, r.target_id, reporter.name AS reporter, target.name AS target
     FROM player_report r
     JOIN character reporter ON reporter.id = r.reporter_id
     JOIN character target ON target.id = r.target_id
     WHERE r.at > now() - $1::double precision * interval '1 day' ORDER BY r.at`,
    [days],
  );
  const reports: Report[] = [];
  for (const { target_id, ...report } of rows) {
    const said = await database.query<{ at: Date; text: string }>(
      `SELECT at, text FROM chat_message
       WHERE character_id = $1 AND at BETWEEN $2::timestamptz - make_interval(mins => $3)
                                          AND $2::timestamptz + make_interval(mins => $3)
       ORDER BY at`,
      [target_id, report.at, AROUND_MINUTES],
    );
    reports.push({ ...report, messages: said.rows });
  }
  return reports;
}
