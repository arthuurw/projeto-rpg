import type { Terrain, WorldMap } from '@rpg/content';
import * as THREE from 'three';
import { noise } from './ground.ts';

/** How far from the player there is something on the ground, in tiles; it shrinks away on the way there. */
export const REACH = 16;
const FADE = 5;
const MAX_PIECES = 1500;

export type DetailKind = 'tuft' | 'pebble';

export interface Detail {
  kind: DetailKind;
  x: number;
  y: number;
  turn: number;
  scale: number;
  /** How much lighter or darker than the others. */
  shade: number;
}

/** What grows or lies on each terrain: how many places there are on a tile, and how often one is taken. */
const ON: Partial<Record<Terrain, { kind: DetailKind; places: number; odds: number }>> = {
  grass: { kind: 'tuft', places: 3, odds: 0.45 },
  sand: { kind: 'pebble', places: 1, odds: 0.16 },
  seabed: { kind: 'pebble', places: 1, odds: 0.22 },
  dirt: { kind: 'pebble', places: 2, odds: 0.24 },
  mud: { kind: 'pebble', places: 1, odds: 0.14 },
};

/** How far steps and roofs go past the area a building blocks, in tiles. */
const STEPS = 2;

function isByBuilding({ objects }: WorldMap, x: number, y: number): boolean {
  return objects.some(
    ({ x: west, y: north, size: [width, depth] }) =>
      width > 1 &&
      x >= west - STEPS &&
      x < west + width + STEPS &&
      y >= north - STEPS &&
      y < north + depth + STEPS,
  );
}

/** What lies on the ground up to `REACH` tiles from a tile; the same place always has the same things. */
export function detailsAround(map: WorldMap, at: { x: number; y: number }): Detail[] {
  const details: Detail[] = [];
  for (let y = at.y - REACH; y <= at.y + REACH; y++) {
    for (let x = at.x - REACH; x <= at.x + REACH; x++) {
      // Whatever blocks a tile covers its ground.
      if (Math.hypot(x - at.x, y - at.y) > REACH || !map.isWalkable(x, y)) continue;
      const here = ON[map.terrainAt(x, y)];
      if (!here || isByBuilding(map, x, y)) continue;
      for (let place = 0; place < here.places; place++) {
        const random = (salt: number) => noise(x, y, 10 + place * 7 + salt);
        if (random(0) >= here.odds) continue;
        details.push({
          kind: here.kind,
          x: x + random(1) * 0.8 - 0.4,
          y: y + random(2) * 0.8 - 0.4,
          turn: random(3) * Math.PI * 2,
          scale: 0.65 + random(4) * 0.7,
          shade: 0.85 + random(5) * 0.3,
        });
      }
    }
  }
  return details;
}

/** Tufts and pebbles around the player: one draw for each kind. Clicks go through them. */
export class GroundDetail {
  readonly group = new THREE.Group();
  private readonly map: WorldMap;
  private readonly heightAt: (x: number, y: number) => number;
  private readonly meshes: Record<DetailKind, THREE.InstancedMesh>;
  private readonly center = { value: new THREE.Vector2() };
  private at = '';

  constructor(map: WorldMap, heightAt: (x: number, y: number) => number) {
    this.map = map;
    this.heightAt = heightAt;
    this.meshes = { tuft: this.addMesh(tuftGeometry()), pebble: this.addMesh(pebbleGeometry()) };
  }

  get count(): number {
    return this.meshes.tuft.count + this.meshes.pebble.count;
  }

  update(focus: { x: number; z: number }): void {
    this.center.value.set(focus.x, focus.z);
    const tile = { x: Math.round(focus.x), y: Math.round(focus.z) };
    if (this.at === `${tile.x},${tile.y}`) return;
    this.at = `${tile.x},${tile.y}`;
    for (const mesh of Object.values(this.meshes)) mesh.count = 0;
    const object = new THREE.Object3D();
    const color = new THREE.Color();
    for (const { kind, x, y, turn, scale, shade } of detailsAround(this.map, tile)) {
      const mesh = this.meshes[kind];
      if (mesh.count === MAX_PIECES) continue;
      object.position.set(x, this.heightAt(x, y), y);
      object.rotation.y = turn;
      object.scale.setScalar(scale);
      object.updateMatrix();
      mesh.setMatrixAt(mesh.count, object.matrix);
      mesh.setColorAt(mesh.count++, color.setScalar(shade));
    }
    for (const { instanceMatrix, instanceColor } of Object.values(this.meshes)) {
      instanceMatrix.needsUpdate = true;
      if (instanceColor) instanceColor.needsUpdate = true;
    }
  }

  private addMesh(geometry: THREE.BufferGeometry): THREE.InstancedMesh {
    const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.center = this.center;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform vec2 center;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float away = distance(instanceMatrix[3].xz, center);
          transformed *= 1.0 - smoothstep(${(REACH - 1 - FADE).toFixed(1)}, ${(REACH - 1).toFixed(1)}, away);`,
        );
      // Lit like the ground on both sides, instead of dark on the one that faces away.
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        'normal = normalize(vNormal);',
      );
    };
    const mesh = new THREE.InstancedMesh(geometry, material, MAX_PIECES);
    // It is always around the player, and its bounds would be those of wherever it was first drawn.
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return mesh;
  }
}

/** Blades that lean outwards, dark at the root and lit like the ground they stand on. */
function tuftGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const root = new THREE.Color(0x35521f);
  const tip = new THREE.Color(0xa3c65e);
  const BLADES = 7;
  for (let i = 0; i < BLADES; i++) {
    const angle = ((i + noise(i, 1) * 0.6) / BLADES) * Math.PI * 2;
    const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
    const height = 0.2 + noise(i, 2) * 0.16;
    const lean = 0.06 + noise(i, 3) * 0.14;
    const half = 0.028;
    positions.push(cos * 0.03 - sin * half, 0, sin * 0.03 + cos * half);
    positions.push(cos * 0.03 + sin * half, 0, sin * 0.03 - cos * half);
    positions.push(cos * (0.03 + lean), height, sin * (0.03 + lean));
    for (const { r, g, b } of [root, root, tip]) colors.push(r, g, b);
  }
  return build(positions, colors);
}

function pebbleGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  for (const [index, [x, z, size]] of [
    [0, 0, 0.09],
    [0.15, 0.07, 0.055],
    [-0.06, 0.15, 0.04],
  ].entries() as Iterable<[number, [number, number, number]]>) {
    const stone = new THREE.OctahedronGeometry(size);
    const corners = stone.getAttribute('position');
    for (let i = 0; i < corners.count; i++) {
      const y = corners.getY(i) * 0.6;
      positions.push(x + corners.getX(i), y, z + corners.getZ(i));
      const light = 0.3 + index * 0.05 + (y / size) * 0.18;
      colors.push(light, light * 0.95, light * 0.86);
    }
  }
  return build(positions, colors);
}

function build(positions: number[], colors: number[]): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const up = positions.map((_, i) => (i % 3 === 1 ? 1 : 0));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(up, 3));
  return geometry;
}
