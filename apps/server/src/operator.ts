/**
 * Commands for whoever runs the server; there is no public route for them.
 *
 *   npm run operator -- delete-account "Character Name"
 *   npm run operator -- delete-account --account github:123
 */
import { parseArgs } from 'node:util';
import pg from 'pg';
import { deleteAccount } from './store.ts';

const { values, positionals } = parseArgs({
  options: { account: { type: 'string' } },
  allowPositionals: true,
});
// Names may have spaces: without quotes, the first word alone could be someone else's.
const [command, name, ...extra] = positionals;
const [provider, providerId] = values.account?.split(':') ?? [];
const target = provider && providerId ? { provider, providerId } : name ? { name } : null;
if (command !== 'delete-account' || !target || extra.length > 0 || (values.account && name)) {
  console.error('usage: npm run operator -- delete-account "<name>" | --account <provider>:<id>');
  process.exit(2);
}
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
const done = await deleteAccount({ query: (sql, args) => client.query(sql, args) }, target);
await client.end();
console.log(done ? 'account deleted; open connections end within 15 s' : 'no such account');
process.exit(done ? 0 : 1);
