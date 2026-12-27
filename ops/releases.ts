import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, readlink, rename, rm, symlink } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { Refusal, run } from './lib.ts';

/** Left beside a package that was tried with bots; it says which bytes were. */
export const passFor = (file: string) => `${file}.passed`;

export async function digestOf(file: string): Promise<string> {
  return createHash('sha256')
    .update(await readFile(file))
    .digest('hex');
}

/** Versions kept unpacked, to go back to. */
const KEPT = 5;

/**
 * Where the versions live: `releases/<version>`, with `current` and `previous` pointing at two of them. The
 * service runs whatever `current` points at.
 */
export class Releases {
  readonly home: string;

  constructor(home: string) {
    this.home = home;
  }

  folder(version: string): string {
    return join(this.home, 'releases', version);
  }

  /** `null` before the first one. */
  async pointedBy(link: 'current' | 'previous'): Promise<string | null> {
    return readlink(join(this.home, link)).then(basename, () => null);
  }

  /** Unpacks a version, leaving alone the ones that are there. Returns its name. */
  async unpack(file: string): Promise<string> {
    const names = await run('tar', ['--list', '--gzip', `--file=${file}`]);
    const [version = ''] = (names.split('\n', 1)[0] ?? '').split('/');
    if (!/^\d{12}-[0-9a-f]+$/.test(version)) throw new Refusal(`${file} was not made by ops/package.ts`);
    const folder = this.folder(version);
    if ((await readdir(folder).catch(() => [])).length === 0) {
      const partial = `${folder}.partial`;
      await rm(partial, { recursive: true, force: true });
      await mkdir(partial, { recursive: true });
      await run('tar', [
        '--extract',
        '--gzip',
        '--no-same-owner',
        '--strip-components=1',
        `--file=${file}`,
        `--directory=${partial}`,
      ]);
      await rename(partial, folder);
    }
    return version;
  }

  /** In one step: there is never a moment with no version. */
  async point(link: 'current' | 'previous', version: string): Promise<void> {
    const fresh = join(this.home, `.${link}`);
    await rm(fresh, { force: true });
    await symlink(join('releases', version), fresh);
    await rename(fresh, join(this.home, link));
  }

  async forgetOld(): Promise<void> {
    const kept = new Set([await this.pointedBy('current'), await this.pointedBy('previous')]);
    const all = (await readdir(join(this.home, 'releases'))).sort().reverse();
    for (const version of all.slice(KEPT)) {
      if (!kept.has(version)) await rm(this.folder(version), { recursive: true, force: true });
    }
  }
}
