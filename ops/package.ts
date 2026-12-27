/**
 * Makes one file with everything a version needs to run.
 *
 *   node ops/package.ts [--out <folder>]
 *
 * Prints the path of the file. The version is the time and the id of the commit it was made from.
 */
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { isMain, main, Refusal, ROOT, run, say } from './lib.ts';

/** Folders and files that go in; the tests and the source of the page do not. */
const CONTENTS = [
  'LICENSE',
  'CREDITS.md',
  'package.json',
  'package-lock.json',
  'apps/client/package.json',
  'apps/client/dist',
  'apps/server/package.json',
  'apps/server/migrations',
  'apps/server/src',
  'packages/content/package.json',
  'packages/content/data',
  'packages/content/src',
  'packages/protocol/package.json',
  'packages/protocol/src',
  'packages/rules/package.json',
  'packages/rules/src',
  'docs/operacao.md',
  'ops',
  'tools/fake-provider.ts',
  'tools/game-server.ts',
  'tools/load',
  'tools/player.ts',
  'tools/server-process.ts',
  'tools/test-database.ts',
];

export async function pack(out: string): Promise<string> {
  const changes = await run('git', ['status', '--porcelain']);
  if (changes.trim()) throw new Refusal(`there are changes not committed:\n${changes}`);
  // In UTC, so that versions sort by when they were made wherever that was.
  const [commit = '', date = ''] = (
    await run('git', ['log', '-1', '--format=%h %cd', '--date=format-local:%Y%m%d%H%M'], {
      env: { TZ: 'UTC' },
    })
  )
    .trim()
    .split(' ');
  const version = `${date}-${commit}`;
  await run('npm', ['run', 'build']);
  return assemble(version, out);
}

export async function assemble(version: string, out: string): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'rpg-package-'));
  try {
    const root = join(folder, version);
    for (const path of CONTENTS) await cp(join(ROOT, path), join(root, path), { recursive: true });
    await writeFile(join(root, 'VERSION'), `${version}\n`);
    // Only what the server needs, exactly as in the lock file, and running nothing of theirs.
    await run('npm', ['ci', '--omit=dev', '--workspace=@rpg/server', '--ignore-scripts', '--no-audit'], {
      cwd: root,
    });
    await mkdir(out, { recursive: true });
    const file = resolve(out, `rpg-${version}.tar.gz`);
    await run('tar', ['--create', '--gzip', `--file=${file}`, `--directory=${folder}`, version]);
    say(`packaged ${file}`);
    return file;
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

if (isMain(import.meta.url)) {
  await main(async () => {
    const { values } = parseArgs({ options: { out: { type: 'string', default: 'releases' } } });
    await pack(values.out);
  });
}
