/**
 * The village, the trees and the stones, from two packs by Quaternius in the `art-packs` release (see `pack.ts`).
 * Needs `ffmpeg` and `unzip`.
 *
 * The village comes in pieces of 2 by 3 metres, and `village.ts` says how each building is put together. The
 * pack repeats its pictures over the pieces, so they are not packed in one: each is a layer, and each corner of a
 * mesh says which layer it takes its colour from. That way a whole building is one drawing.
 */
import { writeFileSync } from 'node:fs';
import { type Accessor, Document, NodeIO, type TypedArray } from '@gltf-transform/core';
import { worldMap } from '@rpg/content';
import { MeshoptSimplifier } from 'meshoptimizer';
import { FURNITURE, MATTER_SIZE, MATTERS, type Matter } from '../../apps/client/src/render/matter.ts';
import { fewer } from './mesh.ts';
import { Pack, run } from './pack.ts';
import { type Build, MODELS, type Piece } from './village.ts';

const packs = process.argv[2] as string;
const village = new Pack(
  packs,
  'Medieval.Village.MegaKit.Standard.zip',
  'e60dea67c10f30dc',
  'Medieval Village MegaKit[Standard]',
);
const nature = new Pack(packs, 'Stylized.Nature.MegaKit.Standard.zip', '298f6732b872e4cf');

/** The picture of each matter; the ones without are painted here. */
const PICTURES: Partial<Record<Matter, [pack: Pack, path: string]>> = {
  wood: [village, 'Textures/T_WoodTrim_BaseColor.png'],
  stone: [village, 'Textures/T_RockTrim_BaseColor.png'],
  brick: [village, 'Textures/T_Brick_BaseColor.png'],
  rubble: [village, 'Textures/T_UnevenBrick_BaseColor.png'],
  plaster: [village, 'Textures/T_Plaster_BaseColor.png'],
  tiles: [village, 'Textures/T_RoundTiles_BaseColor.png'],
  metal: [village, 'glTF/T_MetalOrnaments_BaseColor.png'],
  bark: [nature, 'Textures/Bark_NormalTree.png'],
  leaves: [nature, 'Textures/Leaves_NormalTree_C.png'],
  needles: [nature, 'Textures/Leaf_Pine_C.png'],
  rock: [nature, 'Textures/Rocks_Diffuse.png'],
  plants: [nature, 'Textures/Leaves.png'],
  grass: [nature, 'Textures/Grass.png'],
};
/** By the name the packs give to a material. */
const MATERIALS: Array<[RegExp, Matter]> = [
  [/WoodTrim/, 'wood'],
  [/RockTrim/, 'stone'],
  [/UnevenBrick/, 'rubble'],
  [/Brick/, 'brick'],
  [/Plaster/, 'plaster'],
  [/RoundTiles/, 'tiles'],
  [/Metal/, 'metal'],
  [/Glass/, 'glass'],
  [/^Bark/, 'bark'],
  [/^Leaves_Pine/, 'needles'],
  [/^Leaves_/, 'leaves'],
  [/^Leaves/, 'plants'],
  [/^Rocks/, 'rock'],
  [/^Grass/, 'grass'],
];

export interface Solid {
  positions: number[];
  normals: number[];
  uvs: number[];
  matters: number[];
  indices: number[];
}
const nothing = (): Solid => ({ positions: [], normals: [], uvs: [], matters: [], indices: [] });

function add(all: Solid, one: Solid): void {
  const start = all.matters.length;
  for (const key of ['positions', 'normals', 'uvs', 'matters'] as const)
    for (const value of one[key]) all[key].push(value);
  for (const index of one.indices) all.indices.push(index + start);
}

function elementOf(accessor: Accessor | null, i: number): number[] {
  if (!accessor) throw new Error('a mesh without what it needs');
  return accessor.getElement(i, [] as number[]);
}

const solids = new Map<string, Promise<Solid>>();
/** A model of the packs as its author made it. */
function solidOf(name: string): Promise<Solid> {
  const known = solids.get(name) ?? readSolid(name);
  solids.set(name, known);
  return known;
}

async function readSolid(name: string): Promise<Solid> {
  const isNature = /Tree|Pine|Rock_|Plant|Grass|Fern|Bush/.test(name);
  const document = await (isNature ? nature : village).model(`glTF/${name}.gltf`);
  const all = nothing();
  for (const node of document.getRoot().listNodes()) {
    const m = node.getWorldMatrix();
    for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
      const material = primitive.getMaterial()?.getName() ?? '';
      const matter = MATERIALS.find(([pattern]) => pattern.test(material.replace('MI_', '')))?.[1];
      if (!matter) throw new Error(`${name}: no matter for ${material}`);
      const one = nothing();
      const position = primitive.getAttribute('POSITION');
      for (let i = 0; i < (position?.getCount() ?? 0); i++) {
        const [x, y, z] = elementOf(position, i) as [number, number, number];
        const [nx, ny, nz] = elementOf(primitive.getAttribute('NORMAL'), i) as [number, number, number];
        const row = (r: 0 | 1 | 2, a: number, b: number, c: number) =>
          m[r] * a + (m[4 + r] as number) * b + (m[8 + r] as number) * c;
        one.positions.push(row(0, x, y, z) + m[12], row(1, x, y, z) + m[13], row(2, x, y, z) + m[14]);
        const normal = [row(0, nx, ny, nz), row(1, nx, ny, nz), row(2, nx, ny, nz)];
        const length = Math.hypot(...normal) || 1;
        one.normals.push(...normal.map((value) => value / length));
        one.uvs.push(...elementOf(primitive.getAttribute('TEXCOORD_0'), i));
        one.matters.push(MATTERS.indexOf(matter));
      }
      one.indices.push(...(primitive.getIndices()?.getArray() ?? []));
      add(all, one);
    }
  }
  return all;
}

/** Only the triangles whose corners `keep` accepts, by matter. */
function only(solid: Solid, keep: (matter: Matter, corners: number[][]) => boolean): Solid {
  const indices: number[] = [];
  for (let i = 0; i < solid.indices.length; i += 3) {
    const triangle = solid.indices.slice(i, i + 3);
    const corners = triangle.map((corner) => solid.positions.slice(corner * 3, corner * 3 + 3));
    if (keep(MATTERS[solid.matters[triangle[0] as number] as number] as Matter, corners))
      indices.push(...triangle);
  }
  return compact({ ...solid, indices });
}

/** Without the corners nothing uses. */
function compact(solid: Solid): Solid {
  const kept = nothing();
  const seen = new Map<number, number>();
  for (const old of solid.indices) {
    let now = seen.get(old);
    if (now === undefined) {
      now = seen.size;
      seen.set(old, now);
      kept.positions.push(...solid.positions.slice(old * 3, old * 3 + 3));
      kept.normals.push(...solid.normals.slice(old * 3, old * 3 + 3));
      kept.uvs.push(...solid.uvs.slice(old * 2, old * 2 + 2));
      kept.matters.push(solid.matters[old] as number);
    }
    kept.indices.push(now);
  }
  return kept;
}

function reduced(solid: Solid, triangles: number): Solid {
  if (solid.indices.length / 3 <= triangles) return solid;
  const looks = new Float32Array(solid.matters.length * 5);
  for (let i = 0; i < solid.matters.length; i++) {
    looks.set(solid.normals.slice(i * 3, i * 3 + 3), i * 5);
    looks.set(solid.uvs.slice(i * 2, i * 2 + 2), i * 5 + 3);
  }
  const { indices } = fewer({ ...solid, looks }, triangles);
  return compact({ ...solid, indices: [...indices] });
}

/** One leaf in so many, and larger, so that the crown stays as full: each is a square of its own. */
function thinned(leaves: Solid, keep: number, growth: number): Solid {
  const chosen: number[] = [];
  const grown = { ...leaves, positions: [...leaves.positions] };
  for (let leaf = 0, next = 0; leaf * 6 < leaves.indices.length; leaf++) {
    if (leaf < next) continue;
    next += 1 / keep;
    const corners = leaves.indices.slice(leaf * 6, leaf * 6 + 6);
    chosen.push(...corners);
    const own = [...new Set(corners)];
    for (let c = 0; c < 3; c++) {
      const middle = own.reduce((sum, i) => sum + (leaves.positions[i * 3 + c] as number), 0) / own.length;
      for (const i of own)
        grown.positions[i * 3 + c] = middle + ((leaves.positions[i * 3 + c] as number) - middle) * growth;
    }
  }
  return compact({ ...grown, indices: chosen });
}

function moved(solid: Solid, { at = [0, 0, 0], turn = [0, 0, 0], size = 1 }: Omit<Piece, 'shape'>): Solid {
  const [a, b, c] = turn.map((degrees) => (degrees * Math.PI) / 180) as [number, number, number];
  const sizes = typeof size === 'number' ? [size, size, size] : size;
  const spin = ([x, y, z]: number[]): number[] => {
    // Around X, then Z, then Y: leaning first, facing last.
    let [px, py, pz] = [x as number, y as number, z as number];
    [py, pz] = [py * Math.cos(a) - pz * Math.sin(a), py * Math.sin(a) + pz * Math.cos(a)];
    [px, py] = [px * Math.cos(c) - py * Math.sin(c), px * Math.sin(c) + py * Math.cos(c)];
    return [px * Math.cos(b) + pz * Math.sin(b), py, -px * Math.sin(b) + pz * Math.cos(b)];
  };
  const out = { ...solid, positions: [] as number[], normals: [] as number[] };
  for (let i = 0; i < solid.matters.length; i++) {
    const p = solid.positions.slice(i * 3, i * 3 + 3).map((value, k) => value * (sizes[k] as number));
    const n = solid.normals.slice(i * 3, i * 3 + 3).map((value, k) => value / (sizes[k] as number));
    const length = Math.hypot(...n) || 1;
    out.positions.push(...spin(p).map((value, k) => value + (at[k] as number)));
    out.normals.push(...spin(n.map((value) => value / length)));
  }
  const isMirrored = sizes.filter((value) => value < 0).length % 2 === 1;
  if (isMirrored) out.indices = solid.indices.map((_, i, all) => all[i - (i % 3) + (2 - (i % 3))] as number);
  return out;
}

/** Shapes no pack has: a profile turned around, which makes boxes, posts, barrels and sacks. */
function turned(
  matter: Matter,
  sides: number,
  profile: ReadonlyArray<readonly [radius: number, height: number]>,
  tiling: readonly [around: number, up: number, from?: number],
): Solid {
  const solid = nothing();
  const [around, up, from = 0] = tiling;
  let along = 0;
  for (let ring = 0; ring + 1 < profile.length; ring++) {
    const [[r0, h0], [r1, h1]] = [profile[ring], profile[ring + 1]] as [[number, number], [number, number]];
    const length = Math.hypot(r1 - r0, h1 - h0);
    const slope = [(h1 - h0) / length, (r0 - r1) / length] as const;
    for (let side = 0; side < sides; side++) {
      const start = solid.matters.length;
      for (const [r, h, v] of [
        [r0, h0, along],
        [r1, h1, along + length],
      ] as const)
        for (const edge of [side, side + 1]) {
          const angle = ((edge + 0.5) / sides) * Math.PI * 2;
          // Few sides are the sides of a box, and many are a curve.
          const facing = sides < 6 ? ((side + 1) / sides) * Math.PI * 2 : angle;
          solid.positions.push(Math.sin(angle) * r, h, Math.cos(angle) * r);
          solid.normals.push(Math.sin(facing) * slope[0], slope[1], Math.cos(facing) * slope[0]);
          solid.uvs.push((edge / sides) * around, from + v * up);
          solid.matters.push(MATTERS.indexOf(matter));
        }
      solid.indices.push(start, start + 1, start + 2, start + 1, start + 3, start + 2);
    }
    along += length;
  }
  return compact({
    ...solid,
    indices: solid.indices.filter((_, i, all) => {
      const [a, b, c] = [0, 1, 2].map((k) => {
        const corner = all[i - (i % 3) + k] as number;
        return solid.positions.slice(corner * 3, corner * 3 + 3).join();
      });
      return a !== b && b !== c && a !== c;
    }),
  });
}

/** Leaves look outwards from the middle of the crown, so that it is lit as one round thing. */
function rounded(tree: Solid): Solid {
  const isLeaf = tree.matters.map((matter) => ['leaves', 'needles'].includes(MATTERS[matter] as Matter));
  const middle = [0, 0, 0];
  const count = isLeaf.filter(Boolean).length;
  for (const [i, leaf] of isLeaf.entries())
    if (leaf)
      for (let c = 0; c < 3; c++)
        middle[c] = (middle[c] as number) + (tree.positions[i * 3 + c] as number) / count;
  const normals = [...tree.normals];
  for (const [i, leaf] of isLeaf.entries()) {
    if (!leaf) continue;
    const out = middle.map((value, c) => (tree.positions[i * 3 + c] as number) - value) as [
      number,
      number,
      number,
    ];
    // A pine is a cone: every branch of it sees the sky, down to the last one.
    if (MATTERS[tree.matters[i] as number] === 'needles') out[1] = Math.hypot(out[0], out[2]) * 0.9 + 0.1;
    else out[1] += 0.5;
    const length = Math.hypot(...out) || 1;
    for (let c = 0; c < 3; c++) normals[i * 3 + c] = (out[c] as number) / length;
  }
  return { ...tree, normals };
}

async function make(build: Build): Promise<Solid> {
  const all = nothing();
  for (const { shape, ...place } of build) {
    if (shape.kind === 'turned') {
      add(all, moved(turned(shape.matter, shape.sides, shape.profile, shape.tiling), place));
      continue;
    }
    let solid = await solidOf(shape.name);
    if (shape.keep) solid = only(solid, shape.keep);
    if (shape.leaves) {
      const { keep, growth } = shape.leaves;
      const isLeaf = (matter: Matter) => matter === 'leaves';
      const crown = thinned(only(solid, isLeaf), keep, growth);
      solid = reduced(
        only(solid, (matter) => !isLeaf(matter)),
        shape.triangles ?? 400,
      );
      add(solid, crown);
    } else if (shape.triangles) solid = reduced(solid, shape.triangles);
    add(all, moved(solid, place));
  }
  return all;
}

// ------------------------------------------------------------------------------------------- the picture

/** Matters without a picture in the packs, painted here: red, green and blue of a point of the square. */
const PAINTED: Partial<Record<Matter, (u: number, v: number) => [number, number, number]>> = {
  // A weave, with the folds of something heavy.
  cloth: (u, v) => {
    const thread = ((Math.floor(u * 128) + Math.floor(v * 128)) % 2) * 6;
    const fold = Math.sin(u * Math.PI * 8 + Math.sin(v * 5) * 0.8) * 14;
    return [196 + fold + thread, 178 + fold + thread, 142 + fold + thread];
  },
  // Lit from inside, and brighter at the bottom, where the lamp is.
  glass: (_, v) => [255, 176 + v * 50, 84 + v * 60],
  dark: () => [26, 22, 20],
};

/** How much of the red, green and blue of a picture stays, to bring the two packs to the same afternoon. */
const TONES: Partial<Record<Matter, [number, number, number]>> = {
  leaves: [0.72, 0.98, 0.9],
  needles: [1.05, 1.15, 1.7],
  tiles: [0.86, 0.84, 0.88],
};

function paintMatters(): Uint8Array {
  const strip = Buffer.alloc(MATTER_SIZE * MATTER_SIZE * 4 * MATTERS.length);
  MATTERS.forEach((matter, layer) => {
    const start = layer * MATTER_SIZE * MATTER_SIZE * 4;
    const source = PICTURES[matter];
    if (source) {
      const tone = [...(TONES[matter] ?? [1, 1, 1]), 1];
      const pixels = source[0].pixels(source[1], MATTER_SIZE, MATTER_SIZE, 'rgba');
      strip.set(
        pixels.map((byte, i) => Math.min(255, byte * (tone[i % 4] as number))),
        start,
      );
      return;
    }
    const paint = PAINTED[matter];
    if (!paint) throw new Error(`nothing to paint ${matter} with`);
    for (let i = 0; i < MATTER_SIZE * MATTER_SIZE; i++) {
      const color = paint((i % MATTER_SIZE) / MATTER_SIZE, Math.floor(i / MATTER_SIZE) / MATTER_SIZE);
      strip.set([...color.map((value) => Math.min(255, Math.max(0, Math.round(value)))), 255], start + i * 4);
    }
  });
  return run(
    'ffmpeg',
    [
      ...['-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba'],
      ...['-s', `${MATTER_SIZE}x${MATTER_SIZE * MATTERS.length}`, '-i', '-'],
      ...['-c:v', 'libwebp', '-quality', '82', '-compression_level', '6', '-f', 'image2pipe', '-'],
    ],
    strip,
  );
}

// ------------------------------------------------------------------------------------------- the file

await MeshoptSimplifier.ready;

const document = new Document();
const buffer = document.createBuffer();
const scene = document.createScene();
const accessor = (type: 'SCALAR' | 'VEC2' | 'VEC3', array: TypedArray, normalized = false) =>
  document.createAccessor().setType(type).setArray(array).setNormalized(normalized).setBuffer(buffer);
for (const [name, build] of Object.entries(MODELS)) {
  // The map says how much each model grows, from when they were made for a smaller world.
  const scales = worldMap.objects.filter(({ model }) => model === name).map(({ scale }) => scale);
  const isFurniture = FURNITURE.some((one) => one === name);
  if (scales.length === 0 && !isFurniture) throw new Error(`the map has no ${name}`);
  const growth = isFurniture ? 1 : Math.max(...scales);
  const whole = await make(build);
  const solid = moved(name.startsWith('tree_') ? rounded(whole) : whole, { size: 1 / growth });
  console.log(`${name}: ${solid.indices.length / 3} triangles`);
  const primitive = document
    .createPrimitive()
    .setAttribute('POSITION', accessor('VEC3', new Float32Array(solid.positions)))
    .setAttribute('NORMAL', accessor('VEC3', new Float32Array(solid.normals)))
    .setAttribute('TEXCOORD_0', accessor('VEC2', new Float32Array(solid.uvs)))
    .setAttribute('_MATTER', accessor('SCALAR', new Uint8Array(solid.matters)))
    .setIndices(
      accessor(
        'SCALAR',
        solid.matters.length > 65535 ? new Uint32Array(solid.indices) : new Uint16Array(solid.indices),
      ),
    );
  scene.addChild(document.createNode(name).setMesh(document.createMesh(name).addPrimitive(primitive)));
}
// Only now: whatever fails before this leaves the art as it was.
const bytes = await new NodeIO().writeBinary(document);
const picture = paintMatters();
writeFileSync('apps/client/src/assets/models/scenery.glb', bytes);
writeFileSync('apps/client/src/assets/textures/scenery.webp', picture);
