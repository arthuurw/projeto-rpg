/**
 * People, from the packs by Quaternius in the `art-packs` release (see `pack.ts`). Needs `ffmpeg` and `unzip`.
 *
 * A person is a head, hair or a hood, and clothes, each with its share of the triangles a dressed body may
 * have. All of them take their colour from one picture, so that the game can sew them into a single mesh.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type Accessor,
  Document,
  type Node as ModelNode,
  type mat4,
  NodeIO,
  type Primitive,
  type TypedArray,
  type vec3,
} from '@gltf-transform/core';
import { dedup, mergeDocuments, prune, resample, unpartition } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import {
  BODIES,
  type Body,
  DYES,
  type Hair,
  LIMIT,
  MOTIONS,
  OUTFITS,
  type Outfit,
  PICTURE,
  partNames,
  TINT,
  TINTED_LIGHT,
} from '../../apps/client/src/render/people.ts';
import { Pack, run } from './pack.ts';

const packs = process.argv[2] as string;
const models = 'apps/client/src/assets/models';
const textures = 'apps/client/src/assets/textures';

const base = new Pack(
  packs,
  'Universal.Base.Characters.Standard.zip',
  'fdbf1804c90dfc1e',
  'Universal Base Characters[Standard]',
);
const wardrobe = new Pack(
  packs,
  'Modular.Character.Outfits.-.Fantasy.Standard.zip',
  'd7d1196601ddeade',
  'Modular Character Outfits - Fantasy[Standard]',
);
const library = new Pack(
  packs,
  'Universal.Animation.Library.Standard.zip',
  'cc73fc4e495b8295',
  'Universal Animation Library[Standard]/Unreal-Godot',
);
const library2 = new Pack(
  packs,
  'Universal.Animation.Library.2.Standard.zip',
  '4008ea208a604773',
  'Universal Animation Library 2[Standard]/Unreal-Godot',
);

const CHARACTERS = 'Base Characters/Godot - UE';
const HAIRSTYLES = 'Hairstyles/Rigged to Head Bone/glTF (Godot -Unreal)';
/** The clothes that match the bodies; the newer ones in the pack are for bodies it does not bring. */
const CLOTHES = 'Legacy/Exports/glTF (Godot-Unreal)/Outfits';

/** Triangles each part may keep; a hood takes the place of the hair. */
const SHARE = { head: 1250, hair: 950, hood: 950, outfit: 3800 };
/** How the share of the clothes is split among their meshes; left together, buttons would win over boots. */
const SPLIT: Record<Outfit, Array<[meshes: RegExp, triangles: number, crumb?: number]>> = {
  peasant: [[/./, SHARE.outfit]],
  ranger: [
    [/Pauldron/, 160],
    [/Arms$/, 750],
    [/Bracer/, 520],
    [/Body$/, 750],
    [/Belt/, 250],
    [/Legs/, 300],
    // Without the straps, whose edges would leave nothing for the boots under them.
    [/Feet/, 1070, 0.24],
  ],
};
/** Loose bits smaller than this, in metres, are studs and pins nobody sees from where the game is watched. */
const CRUMB = 0.062;

// ------------------------------------------------------------------------------------------- the picture

interface Cell {
  x: number;
  y: number;
  size: number;
  paint: (size: number) => Buffer;
}

const cell = (x: number, y: number, size: number, paint: Cell['paint']): Cell => ({ x, y, size, paint });
/** By material of the packs, where in the picture its colours go. */
const CELLS: Record<string, Cell> = {
  MI_Peasant: worn('peasant', 0),
  MI_Ranger: worn('ranger', 0),
  MI_Superhero_Male: cell(0, 1024, 1024, plain(base, 'Base Characters/Textures/T_Superhero_Male_Ligh.png')),
  MI_Superhero_Female: cell(
    1024,
    1024,
    1024,
    plain(base, 'Base Characters/Textures/T_Superhero_Female_Light_BaseColor.png'),
  ),
  MI_Regular_Male: cell(0, 2048, 512, plain(wardrobe, 'Textures/Base/T_Regular_Male_Dark_BaseColor.png')),
  MI_Regular_Female: cell(
    512,
    2048,
    512,
    plain(wardrobe, 'Textures/Base/T_Regular_Female_Dark_BaseColor.png'),
  ),
  MI_Hair_1: cell(1024, 2048, 512, plain(base, 'Hairstyles/Textures/T_Hair_1_BaseColor.png')),
  MI_Hair_2: cell(1536, 2048, 512, plain(base, 'Hairstyles/Textures/T_Hair_2_BaseColor.png')),
  MI_Eyes: cell(0, 2560, 256, (size) => base.pixels('Base Characters/Textures/T_Eye_Brown.png', size)),
};
const tintOf = (material: string) =>
  /Superhero|Regular/.test(material) ? TINT.skin : /Hair/.test(material) ? TINT.hair : TINT.none;

/** The packs count on more light than the game has. */
const CLOTH_LIGHT = 1.8;

const toLinear = (byte: number) => (byte / 255) ** 2.2;
const toByte = (linear: number) => Math.round(Math.min(1, Math.max(0, linear)) ** (1 / 2.2) * 255);

/** Skin and hair, brought to the same light: the game gives each person a colour over it. */
function plain(pack: Pack, path: string): Cell['paint'] {
  return (size) => {
    const pixels = pack.pixels(path, size);
    const mean = [0, 0, 0];
    for (let i = 0; i < pixels.length; i++)
      mean[i % 3] = (mean[i % 3] as number) + (toLinear(pixels[i] as number) * 3) / pixels.length;
    return pixels.map((byte, i) =>
      toByte((toLinear(byte) * TINTED_LIGHT) / (mean[i % 3] as number)),
    ) as Buffer;
  };
}

/** Clothes, with the shade of their folds painted in, since the game lights them without relief maps. */
function worn(name: Outfit, dye: number): Cell {
  const { x, y, size } = DYES[name][dye] as (typeof DYES)[Outfit][number];
  const outfit = { peasant: 'Peasant', ranger: 'Ranger' }[name];
  return cell(x, y, size, () => {
    const color = wardrobe.pixels(
      `Textures/${outfit}/T_${outfit}${dye ? `_${dye + 1}` : ''}_BaseColor.png`,
      size,
    );
    const shade = wardrobe.pixels(`Textures/${outfit}/T_${outfit}_ORM.png`, size);
    return color.map((byte, i) =>
      toByte(toLinear(byte) * CLOTH_LIGHT * ((shade[i - (i % 3)] as number) / 255) ** 0.7),
    ) as Buffer;
  });
}

/** Nothing is written until all of it was made: a part that fails leaves the art as it was. */
const files: Array<{ path: string; bytes: Uint8Array }> = [];

function paintAtlas(): void {
  const picture = Buffer.alloc(PICTURE.width * PICTURE.height * 3);
  for (const { x, y, size, paint } of [
    ...Object.values(CELLS),
    ...OUTFITS.flatMap((name) => [worn(name, 1), worn(name, 2)]),
  ]) {
    const pixels = paint(size);
    for (let row = 0; row < size; row++)
      pixels.copy(picture, ((y + row) * PICTURE.width + x) * 3, row * size * 3, (row + 1) * size * 3);
  }
  const bytes = run(
    'ffmpeg',
    [
      ...['-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24'],
      ...['-s', `${PICTURE.width}x${PICTURE.height}`, '-i', '-'],
      ...['-c:v', 'libwebp', '-quality', '82', '-compression_level', '6', '-f', 'image2pipe', '-'],
    ],
    picture,
  );
  files.push({ path: join(textures, 'people.webp'), bytes });
}

// ------------------------------------------------------------------------------------------- the parts

/** The bones of a body as they are when nobody poses them. */
interface Rig {
  names: string[];
  parents: number[];
  local: Array<{ t: vec3; r: [number, number, number, number]; s: vec3 }>;
  inverse: mat4[];
}

interface Part {
  positions: number[];
  normals: number[];
  uvs: number[];
  joints: number[];
  weights: number[];
  tints: number[];
  indices: number[];
}
const nothing = (): Part => ({
  positions: [],
  normals: [],
  uvs: [],
  joints: [],
  weights: [],
  tints: [],
  indices: [],
});

/** Bones that would only move the fingers one by one: they close together, and each bone costs in every frame. */
function standIn(name: string): string {
  return name
    .replace(/^(index|ring|pinky)_/, 'middle_')
    .replace(/_0(\d)_leaf_/, (_, n) => `_0${Number(n) - 1}_`)
    .replace('ball_leaf', 'ball');
}

function rigOf(document: Document): Rig {
  const skin = document.getRoot().listSkins()[0];
  const matrices = skin?.getInverseBindMatrices();
  if (!skin || !matrices) throw new Error('nothing to hang from');
  const joints = skin.listJoints();
  return {
    names: joints.map((joint) => joint.getName()),
    parents: joints.map((joint) => joints.indexOf(joint.getParentNode() as ModelNode)),
    local: joints.map((joint) => ({
      t: joint.getTranslation(),
      r: joint.getRotation(),
      s: joint.getScale(),
    })),
    inverse: joints.map((_, i) => elementOf(matrices, i) as unknown as mat4),
  };
}

function multiply(a: ArrayLike<number>, b: ArrayLike<number>): mat4 {
  return Array.from({ length: 16 }, (_, i) =>
    [0, 1, 2, 3].reduce(
      (sum, k) => sum + (a[(i % 4) + k * 4] as number) * (b[k + (i - (i % 4))] as number),
      0,
    ),
  ) as unknown as mat4;
}

/** Of a matrix that only turns, moves and scales the same on every side. */
function invert(m: ArrayLike<number>): mat4 {
  const at = (i: number) => m[i] as number;
  const scale = at(0) ** 2 + at(1) ** 2 + at(2) ** 2;
  const turn = [0, 1, 2].map((r) => [0, 1, 2].map((c) => at(r * 4 + c) / scale));
  const out = new Array(16).fill(0);
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) out[c * 4 + r] = turn[r]?.[c];
  for (let r = 0; r < 3; r++)
    out[12 + r] = -[0, 1, 2].reduce((sum, c) => sum + (out[c * 4 + r] as number) * at(12 + c), 0);
  out[15] = 1;
  return out as unknown as mat4;
}

const apply = (m: ArrayLike<number>, [x, y, z]: number[], w: 0 | 1) =>
  [0, 1, 2].map(
    (r) =>
      (m[r] as number) * (x as number) +
      (m[4 + r] as number) * (y as number) +
      (m[8 + r] as number) * (z as number) +
      (m[12 + r] as number) * w,
  );

/**
 * Adds to `part` the meshes of a model whose name matches, moved from the bones it was made for to those of
 * `rig`. `keep` says, by how much of a corner hangs from the head and the neck, whether its triangle stays.
 */
function take(part: Part, document: Document, rig: Rig, mesh: RegExp, keep = (_head: number) => true): Part {
  const from = rigOf(document);
  const moves = from.names.map((name, i) => {
    const own = rig.names.indexOf(name);
    if (own < 0) throw new Error(`no bone called ${name}`);
    const matrix = multiply(invert(rig.inverse[own] as mat4), from.inverse[i] as mat4);
    return { to: rig.names.indexOf(standIn(name)), matrix };
  });
  const onHead = from.names.map((name) => name === 'Head' || name === 'neck_01');
  for (const node of document.getRoot().listNodes()) {
    if (!node.getMesh() || !mesh.test(node.getName())) continue;
    for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
      const material = primitive.getMaterial()?.getName() ?? '';
      const place = CELLS[material];
      if (!place) throw new Error(`${node.getName()}: no place in the picture for ${material}`);
      const [position, normal, uv, joint, weight] = [
        attributeOf(primitive, 'POSITION'),
        attributeOf(primitive, 'NORMAL'),
        attributeOf(primitive, 'TEXCOORD_0'),
        attributeOf(primitive, 'JOINTS_0'),
        attributeOf(primitive, 'WEIGHTS_0'),
      ];
      const start = part.tints.length;
      const heads: number[] = [];
      for (let i = 0; i < position.getCount(); i++) {
        const p = [0, 0, 0];
        const n = [0, 0, 0];
        let head = 0;
        const bones = elementOf(joint, i);
        const shares = elementOf(weight, i);
        for (const [k, share] of shares.entries()) {
          const bone = bones[k] as number;
          const move = moves[bone];
          if (share === 0 || !move) continue;
          if (onHead[bone]) head += share;
          const [at, to] = [
            apply(move.matrix, elementOf(position, i), 1),
            apply(move.matrix, elementOf(normal, i), 0),
          ];
          for (let c = 0; c < 3; c++) {
            p[c] = (p[c] as number) + share * (at[c] as number);
            n[c] = (n[c] as number) + share * (to[c] as number);
          }
          bones[k] = move.to;
        }
        heads.push(head);
        const length = Math.hypot(...n) || 1;
        const [u, v] = elementOf(uv, i).map((value) => Math.min(0.998, Math.max(0.002, value)));
        part.positions.push(...p);
        part.normals.push(...n.map((value) => value / length));
        part.uvs.push(
          (place.x + (u as number) * place.size) / PICTURE.width,
          (place.y + (v as number) * place.size) / PICTURE.height,
        );
        part.joints.push(...bones.map((bone, k) => (shares[k] ? bone : 0)));
        part.weights.push(...shares);
        part.tints.push(tintOf(material));
      }
      const index = primitive.getIndices()?.getArray() ?? [];
      for (let i = 0; i < index.length; i += 3) {
        const corners = [index[i], index[i + 1], index[i + 2]] as [number, number, number];
        if (corners.every((corner) => keep(heads[corner] as number)))
          part.indices.push(...corners.map((corner) => corner + start));
      }
    }
  }
  if (part.indices.length === 0) throw new Error(`nothing called ${mesh}`);
  return part;
}

const elementOf = (accessor: Accessor, i: number) => accessor.getElement(i, [] as number[]);

function attributeOf(primitive: Primitive, name: string): Accessor {
  const attribute = primitive.getAttribute(name);
  if (!attribute) throw new Error(`a mesh without ${name}`);
  return attribute;
}

/** Without the loose bits too small to be seen. */
function sweep(part: Part, crumb = CRUMB): Part {
  const ids = new Map<string, number>();
  const corner = part.tints.map((_, i) => {
    const at = part.positions
      .slice(i * 3, i * 3 + 3)
      .map((value) => value.toFixed(5))
      .join();
    const id = ids.get(at) ?? ids.size;
    ids.set(at, id);
    return id;
  });
  const parent = [...ids.values()];
  const find = (id: number): number => {
    let at = id;
    while (parent[at] !== at) at = parent[at] as number;
    return at;
  };
  const triangles = Array.from({ length: part.indices.length / 3 }, (_, i) =>
    part.indices.slice(i * 3, i * 3 + 3),
  );
  for (const triangle of triangles) {
    const [a, b, c] = triangle.map((i) => find(corner[i] as number)) as [number, number, number];
    parent[a] = c;
    parent[b] = c;
  }
  const bounds = new Map<number, { low: number[]; high: number[] }>();
  for (const i of part.indices) {
    const at = part.positions.slice(i * 3, i * 3 + 3);
    const bit = find(corner[i] as number);
    const { low, high } = bounds.get(bit) ?? { low: at, high: at };
    bounds.set(bit, {
      low: low.map((value, c) => Math.min(value, at[c] as number)),
      high: high.map((value, c) => Math.max(value, at[c] as number)),
    });
  }
  const sizeOf = (i: number) => {
    const { low, high } = bounds.get(find(corner[i] as number)) as { low: number[]; high: number[] };
    return Math.hypot(...high.map((value, c) => value - (low[c] as number)));
  };
  return { ...part, indices: triangles.filter(([i]) => sizeOf(i as number) > crumb).flat() };
}

function joined(parts: Part[]): Part {
  const all = nothing();
  for (const part of parts) {
    const start = all.tints.length;
    for (const key of ['positions', 'normals', 'uvs', 'joints', 'weights', 'tints'] as const)
      for (const value of part[key]) all[key].push(value);
    for (const index of part.indices) all.indices.push(index + start);
  }
  return all;
}

/** Fewer triangles, choosing the corners that change the shape the least, and no corner left without one. */
function reduce(name: string, part: Part, triangles: number): Part {
  const count = part.tints.length;
  const looks = new Float32Array(count * 5);
  for (let i = 0; i < count; i++) {
    looks.set(part.normals.slice(i * 3, i * 3 + 3), i * 5);
    looks.set(part.uvs.slice(i * 2, i * 2 + 2), i * 5 + 3);
  }
  const [indices, error] = MeshoptSimplifier.simplifyWithAttributes(
    new Uint32Array(part.indices),
    new Float32Array(part.positions),
    3,
    looks,
    5,
    [0.2, 0.2, 0.2, 1, 1],
    null,
    Math.min(triangles * 3, part.indices.length),
    1,
    ['Permissive'],
  );
  console.log(
    `${name}: ${part.indices.length / 3} -> ${indices.length / 3} triangles, off by ${error.toFixed(4)}`,
  );
  if (indices.length / 3 > triangles) throw new Error(`${name} does not come down to ${triangles} triangles`);
  const kept = nothing();
  const seen = new Map<number, number>();
  for (const old of indices) {
    let now = seen.get(old);
    if (now === undefined) {
      now = seen.size;
      seen.set(old, now);
      kept.positions.push(...part.positions.slice(old * 3, old * 3 + 3));
      kept.normals.push(...part.normals.slice(old * 3, old * 3 + 3));
      kept.uvs.push(...part.uvs.slice(old * 2, old * 2 + 2));
      kept.joints.push(...part.joints.slice(old * 4, old * 4 + 4));
      kept.weights.push(...part.weights.slice(old * 4, old * 4 + 4));
      kept.tints.push(part.tints[old] as number);
    }
    kept.indices.push(now);
  }
  return kept;
}

// ------------------------------------------------------------------------------------------- the files

const SEX: Record<Body, string> = { male: 'Male', female: 'Female' };
/** The meshes of each hairstyle; beards come with the hair under them, and short hair is cut for each head. */
const stylesOf = (body: Body): Record<Hair, string[]> => {
  const short = body === 'male' ? 'Hair_Buzzed' : 'Hair_BuzzedFemale';
  return {
    parted: ['Hair_SimpleParted'],
    cropped: [short],
    long: ['Hair_Long'],
    buns: ['Hair_Buns'],
    bearded: [short, 'Hair_Beard'],
  };
};

/** All the parts on one skeleton, which the game picks from. */
function write(rig: Rig, parts: Map<string, Part>, people: Document): void {
  const buffer = people.createBuffer();
  const skin = people.createSkin();
  const root = people.createNode('body');
  people.createScene().addChild(root);
  const kept = rig.names.flatMap((name, i) => (standIn(name) === name ? i : []));
  const nodes = new Map(
    kept.map((i) => {
      const { t, r, s } = rig.local[i] as Rig['local'][number];
      return [i, people.createNode(rig.names[i]).setTranslation(t).setRotation(r).setScale(s)];
    }),
  );
  for (const [i, node] of nodes) {
    (nodes.get(rig.parents[i] as number) ?? root).addChild(node);
    skin.addJoint(node);
  }
  const place = new Map(kept.map((bone, i) => [bone, i]));
  const accessor = (
    type: 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4' | 'MAT4',
    array: TypedArray,
    normalized = false,
  ) => people.createAccessor().setType(type).setArray(array).setNormalized(normalized).setBuffer(buffer);
  const matrices = kept.flatMap((i) => [...(rig.inverse[i] as mat4)]);
  skin.setInverseBindMatrices(accessor('MAT4', new Float32Array(matrices)));
  for (const [name, part] of parts) {
    const joints = part.joints.map((bone, i) => (part.weights[i] ? (place.get(bone) as number) : 0));
    const primitive = people
      .createPrimitive()
      .setAttribute('POSITION', accessor('VEC3', new Float32Array(part.positions)))
      .setAttribute('NORMAL', accessor('VEC3', new Float32Array(part.normals)))
      .setAttribute('TEXCOORD_0', accessor('VEC2', new Float32Array(part.uvs)))
      .setAttribute('JOINTS_0', accessor('VEC4', new Uint8Array(joints)))
      .setAttribute('WEIGHTS_0', accessor('VEC4', inBytes(part.weights), true))
      .setAttribute('_TINT', accessor('SCALAR', new Uint8Array(part.tints)))
      .setIndices(accessor('SCALAR', new Uint16Array(part.indices)));
    root.addChild(
      people.createNode(name).setMesh(people.createMesh(name).addPrimitive(primitive)).setSkin(skin),
    );
  }
}

/** Shares of four bones each, as bytes that still add up to the whole. */
function inBytes(weights: number[]): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(weights.map((weight) => Math.round(weight * 255)));
  for (let i = 0; i < bytes.length; i += 4) {
    const four = bytes.subarray(i, i + 4);
    const most = four.indexOf(Math.max(...four));
    four[most] = (four[most] as number) + 255 - four.reduce((sum, value) => sum + value, 0);
  }
  return bytes;
}

async function makePeople(): Promise<void> {
  const styles = new Map<string, Document>();
  for (const name of new Set(BODIES.flatMap((body) => Object.values(stylesOf(body)).flat())))
    styles.set(name, await base.model(`${HAIRSTYLES}/${name}.gltf`));

  for (const body of BODIES) {
    // One file for each: the loader renames the bones of a second skeleton in the same one.
    const people = new Document();
    const sex = SEX[body];
    const character = await base.model(`${CHARACTERS}/Superhero_${sex}_FullBody.gltf`);
    const [peasant, ranger] = await Promise.all(
      ['Peasant', 'Ranger'].map((outfit) => wardrobe.model(`${CLOTHES}/${sex}_${outfit}.gltf`)),
    );
    if (!peasant || !ranger) throw new Error('no clothes');
    const rig = rigOf(peasant);
    const face = take(nothing(), character, rig, /^Super/i, (head) => head > 0.4);
    const parts = new Map<string, Part>([
      [partNames.head, reduce('head', take(face, character, rig, /^Eye/), SHARE.head)],
      ...OUTFITS.map((outfit): [string, Part] => [
        partNames.outfit(outfit),
        joined(
          SPLIT[outfit].map(([meshes, share, crumb]) =>
            reduce(
              `${outfit} ${meshes}`,
              sweep(take(nothing(), { peasant, ranger }[outfit], rig, meshes), crumb),
              share,
            ),
          ),
        ),
      ]),
      [partNames.hood, reduce('hood', take(nothing(), ranger, rig, /Hood/), SHARE.hood)],
    ]);
    for (const [style, meshes] of Object.entries(stylesOf(body)) as Array<[Hair, string[]]>) {
      const hair = nothing();
      for (const mesh of meshes) take(hair, styles.get(mesh) as Document, rig, /./);
      parts.set(partNames.hair(style), reduce(style, hair, SHARE.hair));
    }

    write(rig, parts, people);
    files.push({ path: join(models, `${body}.glb`), bytes: await new NodeIO().writeBinary(people) });
  }
}

/** Only how the bones turn, and how the hips move: each body has bones of its own length. */
async function makeMotions(): Promise<void> {
  const [document, second] = [
    await library.model('UAL1_Standard.glb'),
    await library2.model('UAL2_Standard.glb'),
  ];
  // Both libraries move the same mannequin, so the motions of the second are pointed to the bones of the first.
  const bones = new Map(
    document
      .getRoot()
      .listNodes()
      .map((node) => [node.getName(), node]),
  );
  mergeDocuments(document, second);
  const wanted = new Set<string>(Object.values(MOTIONS));
  for (const animation of document.getRoot().listAnimations()) {
    const isWanted = wanted.delete(animation.getName());
    for (const channel of animation.listChannels()) {
      const name = channel.getTargetNode()?.getName() ?? '';
      const bone = standIn(name) === name ? bones.get(name) : undefined;
      const path = channel.getTargetPath();
      if (
        isWanted &&
        bone &&
        (path === 'rotation' || (path === 'translation' && bone.getName() === 'pelvis'))
      )
        channel.setTargetNode(bone);
      else channel.dispose();
    }
    for (const sampler of animation.listSamplers())
      if (!animation.listChannels().some((channel) => channel.getSampler() === sampler)) sampler.dispose();
    if (!isWanted) animation.dispose();
  }
  if (wanted.size > 0) throw new Error(`no motions called ${[...wanted]}`);
  const root = document.getRoot();
  for (const mesh of root.listMeshes()) mesh.dispose();
  for (const skin of root.listSkins()) skin.dispose();
  for (const scene of root.listScenes().slice(1)) scene.dispose();
  await document.transform(resample(), dedup(), prune({ keepLeaves: true }), unpartition());
  for (const [name, node] of bones) if (standIn(name) !== name) node.dispose();
  files.push({ path: join(models, 'moves.glb'), bytes: await new NodeIO().writeBinary(document) });
}

if (SHARE.head + Math.max(SHARE.hair, SHARE.hood) + SHARE.outfit > LIMIT)
  throw new Error('the shares of a person are more than the limit');
await MeshoptSimplifier.ready;
paintAtlas();
await makePeople();
await makeMotions();
for (const { path, bytes } of files) writeFileSync(path, bytes);
