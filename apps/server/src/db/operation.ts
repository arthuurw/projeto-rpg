import { COIN } from '@rpg/content';
import type { Database } from './database.ts';

/** Where a day begins and ends when nobody says otherwise: where the players are. */
export const DEFAULT_TIME_ZONE = 'America/Sao_Paulo';

/**
 * For a `WITH`: `people`, with the first day each account played, on how many days of its second week it
 * did, and whether it did on the seventh day after the first; and `today`. A session that goes past
 * midnight counts for both days.
 */
export function returns(which: string, timeZone: '$1' | '$2'): string {
  return `played AS (
       SELECT DISTINCT character_id AS who, generate_series(
         (started_at AT TIME ZONE ${timeZone})::date,
         (coalesce(ended_at, now()) AT TIME ZONE ${timeZone})::date, '1 day'
       )::date AS day
       FROM play_session JOIN character ON character.id = character_id
         JOIN account ON account.id = character.account_id
       WHERE ${which}
     ), since AS (
       SELECT who, day, day - min(day) OVER (PARTITION BY who) AS nth FROM played
     ), people AS (
       SELECT who, min(day) AS first, max(day) AS last,
         count(*) FILTER (WHERE nth BETWEEN 7 AND 13) AS second_week,
         bool_or(nth = 7) AS seventh
       FROM since GROUP BY who
     ), today AS (SELECT (now() AT TIME ZONE ${timeZone})::date AS day)`;
}

type Queryable = Pick<Database, 'query'>;

export const SWITCHES = ['entrance', 'trades', 'market'] as const;
export type SwitchName = (typeof SWITCHES)[number];

/** What whoever runs the server has asked of it. */
export interface Orders {
  off: ReadonlySet<SwitchName>;
  /** When the game stops, in milliseconds since 1970; `null` for no plans. */
  maintenanceAt: number | null;
}

export async function readOrders(database: Queryable): Promise<Orders> {
  const { rows } = await database.query<{ off: SwitchName[]; at: Date | null }>(
    `SELECT (SELECT coalesce(array_agg(name), '{}') FROM switch WHERE off) AS off,
            (SELECT at FROM maintenance WHERE at > now() - interval '10 minutes') AS at`,
  );
  return { off: new Set(rows[0]?.off), maintenanceAt: rows[0]?.at?.getTime() ?? null };
}

export async function turn(database: Queryable, name: SwitchName, off: boolean): Promise<void> {
  await database.query('UPDATE switch SET off = $2 WHERE name = $1', [name, off]);
}

/** `null` calls it off. */
export async function planMaintenance(database: Queryable, minutes: number | null): Promise<void> {
  await database.query("UPDATE maintenance SET at = now() + $1::double precision * interval '1 minute'", [
    minutes,
  ]);
}

/** Added up since the last time it was written. */
export interface Tally {
  kind: 'death' | 'skill_seconds';
  key: string;
  value: number;
}

/** Adds to the numbers of today, and brings those that are worked out from the sessions up to date. */
export async function addToToday(
  database: Queryable,
  timeZone: string,
  tallies: readonly Tally[],
  playersNow: number,
): Promise<void> {
  await database.query(
    `WITH today AS (SELECT (now() AT TIME ZONE $1)::date AS day), counted AS (
       SELECT day, 'peak_players' AS kind, $2::bigint AS value FROM today
       UNION ALL
       SELECT day, 'new_accounts', (SELECT count(*) FROM account WHERE (created_at AT TIME ZONE $1)::date = day)
       FROM today
       UNION ALL
       SELECT day, 'active_accounts', (
         SELECT count(DISTINCT character_id) FROM play_session
           JOIN character c ON c.id = character_id JOIN account a ON a.id = c.account_id
         WHERE coalesce(ended_at, now()) >= day::timestamp AT TIME ZONE $1 AND a.provider <> 'deleted'
       ) + coalesce((
         SELECT value FROM daily_stat gone WHERE gone.day = today.day AND kind = 'gone_active'
       ), 0) FROM today
     )
     INSERT INTO daily_stat (day, kind, value) SELECT day, kind, value FROM counted
     ON CONFLICT (day, kind, key) DO UPDATE SET value = greatest(daily_stat.value, excluded.value)`,
    [timeZone, playersNow],
  );
  // Last, because it is the one that may not be repeated.
  await database.query(
    `WITH today AS (SELECT (now() AT TIME ZONE $1)::date AS day)
     INSERT INTO daily_stat (day, kind, key, value)
     SELECT day, added.kind, added.key, added.value
     FROM today, unnest($2::text[], $3::text[], $4::bigint[]) AS added (kind, key, value)
     ON CONFLICT (day, kind, key) DO UPDATE SET value = daily_stat.value + excluded.value`,
    [
      timeZone,
      tallies.map(({ kind }) => kind),
      tallies.map(({ key }) => key),
      tallies.map(({ value }) => value),
    ],
  );
}

export interface GameNumbers {
  /** The last 14 days, the newest first. */
  days: Array<{
    day: string;
    peak: number;
    active: number;
    fresh: number;
    coinsMade: number;
    coinsSpent: number;
  }>;
  deaths: Array<{ key: string; value: number }>;
  skills: Array<{ key: string; value: number }>;
  /** Of accounts whose second week has begun, or that left for good, how many played on three days of it. */
  secondWeek: { accounts: number; playedOnThreeDays: number };
  /** Of accounts whose seventh day after the first is over, or that left for good, how many played on it. */
  seventhDay: { accounts: number; returned: number };
}

export async function gameNumbers(database: Queryable, timeZone: string): Promise<GameNumbers> {
  const days = await database.query<Record<'day' | 'peak' | 'active' | 'fresh' | 'made' | 'spent', string>>(
    `WITH days AS (
       SELECT generate_series((now() AT TIME ZONE $1)::date - 13, (now() AT TIME ZONE $1)::date, '1 day')::date AS day
     ), coins AS (
       SELECT (at AT TIME ZONE $1)::date AS day,
         sum(quantity) FILTER (WHERE from_kind IN ('game', 'shop')) AS made,
         sum(quantity) FILTER (WHERE to_kind IN ('game', 'shop')) AS spent
       FROM value_ledger WHERE item = $2 AND at > now() - interval '15 days' GROUP BY 1
     )
     SELECT day::text,
       coalesce((SELECT value FROM daily_stat s WHERE s.day = days.day AND kind = 'peak_players'), 0) AS peak,
       coalesce((SELECT value FROM daily_stat s WHERE s.day = days.day AND kind = 'active_accounts'), 0) AS active,
       coalesce((SELECT value FROM daily_stat s WHERE s.day = days.day AND kind = 'new_accounts'), 0) AS fresh,
       coalesce(made, 0) AS made, coalesce(spent, 0) AS spent
     FROM days LEFT JOIN coins USING (day) ORDER BY day DESC`,
    [timeZone, COIN],
  );
  const totals = (kind: string) =>
    database.query<{ key: string; value: string }>(
      `SELECT key, sum(value) AS value FROM daily_stat
       WHERE kind = $1 AND day > (now() AT TIME ZONE $2)::date - 14 GROUP BY key ORDER BY 2 DESC`,
      [kind, timeZone],
    );
  const [deaths, skills] = [await totals('death'), await totals('skill_seconds')];
  const { rows } = await database.query<Record<'second' | 'three' | 'seventh' | 'returned', string>>(
    `WITH ${returns("provider <> 'deleted'", '$1')}, gone AS (
       -- Kept under the first day of their second week, so that they count from when they would have.
       SELECT coalesce(sum(value) FILTER (WHERE key = 'accounts' AND s.day <= today.day), 0) AS accounts,
         coalesce(sum(value) FILTER (WHERE key = 'three_days'), 0) AS three_days,
         coalesce(sum(value) FILTER (WHERE key = 'accounts' AND s.day < today.day), 0) AS seventh_accounts,
         coalesce(sum(value) FILTER (WHERE key = 'seventh_day' AND s.day < today.day), 0) AS seventh_day
       FROM daily_stat s, today WHERE kind = 'gone'
     ), staying AS (
       SELECT count(*) FILTER (WHERE day - first >= 7) AS second,
         count(*) FILTER (WHERE second_week >= 3) AS three,
         count(*) FILTER (WHERE day - first > 7) AS seventh,
         count(*) FILTER (WHERE day - first > 7 AND seventh) AS returned
       FROM people, today
     )
     SELECT second + accounts AS second, three + three_days AS three,
       seventh + seventh_accounts AS seventh, returned + seventh_day AS returned
     FROM staying, gone`,
    [timeZone],
  );
  const [row] = rows;
  const number = ({ key, value }: { key: string; value: string }) => ({ key, value: Number(value) });
  return {
    days: days.rows.map(({ day, peak, active, fresh, made, spent }) => ({
      day,
      peak: Number(peak),
      active: Number(active),
      fresh: Number(fresh),
      coinsMade: Number(made),
      coinsSpent: Number(spent),
    })),
    deaths: deaths.rows.map(number),
    skills: skills.rows.map(number),
    secondWeek: { accounts: Number(row?.second), playedOnThreeDays: Number(row?.three) },
    seventhDay: { accounts: Number(row?.seventh), returned: Number(row?.returned) },
  };
}
