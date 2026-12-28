import { readFileSync } from 'node:fs';
import { type Document, NodeIO } from '@gltf-transform/core';
import { items } from '@rpg/content';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  appearanceOf,
  BODIES,
  type Body,
  DYES,
  dressFor,
  FALL_SPEED,
  HAIR,
  LIMIT,
  MOTIONS,
  OUTFITS,
  PICTURE,
  partNames,
  TINT,
  worn,
} from '../src/render/people.ts';

const asset = (path: string) => new URL(`../src/assets/${path}`, import.meta.url);
const files = new Map<string, Document>();

beforeAll(async () => {
  for (const name of [...BODIES, 'moves'])
    files.set(name, await new NodeIO().readBinary(readFileSync(asset(`models/${name}.glb`))));
});

function root(name: string) {
  const file = files.get(name);
  if (!file) throw new Error(`no file called ${name}`);
  return file.getRoot();
}

function partOf(body: Body, name: string) {
  const primitives = root(body)
    .listMeshes()
    .find((mesh) => mesh.getName() === name)
    ?.listPrimitives();
  const [primitive] = primitives ?? [];
  // One material and one mesh for each part, or a person would cost more than one drawing.
  expect([body, name, primitives?.length]).toEqual([body, name, 1]);
  return primitive as NonNullable<typeof primitive>;
}

const trianglesOf = (body: Body, name: string) => (partOf(body, name).getIndices()?.getCount() ?? 0) / 3;

describe('the parts of a person', () => {
  it.each(BODIES)('make a dressed %s body of up to 6 thousand triangles, however it is combined', (body) => {
    const heads = [partNames.hood, ...HAIR.map(partNames.hair)].map((name) => trianglesOf(body, name));
    const clothes = OUTFITS.map((outfit) => trianglesOf(body, partNames.outfit(outfit)));
    for (const triangles of [...heads, ...clothes]) expect(triangles).toBeGreaterThan(200);
    for (const head of heads)
      for (const outfit of clothes)
        expect(trianglesOf(body, partNames.head) + head + outfit).toBeLessThanOrEqual(LIMIT);
  });

  it.each(BODIES)(
    'of a %s body can be sewn together: same attributes, same skeleton, one picture',
    (body) => {
      const names = root(body)
        .listMeshes()
        .map((mesh) => mesh.getName());
      const attributes = names.map((name) => {
        const part = partOf(body, name);
        return part.listSemantics().map((semantic) => {
          const values = part.getAttribute(semantic);
          return [semantic, values?.getType(), values?.getComponentType()];
        });
      });
      for (const found of attributes) expect(found).toEqual(attributes[0]);
      expect(root(body).listSkins()).toHaveLength(1);
      expect(root(body).listTextures()).toHaveLength(0);
    },
  );

  it.each(BODIES)(
    'of a %s body know what is skin and what is hair, to take the colour of each person',
    (body) => {
      const tintsOf = (name: string) => new Set(partOf(body, name).getAttribute('_TINT')?.getArray());
      for (const hair of HAIR) expect(tintsOf(partNames.hair(hair))).toEqual(new Set([TINT.hair]));
      expect(tintsOf(partNames.head)).toContain(TINT.skin);
      expect(tintsOf(partNames.hood)).toEqual(new Set([TINT.none]));
    },
  );

  it.each(BODIES)('of a %s body fit: no scalp shows over the shortest hair', (body) => {
    const topOf = (name: string) => partOf(body, name).getAttribute('POSITION')?.getMax([])[1] ?? 0;
    expect(topOf(partNames.hair('cropped'))).toBeGreaterThan(topOf(partNames.head));
  });

  it('take their colours from inside the picture', () => {
    const picture = readFileSync(asset('textures/people.webp'));
    expect(picture.toString('latin1', 12, 16)).toBe('VP8 ');
    expect([picture.readUInt16LE(26), picture.readUInt16LE(28)]).toEqual([PICTURE.width, PICTURE.height]);
    for (const { x, y, size } of Object.values(DYES).flat()) {
      expect(x + size).toBeLessThanOrEqual(PICTURE.width);
      expect(y + size).toBeLessThanOrEqual(PICTURE.height);
    }
  });
});

describe('what one wears', () => {
  const looks = { ...appearanceOf('someone'), dye: 1 };
  const modelOf = (item: string) => items[item]?.model;
  /** The armour of a knight is not in the free pack; the owner has yet to buy the one that has it. */
  const AWAITING_ART = ['copper', 'iron', 'tidesteel'].flatMap((metal) => [
    `${metal}_cuirass`,
    `${metal}_helm`,
  ]);

  it('shows, for everything that goes on the head or the body, but the metal the pack does not have', () => {
    const unseen = Object.entries(items).filter(([item, { slot, model }]) => {
      if (slot !== 'head' && slot !== 'body') return false;
      const { shape = '', dye = -1 } = worn(model) ?? {};
      const outfit = slot === 'head' ? 'ranger' : OUTFITS.find((name) => name === shape);
      const isThere = outfit && DYES[outfit][dye] && (slot === 'body' || shape === partNames.hood);
      return !isThere || model !== modelOf(item);
    });
    expect(unseen.map(([item]) => item).sort()).toEqual(AWAITING_ART);
  });

  it('is the common clothes, in the colour of each one, until something else goes over them', () => {
    const common = { outfit: 'peasant', dye: 1, hood: null };
    expect(dressFor(looks, { head: null, body: null }, modelOf)).toEqual(common);
    expect(dressFor(looks, { head: 'iron_helm', body: 'iron_cuirass' }, modelOf)).toEqual(common);
    expect(dressFor(looks, { head: 'gone', body: 'gone' }, modelOf)).toEqual(common);
    expect(dressFor(looks, { head: 'keeper_hood', body: null }, modelOf)).toEqual({ ...common, hood: 1 });
    expect(dressFor(looks, { head: 'wool_cap', body: 'padded_vest' }, modelOf)).toEqual({
      outfit: 'ranger',
      dye: 2,
      hood: 2,
    });
    // What is for one place says nothing in the other.
    expect(dressFor(looks, { head: 'padded_vest', body: 'wool_cap' }, modelOf)).toEqual(common);
  });
});

describe('the motions', () => {
  it('are all there, and move bones that both bodies have', () => {
    const animations = root('moves').listAnimations();
    expect(animations.map((animation) => animation.getName()).sort()).toEqual(
      [...new Set(Object.values(MOTIONS))].sort(),
    );
    for (const body of BODIES) {
      const bones = new Set(
        root(body)
          .listSkins()[0]
          ?.listJoints()
          .map((joint) => joint.getName()),
      );
      for (const animation of animations)
        for (const channel of animation.listChannels())
          expect(bones).toContain(channel.getTargetNode()?.getName());
    }
  });
});

describe('a fall', () => {
  it('is over before whoever fell wakes up in town, a tick later', () => {
    const fall = root('moves')
      .listAnimations()
      .find((animation) => animation.getName() === MOTIONS.die);
    const hips = fall?.listChannels().find((channel) => channel.getTargetPath() === 'translation');
    const [times, places] = [hips?.getSampler()?.getInput(), hips?.getSampler()?.getOutput()];
    const at = [...(times?.getArray() ?? [])].findIndex((time) => time >= 0.45 * FALL_SPEED);
    const placeOf = (i: number) => (places?.getElement(i, [] as number[]) ?? []).map(Math.abs);
    // The bones have their own idea of what is up: it is where the hips of someone standing are.
    const up = placeOf(0).indexOf(Math.max(...placeOf(0)));
    const heightOf = (i: number) => placeOf(i)[up] ?? 0;
    expect(at).toBeGreaterThan(0);
    expect(heightOf(at)).toBeLessThan(heightOf(0) * 0.4);
  });
});

describe('the looks of someone who never chose them', () => {
  const crowd = Array.from(
    { length: 600 },
    (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
  );

  it('are always the same', () => {
    for (const id of crowd) expect(appearanceOf(id)).toEqual(appearanceOf(id));
    expect(appearanceOf('7a1c6f0e-6f3e-4f0a-9f3e-2b8f5f1f0a11')).toMatchInlineSnapshot(`
      {
        "body": "male",
        "dye": 0,
        "hair": "parted",
        "hairColor": 9059614,
        "skin": 15780008,
      }
    `);
  });

  it('spread over every option, even between ids that are almost the same', () => {
    const looks = crowd.map(appearanceOf);
    const seen = <T>(of: (look: (typeof looks)[number]) => T) => {
      const counts = new Map<T, number>();
      for (const look of looks) counts.set(of(look), (counts.get(of(look)) ?? 0) + 1);
      return counts;
    };
    const parts = [
      { counts: seen(({ body }) => body), options: 2 },
      { counts: seen(({ hair }) => hair), options: HAIR.length },
      { counts: seen(({ skin }) => skin), options: 6 },
      { counts: seen(({ hairColor }) => hairColor), options: 6 },
      { counts: seen(({ dye }) => dye), options: 3 },
    ];
    for (const { counts, options } of parts) {
      expect(counts.size).toBe(options);
      for (const count of counts.values()) expect(count).toBeGreaterThan(crowd.length / options / 3);
    }
  });
});
