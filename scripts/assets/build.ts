/**
 * Rebuilds the art in `apps/client/src/assets` from the CC0 packs listed in CREDITS.md.
 *
 *   node scripts/assets/build.ts <packs folder> [part...]
 *
 * Each part says which packs it reads and where they go in that folder; without any named, all are rebuilt.
 */
const PARTS = ['people', 'scenery', 'gear', 'ground', 'sounds', 'icons'];

const [packs, ...chosen] = process.argv.slice(2);
if (!packs || chosen.some((part) => !PARTS.includes(part)))
  throw new Error(`usage: node scripts/assets/build.ts <packs folder> [${PARTS.join('|')}]...`);

for (const part of chosen.length > 0 ? chosen : PARTS) await import(`./${part}.ts`);
