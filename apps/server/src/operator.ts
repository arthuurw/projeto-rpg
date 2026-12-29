/**
 * Commands for whoever runs the server; there is no public route for them. People are given by the name
 * of the character, or with `--account github:123`.
 *
 *   npm run operator -- audit
 *   npm run operator -- reports [--days 7]
 *   npm run operator -- mute "Character Name" [--hours 24]
 *   npm run operator -- unmute "Character Name"
 *   npm run operator -- ban "Character Name" [--hours 72]
 *   npm run operator -- unban "Character Name"
 *   npm run operator -- close entrance | trades | market
 *   npm run operator -- open entrance | trades | market
 *   npm run operator -- announce [--minutes 5]
 *   npm run operator -- cancel-announce
 *   npm run operator -- feedback [--days 30]
 *   npm run operator -- delete-account "Character Name" [--lift-sanctions]
 *
 * Without `--hours` a sanction has no end.
 */
import { parseArgs } from 'node:util';
import pg from 'pg';
import { versionOfThis } from './config.ts';
import { deleteAccount } from './db/accounts.ts';
import { audit } from './db/characters.ts';
import type { Database } from './db/database.ts';
import { reportedAnswers } from './db/feedback.ts';
import { type AccountTarget, lift, recentReports, type SanctionKind, sanction } from './db/moderation.ts';
import { planMaintenance, SWITCHES, type SwitchName, turn } from './db/operation.ts';
import { renderReport } from './feedback-report.ts';

type Queryable = Pick<Database, 'query'>;

const { values, positionals } = parseArgs({
  options: {
    account: { type: 'string' },
    days: { type: 'string' },
    hours: { type: 'string' },
    minutes: { type: 'string', default: '5' },
    'lift-sanctions': { type: 'boolean', default: false },
  },
  allowPositionals: true,
});
// Names may have spaces: without quotes, the first word alone could be someone else's.
const [command = '', name, ...extra] = positionals;
const target = targetFrom(values.account, name);

/** Each returns whether it did what it was asked. */
const ABOUT_SOMEONE: Record<string, (database: Queryable, who: AccountTarget) => Promise<boolean>> = {
  'delete-account': erase,
  mute: (database, who) => punish(database, who, 'mute'),
  ban: (database, who) => punish(database, who, 'ban'),
  unmute: (database, who) => forgive(database, who, 'mute'),
  unban: (database, who) => forgive(database, who, 'ban'),
};
const ABOUT_EVERYONE: Record<string, (database: Queryable) => Promise<boolean>> = {
  audit: compare,
  feedback: reportFeedback,
  reports: listReports,
  announce: (database) => announce(database, Number(values.minutes)),
  'cancel-announce': (database) => announce(database, null),
};
const part = SWITCHES.find((known) => known === name);
const ABOUT_PARTS: Record<string, (database: Queryable, which: SwitchName) => Promise<boolean>> = {
  close: (database, which) => flip(database, which, true),
  open: (database, which) => flip(database, which, false),
};

const single = ABOUT_SOMEONE[command];
const general = ABOUT_EVERYONE[command];
const partial = ABOUT_PARTS[command];
const run =
  single && target
    ? (database: Queryable) => single(database, target)
    : partial && part
      ? (database: Queryable) => partial(database, part)
      : name || values.account
        ? null
        : general;
const numbers = [values.days, values.hours, values.minutes].every(
  (value) => value === undefined || Number(value) > 0,
);
if (!run || extra.length > 0 || !numbers) {
  console.error(
    `usage: npm run operator -- audit | reports [--days 7] | feedback [--days 30]
  | close | open  entrance | trades | market
  | announce [--minutes 5] | cancel-announce
  | mute | unmute | ban | unban | delete-account  "<name>" or --account <provider>:<id>
    mute and ban take --hours; without it there is no end
    delete-account takes --lift-sanctions`,
  );
  process.exit(2);
}
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
const succeeded = await run({ query: (sql, args) => client.query(sql, args) });
await client.end();
process.exit(succeeded ? 0 : 1);

function targetFrom(account: string | undefined, character: string | undefined): AccountTarget | null {
  if (account && character) return null;
  const [provider, providerId] = account?.split(':') ?? [];
  if (provider && providerId) return { provider, providerId };
  return character ? { name: character } : null;
}

async function reportFeedback(database: Queryable): Promise<boolean> {
  const days = Number(values.days ?? 30);
  process.stdout.write(
    renderReport(await reportedAnswers(database, days), { days, version: versionOfThis() }),
  );
  return true;
}

async function flip(database: Queryable, which: SwitchName, off: boolean): Promise<boolean> {
  await turn(database, which, off);
  console.log(`${which} ${off ? 'closed' : 'open'}, within 15 s`);
  return true;
}

async function announce(database: Queryable, minutes: number | null): Promise<boolean> {
  await planMaintenance(database, minutes);
  console.log(
    minutes === null ? 'called off' : `players will be told within 15 s: stopping in ${minutes} min`,
  );
  return true;
}

async function erase(database: Queryable, who: AccountTarget): Promise<boolean> {
  const outcome = await deleteAccount(database, who, {
    liftSanctions: values['lift-sanctions'],
    timeZone: process.env.GAME_TIME_ZONE,
  });
  console.log(
    {
      deleted: 'account deleted; open connections end within 15 s',
      not_found: 'no such account',
      sanctioned:
        'not deleted: there is a sanction in force, and without the account the person could come back as new; repeat with --lift-sanctions to accept that',
    }[outcome],
  );
  return outcome === 'deleted';
}

async function punish(database: Queryable, who: AccountTarget, kind: SanctionKind): Promise<boolean> {
  const hours = values.hours === undefined ? null : Number(values.hours);
  const done = await sanction(database, who, kind, hours);
  const length = hours === null ? 'with no end' : `for ${hours} h`;
  console.log(done ? `${kind} ${length}, in force within 15 s` : 'no such account');
  return done;
}

async function forgive(database: Queryable, who: AccountTarget, kind: SanctionKind): Promise<boolean> {
  const lifted = await lift(database, who, kind);
  console.log(lifted > 0 ? `${kind} lifted, within 15 s` : `no ${kind} in force`);
  return lifted > 0;
}

async function listReports(database: Queryable): Promise<boolean> {
  const reports = await recentReports(database, Number(values.days ?? 7));
  for (const { at, reason, reporter, target: accused, messages } of reports) {
    console.log(`${at.toISOString()} ${reason}: "${accused}", reported by "${reporter}"`);
    for (const message of messages) console.log(`    ${message.at.toISOString()} ${message.text}`);
  }
  if (reports.length === 0) console.log('no reports');
  return true;
}

/** Says whether what everyone has is what the ledger says they should have. */
async function compare(database: Queryable): Promise<boolean> {
  const differences = await audit(database as Pick<pg.ClientBase, 'query'>);
  for (const { owner, ownerId, item, held, recorded } of differences) {
    console.log(`${owner} ${ownerId}, ${item}: has ${held}, the ledger says ${recorded}`);
  }
  console.log(differences.length === 0 ? 'every item is accounted for' : `${differences.length} differences`);
  return differences.length === 0;
}
