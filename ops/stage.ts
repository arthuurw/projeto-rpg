/**
 * Tries a packaged version before it is put in operation: runs it by itself, with bots playing, and refuses
 * it when it does not keep up.
 *
 *   node ops/stage.ts <rpg-version.tar.gz> [--minutes 15] [--bots 50]
 *
 * TEST_DATABASE_URL, a PostgreSQL server where a database can be created and dropped; never the real one.
 */
import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { isMain, main, Refusal, say } from './lib.ts';
import { digestOf, passFor, Releases } from './releases.ts';

export async function stage(file: string, minutes: number, bots: number): Promise<void> {
  const home = await mkdtemp(join(tmpdir(), 'rpg-stage-'));
  try {
    const releases = new Releases(home);
    const version = await releases.unpack(file);
    say(`trying ${version} with ${bots} bots for ${minutes} min`);
    const child = spawn(
      process.execPath,
      ['tools/load/main.ts', '--bots', String(bots), '--seconds', String(Math.round(minutes * 60))],
      { cwd: releases.folder(version), stdio: 'inherit' },
    );
    const code = await new Promise((resolve) => child.once('exit', resolve));
    if (code !== 0) throw new Refusal(`${version} did not pass`);
    await writeFile(passFor(file), `${await digestOf(file)}\n`);
    say(`${version} passed`);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}

if (isMain(import.meta.url)) {
  await main(async () => {
    const { values, positionals } = parseArgs({
      options: { minutes: { type: 'string', default: '15' }, bots: { type: 'string', default: '50' } },
      allowPositionals: true,
    });
    const [file] = positionals;
    const [minutes, bots] = [Number(values.minutes), Number(values.bots)];
    if (!file || positionals.length > 1 || !(minutes > 0) || !(bots > 0)) {
      throw new Refusal('usage: node ops/stage.ts <file> [--minutes 15] [--bots 50]');
    }
    await stage(file, minutes, bots);
  });
}
