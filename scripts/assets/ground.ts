/**
 * Ground textures, from ambientCG. Needs `ffmpeg` and `unzip`, and in the packs folder:
 *
 *   ambientCG/<name>.zip    from https://ambientcg.com/get?file=<name>_1K-JPG.zip
 *
 * The game lights the ground without relief maps, so the relief is painted into the colour here. Each texture
 * is also pulled to the colour its terrain has in the game, which is the one on the minimap.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Terrain } from '@rpg/content';
import { GROUND, TEXTURE_SIZE, TEXTURES } from '../../apps/client/src/render/ground.ts';

const packs = process.argv[2] as string;
const out = 'apps/client/src/assets/textures';
const PIXELS = TEXTURE_SIZE * TEXTURE_SIZE;

/** The start of the SHA-256 of each file is its version: the site replaces files without renaming them. */
const VERSIONS = {
  Grass004: '4b63495f459db848',
  Ground051: '884f8d718e12715d',
  Ground054: 'b325ec2f167dce95',
  Ground068: 'f2404d148ba3fd04',
  Ground071: '1c9a5a27caeb8f71',
  Ground079S: '0112b7b5727f3299',
  Ground080: '2a615944f0fe8ca9',
  Planks037A: 'df255df16475bad2',
  Rock058: '4d47ea9579507e4a',
};

/** What each terrain is made of, and how much its relief shows. */
const SOURCES: Record<Terrain, { name: keyof typeof VERSIONS; relief: number }> = {
  water: { name: 'Ground080', relief: 0.6 },
  sand: { name: 'Ground080', relief: 0.8 },
  grass: { name: 'Grass004', relief: 0.7 },
  path: { name: 'Ground079S', relief: 1.3 },
  dirt: { name: 'Ground071', relief: 1 },
  rock: { name: 'Rock058', relief: 1.2 },
  mud: { name: 'Ground051', relief: 1 },
  bog: { name: 'Ground068', relief: 0.8 },
  seabed: { name: 'Ground054', relief: 1.2 },
  plank: { name: 'Planks037A', relief: 1 },
};

function run(program: string, args: string[], input?: Buffer): Buffer {
  const { status, stdout, stderr, error } = spawnSync(program, args, { input, maxBuffer: 2 ** 28 });
  if (status !== 0) throw new Error(`${program} ${args.join(' ')}: ${error ?? stderr}`);
  return stdout;
}

/** One picture of a texture, as red, green and blue bytes. */
function read(name: keyof typeof VERSIONS, picture: string): Buffer {
  const zip = join(packs, 'ambientCG', `${name}.zip`);
  const version = createHash('sha256').update(readFileSync(zip)).digest('hex');
  if (!version.startsWith(VERSIONS[name])) throw new Error(`${zip} is not the version the game uses`);
  const file = run('unzip', ['-p', zip, `${name}_1K-JPG_${picture}.jpg`]);
  const scale = `scale=${TEXTURE_SIZE}:${TEXTURE_SIZE}:flags=area`;
  const raw = ['-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'];
  const pixels = run('ffmpeg', ['-v', 'error', '-i', '-', '-vf', scale, ...raw], file);
  if (pixels.length !== PIXELS * 3) throw new Error(`${name} ${picture}: unexpected size`);
  return pixels;
}

const toLinear = (byte: number) => (byte / 255) ** 2.2;
const toByte = (linear: number) => Math.round(Math.min(1, Math.max(0, linear)) ** (1 / 2.2) * 255);

function paint(terrain: Terrain): Buffer {
  const { name, relief } = SOURCES[terrain];
  const [color, normal, occlusion] = ['Color', 'NormalGL', 'AmbientOcclusion'].map((picture) =>
    read(name, picture),
  ) as [Buffer, Buffer, Buffer];
  const linear = new Float32Array(PIXELS * 3);
  const mean = [0, 0, 0];
  for (let i = 0; i < PIXELS; i++) {
    // Light from the north-west, where the sun of the game is.
    const slope = (128 - (normal[i * 3] as number) + (normal[i * 3 + 1] as number) - 128) / 128;
    const shade = Math.max(0.15, 1 + slope * relief) * ((occlusion[i * 3] as number) / 255) ** relief;
    for (let c = 0; c < 3; c++) {
      const value = toLinear(color[i * 3 + c] as number) * shade;
      linear[i * 3 + c] = value;
      mean[c] = (mean[c] as number) + value / PIXELS;
    }
  }
  const target = [16, 8, 0].map((shift) => toLinear((GROUND[terrain].color >> shift) & 255));
  const gain = target.map((value, c) => value / (mean[c] as number));
  return Buffer.from(linear.map((value, i) => toByte(value * (gain[i % 3] as number))));
}

mkdirSync(out, { recursive: true });
const strip = Buffer.concat(TEXTURES.map(paint));
const size = `${TEXTURE_SIZE}x${TEXTURE_SIZE * TEXTURES.length}`;
run(
  'ffmpeg',
  [
    ...['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', size, '-i', '-'],
    ...['-c:v', 'libwebp', '-quality', '80', '-compression_level', '6', join(out, 'ground.webp')],
  ],
  strip,
);
