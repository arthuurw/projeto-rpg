import { readFileSync } from 'node:fs';
import { type Document, NodeIO } from '@gltf-transform/core';
import { type MapObject, worldMap } from '@rpg/content';
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { fillHoles } from '../src/render/layers.ts';
import { FURNITURE, MATTER_SIZE, MATTERS } from '../src/render/matter.ts';
import { isSolid, nearSide, placement } from '../src/render/scenery.ts';
import { crystalGeometry } from '../src/render/workplaces.ts';

const asset = (path: string) => new URL(`../src/assets/${path}`, import.meta.url);
/** Whoever walks past is not taller than this. */
const HEAD = 1.9;
/** The rim of a barrel, or the corner of a crate that was left askew. */
const TOLERANCE = 0.15;
/** Over the heads, a roof may reach further, but not past the middle of the tile beside it. */
const EAVES = 0.8;
const CROWN = 1.3;

let file: Document;
beforeAll(async () => {
  file = await new NodeIO().readBinary(readFileSync(asset('models/scenery.glb')));
});

function meshOf(model: string) {
  const primitives = file
    .getRoot()
    .listMeshes()
    .find((mesh) => mesh.getName() === model)
    ?.listPrimitives();
  expect([model, primitives?.length]).toEqual([model, 1]);
  return primitives?.[0] as NonNullable<NonNullable<typeof primitives>[0]>;
}

/** How far it goes past each side of the ground it blocks, between two heights. */
function reachOf(object: MapObject, from: number, to: number): number {
  const place = placement(object, () => 0);
  const position = meshOf(object.model).getAttribute('POSITION');
  const point = new THREE.Vector3();
  let reach = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < (position?.getCount() ?? 0); i++) {
    point.fromArray(position?.getElement(i, []) ?? []).applyMatrix4(place);
    if (point.y < from || point.y > to) continue;
    const { x, y, size } = object;
    reach = Math.max(
      reach,
      x - 0.5 - point.x,
      point.x - (x + size[0] - 0.5),
      y - 0.5 - point.z,
      point.z - (y + size[1] - 0.5),
    );
  }
  return reach;
}

const nameOf = ({ model, x, y }: MapObject) => `${model} at ${x},${y}`;
const blocking = worldMap.objects.filter(({ size }) => size[0] > 0);

describe('the scenery', () => {
  it('has a mesh for every model of the map, and nothing else', () => {
    const wanted = [...new Set([...worldMap.objects.map(({ model }) => model), ...FURNITURE])].sort();
    const names = file.getRoot().listMeshes();
    expect(names.map((mesh) => mesh.getName()).sort()).toEqual(wanted);
  });

  it('stays inside the ground it blocks, up to the head of whoever walks past', () => {
    const trees = blocking.filter(({ model }) => /^tree_[ab]$/.test(model));
    const others = blocking.filter((object) => !trees.includes(object));
    for (const object of others) {
      const reach = reachOf(object, Number.NEGATIVE_INFINITY, HEAD);
      expect([nameOf(object), reach <= TOLERANCE, reach]).toEqual([nameOf(object), true, reach]);
    }
    // Of a tree, what is in the way is the trunk.
    for (const object of trees) expect(reachOf(object, 0, 0.4)).toBeLessThanOrEqual(TOLERANCE);
  });

  it('does not reach far over the tiles around it', () => {
    for (const object of blocking) {
      const limit = object.model.startsWith('tree_') ? CROWN : EAVES;
      const reach = reachOf(object, HEAD, Number.POSITIVE_INFINITY);
      expect([nameOf(object), reach <= limit, reach]).toEqual([nameOf(object), true, reach]);
    }
  });

  it('is about as tall as what stood there before, or it would hide whoever walks behind it', () => {
    /** In metres, of the models that these replaced. */
    const before: Record<string, number> = {
      tower: 10.95,
      chapel: 8.25,
      tavern: 7,
      home_a: 4.19,
      home_b: 5.76,
      forge: 4.12,
      market: 4.12,
      mine: 3.88,
      well: 2.16,
      tent: 2.08,
      bridge_debris: 2.55,
    };
    const large = blocking.filter(({ size }) => size[0] > 1);
    expect(new Set(large.map(({ model }) => model))).toEqual(new Set(Object.keys(before)));
    for (const object of large) {
      const top = new THREE.Vector3(0, meshOf(object.model).getAttribute('POSITION')?.getMax([])[1], 0);
      const height = top.applyMatrix4(placement(object, () => 0)).y;
      const limit = (before[object.model] ?? 0) * 1.16;
      expect([nameOf(object), height <= limit, height]).toEqual([nameOf(object), true, height]);
    }
  });

  it('leaves room for the crowd: up to 200 thousand triangles in the whole map', () => {
    const all = worldMap.objects.reduce(
      (sum, { model }) => sum + (meshOf(model).getIndices()?.getCount() ?? 0) / 3,
      0,
    );
    expect(all).toBeLessThanOrEqual(200_000);
  });

  it('is made of matters that are in the picture', () => {
    const picture = readFileSync(asset('textures/scenery.webp'));
    // With transparency, the size comes 24 bits at a time, less one.
    expect(picture.toString('latin1', 12, 16)).toBe('VP8X');
    expect([picture.readUIntLE(24, 3) + 1, picture.readUIntLE(27, 3) + 1]).toEqual([
      MATTER_SIZE,
      MATTER_SIZE * MATTERS.length,
    ]);
    for (const mesh of file.getRoot().listMeshes())
      for (const matter of meshOf(mesh.getName()).getAttribute('_MATTER')?.getArray() ?? [])
        expect(matter).toBeLessThan(MATTERS.length);
  });
});

describe('the holes of a picture', () => {
  it('take the colour of what is around them, and stay holes', () => {
    const pixels = new Uint8ClampedArray([200, 100, 50, 255, 0, 0, 0, 0, 100, 100, 150, 255, 9, 9, 9, 120]);
    fillHoles(pixels);
    expect([...pixels]).toEqual([
      200, 100, 50, 255, 150, 100, 100, 0, 100, 100, 150, 255, 150, 100, 100, 120,
    ]);
  });

  it('are left alone where there are none, or nothing else', () => {
    for (const alpha of [255, 0]) {
      const pixels = new Uint8ClampedArray([1, 2, 3, alpha, 4, 5, 6, alpha]);
      fillHoles(pixels);
      expect([...pixels]).toEqual([1, 2, 3, alpha, 4, 5, 6, alpha]);
    }
  });
});

describe('a click on a tree', () => {
  const pictures = new THREE.DataArrayTexture(
    new Uint8Array(4 * 4 * 4 * MATTERS.length).fill(255),
    4,
    4,
    MATTERS.length,
  );
  const leaves = MATTERS.indexOf('leaves');
  // One hole, in the third row and second column.
  (pictures.image.data as Uint8Array)[((leaves * 4 + 2) * 4 + 1) * 4 + 3] = 0;
  const made = (matter: number) =>
    new THREE.BufferGeometry().setAttribute(
      '_matter',
      new THREE.BufferAttribute(new Uint8Array([matter]), 1),
    );
  const face = { a: 0, b: 0, c: 0, normal: new THREE.Vector3(), materialIndex: 0 };
  const hole = new THREE.Vector2(0.3, 0.6);

  it('goes through the holes between the leaves, wherever the picture repeats', () => {
    expect(isSolid({ face, uv: hole }, made(leaves), pictures)).toBe(false);
    expect(isSolid({ face, uv: new THREE.Vector2(-1.7, 3.6) }, made(leaves), pictures)).toBe(false);
    expect(isSolid({ face, uv: new THREE.Vector2(0.6, 0.6) }, made(leaves), pictures)).toBe(true);
  });

  it('never goes through what has no holes', () => {
    expect(isSolid({ face, uv: hole }, made(MATTERS.indexOf('bark')), pictures)).toBe(true);
    expect(isSolid({ face: null, uv: hole }, made(leaves), pictures)).toBe(true);
  });
});

describe('a click on what one sees through', () => {
  const well = { x: 45, y: 42, size: [2, 2] as [number, number] };
  const tileOf = ({ x, z }: THREE.Vector3) => [Math.round(x), Math.round(z)];
  const from = (x: number, y: number, z: number, met: THREE.Vector3) =>
    tileOf(
      nearSide(
        new THREE.Ray(
          new THREE.Vector3(x, y, z),
          met
            .clone()
            .sub(new THREE.Vector3(x, y, z))
            .normalize(),
        ),
        well,
        2.4,
        met,
      ),
    );

  it('counts for the side one looks from, even when it lands on the far end', () => {
    const farEnd = new THREE.Vector3(45.2, 0.5, 42.2);
    expect(from(47, 12, 54, farEnd)).toEqual([45, 43]);
    expect(from(45, 12, 30, farEnd)).toEqual([45, 42]);
    expect(from(57, 12, 42, farEnd)).toEqual([46, 42]);
  });

  it('stays where it landed when nothing of the well is behind that', () => {
    expect(from(30, 3, 44.1, new THREE.Vector3(45, 2, 44.1))).toEqual([45, 44]);
  });
});

describe('what can be taken from a vein', () => {
  it('is all stuck to the stones', () => {
    const part = meshOf('vein');
    const stones = new THREE.BufferGeometry()
      .setAttribute(
        'position',
        new THREE.BufferAttribute(part.getAttribute('POSITION')?.getArray() ?? new Float32Array(), 3),
      )
      .setIndex([...(part.getIndices()?.getArray() ?? [])]);
    const mesh = new THREE.Mesh(stones, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    const crystals = crystalGeometry(mesh).getAttribute('position');
    const corners = 24;
    expect(crystals.count / corners).toBe(6);
    const corner = new THREE.Vector3();
    for (let one = 0; one < 6; one++) {
      const box = new THREE.Box3();
      for (let i = 0; i < corners; i++)
        box.expandByPoint(corner.fromBufferAttribute(crystals, one * corners + i));
      const middle = box.getCenter(new THREE.Vector3());
      const inwards = new THREE.Vector3(0, 0.2, 0).sub(middle).normalize();
      const [hit] = new THREE.Raycaster(
        middle.clone().addScaledVector(inwards, -0.05),
        inwards,
      ).intersectObject(mesh);
      expect([one, (hit?.distance ?? 9) < 0.06]).toEqual([one, true]);
    }
  });
});
