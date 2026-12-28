import { readFileSync } from 'node:fs';
import { type Terrain, worldMap } from '@rpg/content';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { detailsAround, REACH } from '../src/render/detail.ts';
import { depthByte, TEXTURE_SIZE, TEXTURES, texturesByTile, WATER_LEVEL } from '../src/render/ground.ts';
import { createTerrain, terrainColor } from '../src/render/terrain.ts';

const terrain = createTerrain(worldMap, new THREE.DataArrayTexture());
const tiles = Array.from({ length: worldMap.size ** 2 }, (_, i) => ({
  x: i % worldMap.size,
  y: Math.floor(i / worldMap.size),
}));

describe('ground', () => {
  it('has one texture for each terrain', () => {
    const file = readFileSync(new URL('../src/assets/textures/ground.webp', import.meta.url));
    expect(file.toString('latin1', 12, 16)).toBe('VP8 ');
    expect([file.readUInt16LE(26), file.readUInt16LE(28)]).toEqual([
      TEXTURE_SIZE,
      TEXTURE_SIZE * TEXTURES.length,
    ]);
    const textures = texturesByTile(worldMap);
    for (const [i, { x, y }] of tiles.entries()) {
      const kind = worldMap.terrainAt(x, y);
      // Under the planks one sees the floor of the sea.
      expect(TEXTURES[textures[i] as number]).toBe(kind === 'plank' ? 'water' : kind);
    }
  });

  it('is as high as it always was where people walk', () => {
    const HEIGHTS: Partial<Record<Terrain, number>> = { plank: 0.12, sand: -0.12, seabed: -0.19, mud: -0.1 };
    for (const { x, y } of tiles) {
      if (!worldMap.isWalkable(x, y)) continue;
      const kind = worldMap.terrainAt(x, y);
      const around = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => [x + dx, y + dy] as const));
      const alike = around.every(([a, b]) => worldMap.contains(a, b) && worldMap.terrainAt(a, b) === kind);
      if (alike || kind === 'plank') expect(terrain.heightAt(x, y)).toBeCloseTo(HEIGHTS[kind] ?? 0, 5);
      expect(terrain.heightAt(x, y)).toBeGreaterThan(WATER_LEVEL);
    }
  });

  it('sends a click to the tile under it', () => {
    terrain.group.updateMatrixWorld(true);
    const from = new THREE.Vector3(0, 11, 9);
    for (const { x, y } of tiles.filter((_, i) => i % 7 === 0)) {
      if (!worldMap.isWalkable(x, y)) continue;
      const target = new THREE.Vector3(x, terrain.heightAt(x, y), y);
      const ray = new THREE.Raycaster(target.clone().add(from), from.clone().negate().normalize());
      const [hit] = ray.intersectObjects(terrain.ground);
      // A cliff in between hides the tile, as it always did.
      if (hit && hit.point.y > target.y + 0.3) continue;
      expect([Math.round(hit?.point.x ?? -1), Math.round(hit?.point.z ?? -1)]).toEqual([x, y]);
    }
  });

  it('keeps the colours of the minimap', () => {
    expect(Object.fromEntries(TEXTURES.map((kind) => [kind, terrainColor(kind)]))).toEqual({
      water: '#3f86a3',
      sand: '#d9c48c',
      grass: '#6f9a4e',
      path: '#b3a486',
      dirt: '#9a7b56',
      rock: '#7d7a78',
      mud: '#6b6242',
      bog: '#3f4a35',
      seabed: '#a59a7a',
      plank: '#8a6844',
    });
  });
});

describe('sea', () => {
  it('is shallow at the margin and deep over its floor', () => {
    expect(depthByte(0)).toBe(0);
    expect(depthByte(WATER_LEVEL)).toBe(0);
    expect(depthByte((WATER_LEVEL - 1.3) / 2)).toBe(128);
    expect(depthByte(-1.3)).toBe(255);
    expect(depthByte(-9)).toBe(255);
  });
});

describe('what lies on the ground', () => {
  const around = (x: number, y: number) => detailsAround(worldMap, { x, y });

  it('is always the same in the same place, wherever it is seen from', () => {
    const key = ({ kind, x, y, turn }: ReturnType<typeof around>[number]) => `${kind} ${x} ${y} ${turn}`;
    const near = (details: ReturnType<typeof around>) =>
      details.filter(({ x, y }) => Math.hypot(x - 46, y - 50) < 10).map(key);
    expect(near(around(45, 50))).toEqual(near(around(48, 52)));
    expect(near(around(45, 50)).length).toBeGreaterThan(20);
  });

  it('is up to 16 tiles away', () => {
    expect(REACH).toBe(16);
    for (const { x, y } of around(45, 50)) expect(Math.hypot(x - 45, y - 50)).toBeLessThan(REACH + 0.6);
  });

  it('is tufts on grass and pebbles on sand, dirt and mud, and never under anything', () => {
    const found = new Map<Terrain, Set<string>>();
    for (const at of [45, 70, 20].flatMap((x) => [20, 37, 55, 80].map((y) => [x, y] as const))) {
      for (const { kind, x, y } of around(...at)) {
        const [column, row] = [Math.round(x), Math.round(y)];
        expect(worldMap.isWalkable(column, row)).toBe(true);
        const terrain = worldMap.terrainAt(column, row);
        found.set(terrain, (found.get(terrain) ?? new Set()).add(kind));
      }
    }
    expect(Object.fromEntries([...found].map(([terrain, kinds]) => [terrain, [...kinds]]))).toEqual({
      grass: ['tuft'],
      sand: ['pebble'],
      seabed: ['pebble'],
      dirt: ['pebble'],
      mud: ['pebble'],
    });
  });

  it('is drawn in two calls and lets clicks through', () => {
    terrain.update(0.1, { x: 45, z: 50 });
    expect(terrain.info.details).toBe(around(45, 50).length);
    const drawn: THREE.Object3D[] = [];
    terrain.group.traverse((object) => {
      if (object instanceof THREE.InstancedMesh && !terrain.ground.includes(object)) drawn.push(object);
    });
    expect(drawn).toHaveLength(2);
  });
});
