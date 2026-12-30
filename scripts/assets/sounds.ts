/**
 * Sounds, from OpenGameArt. Needs `ffmpeg` and `unzip`, and in the packs folder, under their own names:
 *
 *   opengameart/<file>    from https://opengameart.org/sites/default/files/<file>
 *
 * Every effect is trimmed, brought to the same loudness and laid in one file, one after the other;
 * `sounds.json` says where each is. The backgrounds are in another, each joined to its own beginning.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const packs = process.argv[2] as string;
const out = 'apps/client/src/assets/sounds';
const RATE = 32_000;

/** The start of the SHA-256 of each file is its version. */
const VERSIONS = {
  'RPGsounds_Kenney.zip': '3ae398ad63e293f9',
  '100-CC0-wood-metal-SFX.zip': 'be6eba63b03409ac',
  '80-CC0-RPG-SFX_0.zip': '1c2f06ff4e8563b5',
  'sfx_100_v2.zip': '0fc61b4494e2e893',
  'water-splash-slime-sfx.zip': '7cd39abb49d4362a',
  'sfx_breaking_and_falling.zip': 'e6ee04d91c5f4d30',
  'park_ambience_birds.wav': 'dc1a5ac34b89cab7',
  'wave_01_cc0-18363__jasinski__alkaibeach.flac': 'fcfca178eca2eac5',
  'wave_02_cc0-18363__jasinski__alkaibeach.flac': '53b5c28c0edc36f0',
  'wave_03_cc0-18363__jasinski__alkaibeach.flac': 'fc795f95f352b354',
  'wave_04_cc0-18363__jasinski__alkaibeach.flac': '3c490e736365fdd6',
  'dungeon_ambient_1.ogg': 'df491823e4877371',
  'park_ambience_wind.wav': '5c381856745b4706',
  'Forest_Ambience.mp3': '9850aa1d0d5d66bd',
  'cricketsounds090613.wav': 'ecc088a3d1ab9672',
  'croak_01.mp3': 'a514e4d52a99efcd',
  'croak_03.mp3': '4d3c72d1f1736966',
  'croak_04.mp3': 'af592902c410ddcd',
};
type Source = keyof typeof VERSIONS;

const kenney = (...names: string[]) =>
  names.map((name) => ['RPGsounds_Kenney.zip', `OGG/${name}.ogg`] as const);
const metal = (...names: string[]) =>
  names.map((name) => ['100-CC0-wood-metal-SFX.zip', `${name}.ogg`] as const);
const rpg = (...names: string[]) => names.map((name) => ['80-CC0-RPG-SFX_0.zip', `${name}.ogg`] as const);
const mixed = (...names: string[]) =>
  names.map((name) => ['sfx_100_v2.zip', `sfx100v2_${name}.ogg`] as const);
const water = (...names: string[]) =>
  names.map((name) => ['water-splash-slime-sfx.zip', `${name}.ogg`] as const);
const falls = (...names: string[]) =>
  names.map((name) => ['sfx_breaking_and_falling.zip', `bfh1_${name}.ogg`] as const);

/** Each effect, in the variations it is drawn from. */
const EFFECTS: Record<string, ReadonlyArray<readonly [Source, string]>> = {
  step_soft: kenney('footstep04', 'footstep05', 'footstep06', 'footstep09'),
  step_hard: kenney('footstep00', 'footstep01', 'footstep02', 'footstep03'),
  step_wood: kenney('footstep07', 'footstep08', 'footstep09'),
  cut: rpg('blade_01', 'blade_02', 'blade_03'),
  punch: metal('wood_hit_05', 'wood_hit_07', 'wood_hit_09'),
  miss: mixed('air_01', 'air_02', 'air_03'),
  fall: rpg('creature_die_01', 'creature_hurt_01', 'creature_hurt_02'),
  mining: [...falls('rock_hit_01'), ...rpg('stones_01', 'stones_04')],
  smithing: [...mixed('metal_hit_01'), ...metal('metal_hit_01', 'metal_hit_04')],
  cooking: rpg('spell_fire_03', 'spell_fire_04', 'spell_fire_05'),
  fishing: water('splash_08', 'splash_09', 'splash_10'),
  gathered: rpg('item_misc_01', 'item_misc_02', 'item_misc_03'),
  coins: [...kenney('handleCoins', 'handleCoins2'), ...rpg('item_coins_01')],
  item: kenney('cloth1', 'dropLeather', 'handleSmallLeather'),
  click: kenney('metalClick', 'metalLatch', 'handleSmallLeather2'),
  // A blow taken is heard as a thud, apart from the ones given.
  hurt: falls('hit_02', 'hit_06', 'hit_07'),
};
/** A long, even rush of air cut to the shape of a swing: it rises and dies in a quarter of a second. */
const swing = (from: number) =>
  `atrim=${from}:${from + 0.22},asetpts=PTS-STARTPTS,afade=t=in:d=0.09,afade=t=out:st=0.09:d=0.13`;
/** What each effect, or one recording of it, is passed through before anything else. */
const FILTERS: Record<string, string> = {
  hurt: 'lowpass=f=900',
  'sfx100v2_air_01.ogg': swing(0.1),
  'sfx100v2_air_02.ogg': swing(0.2),
};
const LONGEST_SECONDS = 1.2;
/** Silence around each effect: some browsers keep the padding of the format, which moves everything a little. */
const GAP_SECONDS = 0.1;
/** Loudest twentieth of a second of every effect, and the most any of its peaks may reach. */
const LOUDNESS = 0.22;
const PEAK = 0.9;

function run(program: string, args: string[], input?: Buffer): Buffer {
  const { status, stdout, stderr, error } = spawnSync(program, args, { input, maxBuffer: 2 ** 28 });
  if (status !== 0) throw new Error(`${program} ${args.join(' ')}: ${error ?? stderr}`);
  return stdout;
}

/** One channel, as numbers from -1 to 1. */
function read(source: Source, inside: string | null, filter = 'anull'): Float32Array {
  const path = join(packs, 'opengameart', source);
  const bytes = readFileSync(path);
  const version = createHash('sha256').update(bytes).digest('hex');
  if (!version.startsWith(VERSIONS[source])) throw new Error(`${path} is not the version the game uses`);
  const file = inside ? run('unzip', ['-p', path, inside]) : bytes;
  const raw = ['-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'];
  const samples = run('ffmpeg', ['-v', 'error', '-i', '-', '-af', filter, ...raw], file);
  return new Float32Array(new Uint8Array(samples).buffer);
}

const peakOf = (samples: Float32Array) => samples.reduce((peak, value) => Math.max(peak, Math.abs(value)), 0);

function loudnessOf(samples: Float32Array): number {
  const window = Math.round(RATE / 20);
  let loudest = 0;
  for (let from = 0; from < samples.length; from += window / 2) {
    const part = samples.subarray(from, from + window);
    loudest = Math.max(loudest, part.reduce((sum, value) => sum + value * value, 0) / window);
  }
  return Math.sqrt(loudest);
}

function trimmed(samples: Float32Array, loudness = LOUDNESS): Float32Array {
  const silence = peakOf(samples) * 0.02;
  const start = samples.findIndex((value) => Math.abs(value) > silence);
  const end = Math.min(
    samples.findLastIndex((value) => Math.abs(value) > silence) + 1,
    start + LONGEST_SECONDS * RATE,
  );
  const kept = samples.slice(start, end);
  const gain = Math.min(loudness / loudnessOf(kept), PEAK / peakOf(kept));
  const fade = Math.min(kept.length, RATE * 0.05);
  return kept.map((value, i) => value * gain * Math.min(1, (kept.length - i) / fade));
}

/** Three rising bells, made for this game. */
function chime(): Float32Array {
  const samples = new Float32Array(RATE * 1.4);
  for (const [i, pitch] of [587.3, 740, 880].entries()) {
    const from = Math.round(i * 0.13 * RATE);
    for (let at = from; at < samples.length; at++) {
      const seconds = (at - from) / RATE;
      const bell = [1, 2.76, 5.4].reduce(
        (sum, overtone, k) =>
          sum +
          (Math.sin(2 * Math.PI * pitch * overtone * seconds) * Math.exp(-seconds * (4 + k * 5))) /
            (k * 2 + 1),
        0,
      );
      samples[at] = (samples[at] ?? 0) + bell * 0.25 * Math.min(1, seconds * 200);
    }
  }
  return samples;
}

interface Note {
  pitch: number;
  /** When it starts, and how fast it dies. */
  at: number;
  decay: number;
  /** Where the pitch ends up, as a share of where it starts. */
  falls?: number;
}

/** Signals, made for this game: each is told apart by how long it lasts and how high it is. */
function tune(seconds: number, notes: readonly Note[]): Float32Array {
  const samples = new Float32Array(Math.round(RATE * seconds));
  for (const { pitch, at, decay, falls = 1 } of notes) {
    let phase = 0;
    for (let i = Math.round(at * RATE); i < samples.length; i++) {
      const since = i / RATE - at;
      phase += (2 * Math.PI * pitch * (1 - (1 - falls) * Math.min(1, since / (seconds - at)))) / RATE;
      const voice = Math.sin(phase) + 0.3 * Math.sin(phase * 2) + 0.12 * Math.sin(phase * 3);
      samples[i] = (samples[i] ?? 0) + voice * 0.4 * Math.exp(-since * decay) * Math.min(1, since * 150);
    }
  }
  return samples;
}

const SIGNALS: Record<string, Float32Array> = {
  // Two low notes going down.
  death: tune(0.7, [
    { pitch: 196, at: 0, decay: 4, falls: 0.85 },
    { pitch: 130.8, at: 0.24, decay: 3.5, falls: 0.75 },
  ]),
  // Four going up, the last one held.
  quest: tune(0.95, [
    { pitch: 392, at: 0, decay: 9 },
    { pitch: 493.9, at: 0.11, decay: 9 },
    { pitch: 587.3, at: 0.22, decay: 9 },
    { pitch: 784, at: 0.33, decay: 3.5 },
  ]),
  // The same note twice, as a knock.
  asked: tune(0.42, [
    { pitch: 523.3, at: 0, decay: 22 },
    { pitch: 523.3, at: 0.16, decay: 16 },
  ]),
  // One short high one.
  said: tune(0.14, [{ pitch: 1046.5, at: 0, decay: 30 }]),
};

/** The foot leaving the wet ground, made for this game: a short hiss that closes as it dies. */
function wet(step: Float32Array, seed: number): Float32Array {
  const samples = new Float32Array(Math.round(RATE * 0.26));
  let [low, band, random] = [0, 0, seed];
  for (let i = 0; i < samples.length; i++) {
    const seconds = i / RATE;
    // Repeatable, so that the file only changes when something here does.
    random = (random * 1_103_515_245 + 12_345) % 2 ** 31;
    const cutoff = 500 + 2600 * Math.exp(-seconds * 16) + 700 * Math.sin(seconds * 95 + seed);
    const pull = 2 * Math.sin((Math.PI * Math.max(200, cutoff)) / RATE);
    low += pull * band;
    band += pull * (random / 2 ** 30 - 1 - low - 0.35 * band);
    const swell = Math.min(1, seconds * 90) * Math.exp(-seconds * 17);
    samples[i] = band * swell * 0.9 + (step[i] ?? 0) * 0.5;
  }
  return samples;
}

/** Lays pieces over a circle of some seconds, so that its end runs into its beginning. */
function circle(
  seconds: number,
  pieces: Array<{ samples: Float32Array; at: number; gain: number }>,
): Float32Array {
  const loop = new Float32Array(seconds * RATE);
  for (const { samples, at, gain } of pieces) {
    const fade = Math.min(RATE, samples.length / 2);
    for (let i = 0; i < samples.length; i++) {
      const edge = Math.min(1, i / fade, (samples.length - i) / fade);
      const place = (Math.round(at * RATE) + i) % loop.length;
      loop[place] = (loop[place] ?? 0) + (samples[i] as number) * gain * Math.sin((edge * Math.PI) / 2);
    }
  }
  return loop;
}

function evened(samples: Float32Array, loudness: number): Float32Array {
  const rms = Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);
  const gain = Math.min(loudness / rms, PEAK / peakOf(samples));
  return samples.map((value) => value * gain);
}

const SEA_SECONDS = 24;
const TOWN_SECONDS = 40;

function sea(): Float32Array {
  const waves = [1, 2, 3, 4].map((n) =>
    read(`wave_0${n}_cc0-18363__jasinski__alkaibeach.flac` as Source, null, 'lowpass=f=5000'),
  );
  const pieces = Array.from({ length: 20 }, (_, i) => ({
    samples: waves[(i * 3) % 4] as Float32Array,
    at: i * 1.2 + (i % 3) * 0.2,
    // Every fifth or so breaks closer.
    gain: 0.45 + 0.55 * Math.max(0, Math.sin(i * 1.3)),
  }));
  return evened(circle(SEA_SECONDS, pieces), 0.09);
}

function town(): Float32Array {
  // Recorded very low: what is brought up with the birds has to be cleaned first.
  const birds = read('park_ambience_birds.wav', null, 'highpass=f=350,afftdn=nr=20:nf=-50,lowpass=f=9000');
  const from = 10 * RATE;
  const samples = birds.slice(from, from + (TOWN_SECONDS + 1) * RATE);
  return evened(circle(TOWN_SECONDS, [{ samples, at: 0, gain: 1 }]), 0.05);
}

const MINE_SECONDS = 40;
const MARSH_SECONDS = 36;
const COAST_SECONDS = 40;

/** A loop's worth of one recording, and a second more to run into its beginning, brought to a loudness. */
function stretch(samples: Float32Array, from: number, seconds: number, loudness: number): Float32Array {
  const slice = samples.slice(from * RATE, (from + seconds + 1) * RATE);
  if (slice.length < (seconds + 1) * RATE) throw new Error(`a recording is shorter than ${seconds} s`);
  return evened(slice, loudness);
}

/** Low wind and drops in a cave. */
function mine(): Float32Array {
  const cave = stretch(read('dungeon_ambient_1.ogg', null, 'lowpass=f=8000'), 4, MINE_SECONDS, 0.06);
  return evened(circle(MINE_SECONDS, [{ samples: cave, at: 0, gain: 1 }]), 0.05);
}

/** Crickets all along, and a frog now and then, each where it is told so that the file does not change. */
function marsh(): Float32Array {
  const hiss = 'highpass=f=1200,afftdn=nr=18:nf=-45';
  const night = stretch(read('cricketsounds090613.wav', null, hiss), 0, MARSH_SECONDS, 0.04);
  const loop = circle(MARSH_SECONDS, [{ samples: night, at: 0, gain: 1 }]);
  const frogs = (['croak_01.mp3', 'croak_03.mp3', 'croak_04.mp3'] as const).map((name) =>
    trimmed(read(name, null, 'lowpass=f=2800'), 0.11),
  );
  const calls = [1.3, 2.4, 6.8, 9.1, 9.9, 14.6, 18.2, 19, 23.7, 27.5, 28.4, 32.9];
  for (const [i, at] of calls.entries()) {
    const frog = frogs[(i * 2) % frogs.length] as Float32Array;
    // Some are farther than others.
    const gain = 0.45 + 0.55 * Math.abs(Math.sin(i * 1.7));
    for (const [j, value] of frog.entries()) {
      const place = (Math.round(at * RATE) + j) % loop.length;
      loop[place] = (loop[place] ?? 0) + value * gain;
    }
  }
  return evened(loop, 0.045);
}

/** Wind in the open, and the woods behind it. */
function coast(): Float32Array {
  const wind = stretch(
    read('park_ambience_wind.wav', null, 'highpass=f=120,lowpass=f=6000'),
    60,
    COAST_SECONDS,
    0.05,
  );
  const woods = stretch(read('Forest_Ambience.mp3', null), 1, COAST_SECONDS, 0.025);
  const pieces = [wind, woods].map((samples) => ({ samples, at: 0, gain: 1 }));
  return evened(circle(COAST_SECONDS, pieces), 0.05);
}

function write(samples: Float32Array, name: string): void {
  const input = ['-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', '-'];
  const quality = ['-c:a', 'libmp3lame', '-b:a', '64k', '-map_metadata', '-1'];
  run('ffmpeg', ['-v', 'error', '-y', ...input, ...quality, join(out, name)], Buffer.from(samples.buffer));
}

function joined(parts: Float32Array[]): Float32Array {
  const all = new Float32Array(parts.reduce((sum, { length }) => sum + length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

const rounded = (seconds: number) => Math.round(seconds * 1000) / 1000;

mkdirSync(out, { recursive: true });

const gap = new Float32Array(GAP_SECONDS * RATE);
const parts: Float32Array[] = [gap];
const effects: Record<string, Array<{ at: number; seconds: number }>> = {};
const sounds = Object.entries(EFFECTS).flatMap(([name, takes]) =>
  takes.map(
    ([source, inside]) => [name, trimmed(read(source, inside, FILTERS[inside] ?? FILTERS[name]))] as const,
  ),
);
const steps = sounds.filter(([name]) => name === 'step_soft');
const own = [
  ...steps.slice(0, 3).map(([, step], i) => ['step_wet', trimmed(wet(step, i + 1))] as const),
  ['level', trimmed(chime())] as const,
  ...Object.entries(SIGNALS).map(([name, samples]) => [name, trimmed(samples)] as const),
];
for (const [name, samples] of [...sounds, ...own]) {
  const at = rounded(parts.reduce((sum, { length }) => sum + length, 0) / RATE);
  effects[name] = [...(effects[name] ?? []), { at, seconds: rounded(samples.length / RATE) }];
  parts.push(samples, gap);
}
write(joined(parts), 'effects.mp3');

/** With a second of itself on each side, so that the format may move it and the loop still closes. */
const loops: Record<string, { at: number; seconds: number }> = {};
const strips: Float32Array[] = [];
for (const [name, loop] of [
  ['sea', sea()],
  ['town', town()],
  ['mine', mine()],
  ['marsh', marsh()],
  ['coast', coast()],
] as const) {
  const at = strips.reduce((sum, { length }) => sum + length, 0) / RATE + 1;
  loops[name] = { at, seconds: loop.length / RATE };
  strips.push(loop.slice(-RATE), loop, loop.slice(0, RATE));
}
write(joined(strips), 'backgrounds.mp3');
writeFileSync(join(out, 'sounds.json'), `${JSON.stringify({ effects, loops }, null, 2)}\n`);
