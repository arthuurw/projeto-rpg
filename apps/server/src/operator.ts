/**
 * Commands for whoever runs the server; there is no public route for them.
 *
 *   npm run operator -- delete-account "Character Name"
 *   npm run operator -- delete-account --account github:123
 *   npm run operator -- audit
 */
import { parseArgs } from 'node:util';
import pg from 'pg';
import { deleteAccount } from './db/accounts.ts';
import { audit } from './db/characters.ts';

const { values, positionals } = parseArgs({
  options: { account: { type: 'string' } },
  allowPositionals: true,
});
// Names may have spaces: without quotes, the first word alone could be someone else's.
const [command, name, ...extra] = positionals;
const [provider, providerId] = values.account?.split(':') ?? [];
const target = provider && providerId ? { provider, providerId } : name ? { name } : null;
const wellFormed =
  command === 'audit'
    ? !target
    : command === 'delete-account' && target && extra.length === 0 && !(values.account && name);
if (!wellFormed) {
  console.error('usage: npm run operator -- audit | delete-account "<name>" | --account <provider>:<id>');
  process.exit(2);
}
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
const succeeded = target ? await erase(target) : await compare();
await client.end();
process.exit(succeeded ? 0 : 1);

async function erase(who: NonNullable<typeof target>): Promise<boolean> {
  const done = await deleteAccount({ query: (sql, args) => client.query(sql, args) }, who);
  console.log(done ? 'account deleted; open connections end within 15 s' : 'no such account');
  return done;
}

/** Says whether what everyone has is what the ledger says they should have. */
async function compare(): Promise<boolean> {
  const differences = await audit(client);
  for (const { characterId, item, held, recorded } of differences) {
    console.log(`character ${characterId}, ${item}: has ${held}, the ledger says ${recorded}`);
  }
  console.log(differences.length === 0 ? 'every item is accounted for' : `${differences.length} differences`);
  return differences.length === 0;
}
