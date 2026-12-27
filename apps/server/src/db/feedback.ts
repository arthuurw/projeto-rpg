import type { Database } from './database.ts';

type Queryable = Pick<Database, 'query'>;

export const MAX_ANSWER_LENGTH = 1000;
export const WILL_RETURN = ['yes', 'maybe', 'no'] as const;
const KEPT_MONTHS = 12;
/** Played on the same day before being asked on the way out. */
const OFFER_AFTER_MINUTES = 20;

/** Every question may be left out, but not all of them. */
export interface Answers {
  fun: number | null;
  willReturn: (typeof WILL_RETURN)[number] | null;
  liked: string | null;
  disliked: string | null;
}

const ANSWERS = 'fun, will_return AS "willReturn", liked, disliked';
const today = (parameter: string) => `(now() AT TIME ZONE ${parameter})::date`;

/** What the account has answered today, and whether to ask before it leaves. */
export async function readFeedback(
  database: Queryable,
  accountId: string,
  timeZone: string,
): Promise<{ today: Answers | null; offer: boolean }> {
  const { rows: answered } = await database.query<Answers>(
    `SELECT ${ANSWERS} FROM feedback WHERE account_id = $1 AND day = ${today('$2')}`,
    [accountId, timeZone],
  );
  const { rows } = await database.query<{ offer: boolean }>(
    `SELECT a.feedback_declined_on IS DISTINCT FROM ${today('$2')} AND coalesce((
       SELECT sum(coalesce(p.ended_at, now()) - greatest(p.started_at, ${today('$2')}::timestamp AT TIME ZONE $2))
       FROM play_session p JOIN character c ON c.id = p.character_id
       WHERE c.account_id = a.id AND coalesce(p.ended_at, now()) > ${today('$2')}::timestamp AT TIME ZONE $2
     ), interval '0') >= $3 * interval '1 minute' AS offer
     FROM account a WHERE a.id = $1`,
    [accountId, timeZone, OFFER_AFTER_MINUTES],
  );
  const [mine = null] = answered;
  return { today: mine, offer: mine === null && (rows[0]?.offer ?? false) };
}

/** The last answer of the day is the one that counts. */
export async function saveFeedback(
  database: Queryable,
  accountId: string,
  { fun, willReturn, liked, disliked }: Answers,
  { timeZone, version }: { timeZone: string; version: string },
): Promise<void> {
  await database.query(
    `INSERT INTO feedback (account_id, day, fun, will_return, liked, disliked, version)
     VALUES ($1, ${today('$2')}, $3, $4, $5, $6, coalesce((
       SELECT p.version FROM play_session p JOIN character c ON c.id = p.character_id
       WHERE c.account_id = $1 ORDER BY p.started_at DESC LIMIT 1
     ), $7))
     ON CONFLICT (account_id, day) DO UPDATE SET fun = excluded.fun, will_return = excluded.will_return,
       liked = excluded.liked, disliked = excluded.disliked, version = excluded.version, at = now()`,
    [accountId, timeZone, fun, willReturn, liked, disliked, version],
  );
}

export async function declineFeedback(
  database: Queryable,
  accountId: string,
  timeZone: string,
): Promise<void> {
  await database.query(`UPDATE account SET feedback_declined_on = ${today('$2')} WHERE id = $1`, [
    accountId,
    timeZone,
  ]);
}

export async function eraseOldFeedback(database: Queryable): Promise<number> {
  const { rowCount } = await database.query(
    'DELETE FROM feedback WHERE at < now() - make_interval(months => $1)',
    [KEPT_MONTHS],
  );
  return rowCount ?? 0;
}

export interface ReportedAnswer extends Answers {
  version: string;
  hoursPlayed: number;
  /** The last of its author, the one that counts for the summary. */
  latest: boolean;
}

/** Nothing here says whose each answer is, nor from when; the order is drawn for the same reason. */
export async function reportedAnswers(database: Queryable, days: number): Promise<ReportedAnswer[]> {
  const { rows } = await database.query<ReportedAnswer>(
    `SELECT ${ANSWERS}, version,
       row_number() OVER (PARTITION BY account_id ORDER BY day DESC) = 1 AS latest,
       coalesce((
         SELECT extract(epoch FROM sum(coalesce(p.ended_at, now()) - p.started_at)) / 3600
         FROM play_session p JOIN character c ON c.id = p.character_id WHERE c.account_id = f.account_id
       ), 0)::float8 AS "hoursPlayed"
     FROM feedback f WHERE at > now() - make_interval(days => $1) ORDER BY random()`,
    [days],
  );
  return rows;
}
