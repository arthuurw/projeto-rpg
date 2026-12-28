/**
 * Reads the packs kept in the `art-packs` release of the repository, zipped as their author ships them:
 *
 *   gh release download art-packs --dir <packs folder>
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { type Document, type GLTF, NodeIO } from '@gltf-transform/core';

const io = new NodeIO();

export function run(program: string, args: string[], input?: Uint8Array): Buffer {
  const { status, stdout, stderr, error } = spawnSync(program, args, { input, maxBuffer: 2 ** 30 });
  if (status !== 0) throw new Error(`${program} ${args.slice(0, 8).join(' ')}: ${error ?? stderr}`);
  return stdout;
}

/** Puts all the files in place, or none: only the last step, which is a change of name, can stop halfway. */
export function replaceTogether(files: ReadonlyArray<{ path: string; bytes: Uint8Array }>): void {
  for (const { path, bytes } of files) writeFileSync(`${path}.new`, bytes);
  for (const { path } of files) renameSync(`${path}.new`, path);
}

export class Pack {
  private readonly zip: string;
  private readonly root: string;

  /** `version` is the start of the SHA-256 of the zip; `root` is the folder everything is in, if any. */
  constructor(folder: string, name: string, version: string, root = '') {
    this.zip = join(folder, name);
    this.root = root;
    const found = createHash('sha256').update(readFileSync(this.zip)).digest('hex');
    if (!found.startsWith(version)) throw new Error(`${this.zip} is not the version the game uses`);
  }

  file(path: string): Buffer {
    // The names in the packs have brackets, which `unzip` would take for a pattern.
    return run('unzip', ['-p', this.zip, posix.join(this.root, path).replace(/[[\]*?]/g, '\\$&')]);
  }

  /** A model without its pictures, which are read on their own: some name files the pack does not have. */
  async model(path: string): Promise<Document> {
    if (path.endsWith('.glb')) return io.readBinary(this.file(path));
    const json = JSON.parse(this.file(path).toString()) as GLTF.IGLTF;
    const resources: Record<string, Uint8Array<ArrayBuffer>> = {};
    for (const { uri } of json.buffers ?? [])
      if (uri) resources[uri] = new Uint8Array(this.file(posix.join(posix.dirname(path), decodeURI(uri))));
    for (const { uri } of json.images ?? []) if (uri) resources[uri] = new Uint8Array();
    return io.readJSON({ json, resources });
  }

  /** A picture brought to a size, as red, green and blue bytes, and how solid each point is if asked for. */
  pixels(path: string, width: number, height = width, format: 'rgb24' | 'rgba' = 'rgb24'): Buffer {
    const scale = `scale=${width}:${height}:flags=area`;
    const raw = ['-f', 'rawvideo', '-pix_fmt', format, '-'];
    const pixels = run('ffmpeg', ['-v', 'error', '-i', '-', '-vf', scale, ...raw], this.file(path));
    if (pixels.length !== width * height * (format === 'rgba' ? 4 : 3))
      throw new Error(`${path}: unexpected size`);
    return pixels;
  }
}
