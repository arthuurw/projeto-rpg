import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const root = new URL('../../../', import.meta.url);
const ART = /\.(glb|gltf|png|jpe?g|webp|svg|ogg|mp3|wav|woff2?|ttf)$/;

it('credits every art file, always as CC0', () => {
  const files = ['apps/client/src/assets', 'apps/client/public'].flatMap((folder) =>
    readdirSync(new URL(folder, root), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && ART.test(entry.name))
      .map((entry) => `${entry.parentPath}/${entry.name}`.replaceAll('\\', '/'))
      .map((path) => path.slice(path.indexOf('apps/client/'))),
  );
  const rows = readFileSync(new URL('CREDITS.md', root), 'utf8')
    .split('\n')
    .map((line) => line.split('|').map((cell) => cell.trim()))
    .filter((cells) => cells[1]?.startsWith('`'));
  expect(rows.map((cells) => cells[1]?.replaceAll('`', '')).sort()).toEqual(files.sort());
  for (const [, file, source, author, license] of rows) {
    expect([file, source !== '', author !== '', license]).toEqual([file, true, true, 'CC0']);
  }
});
