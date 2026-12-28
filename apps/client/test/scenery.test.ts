import { readFileSync } from 'node:fs';
import { type Document, NodeIO } from '@gltf-transform/core';
import { type MapObject, worldMap } from '@rpg/content';
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { fillHoles } from '../src/render/layers.ts';
import { FURNITURE, MATTER_SIZE, MATTERS } from '../src/render/matter.ts';
import { placement } from '../src/render/scenery.ts';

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

  it('is not so tall as to hide whoever walks behind it', () => {
    const limits: Record<string, number> = { tower: 11, chapel: 8.8, tavern: 7.6 };
    for (const object of blocking) {
      const top = new THREE.Vector3(0, meshOf(object.model).getAttribute('POSITION')?.getMax([])[1], 0);
      const height = top.applyMatrix4(placement(object, () => 0)).y;
      const limit = limits[object.model] ?? 6.2;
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
