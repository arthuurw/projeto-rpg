import type { Terrain, WorldMap } from '@rpg/content';
import * as THREE from 'three';
import { GroundDetail } from './detail.ts';
import { GROUND, noise, WATER_LEVEL } from './ground.ts';
import { groundMaterial, plankMaterial, waterMaterial } from './ground-material.ts';

const PLANK_TOP = 0.12;

export interface TerrainView {
  readonly group: THREE.Group;
  /** Meshes a click can land on. */
  readonly ground: THREE.Object3D[];
  /** Height of the ground, in world units; tile centres are at whole coordinates. */
  heightAt(x: number, y: number): number;
  /** Moves the sea, and keeps what lies on the ground around whoever plays. */
  update(elapsed: number, focus: { x: number; z: number }): void;
  readonly info: { seaSeconds: number; details: number };
}

export function createTerrain(map: WorldMap, textures: THREE.DataArrayTexture): TerrainView {
  const { size } = map;
  const corners = new Float32Array((size + 1) * (size + 1));
  for (let y = 0; y <= size; y++) {
    for (let x = 0; x <= size; x++) corners[y * (size + 1) + x] = cornerHeight(map, x, y);
  }
  const cornerAt = (x: number, y: number) => corners[y * (size + 1) + x] ?? 0;

  function heightAt(x: number, y: number): number {
    const column = Math.min(size - 1, Math.max(0, Math.floor(x + 0.5)));
    const row = Math.min(size - 1, Math.max(0, Math.floor(y + 0.5)));
    if (map.terrainAt(column, row) === 'plank') return PLANK_TOP;
    const u = x + 0.5 - column;
    const v = y + 0.5 - row;
    const north = cornerAt(column, row) * (1 - u) + cornerAt(column + 1, row) * u;
    const south = cornerAt(column, row + 1) * (1 - u) + cornerAt(column + 1, row + 1) * u;
    return north * (1 - v) + south * v;
  }

  const ground = new THREE.Mesh(groundGeometry(map, cornerAt), groundMaterial(map, textures));
  ground.receiveShadow = true;

  const seaSeconds = { value: 0 };
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(size * 3, size * 3).rotateX(-Math.PI / 2),
    waterMaterial(size, corners, seaSeconds),
  );
  water.position.set(size / 2, WATER_LEVEL, size / 2);

  // Under the edge of the map, so the open sea has the same depth of colour as the shore.
  const seaFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(size * 3, size * 3).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: GROUND.water.color }),
  );
  seaFloor.position.set(size / 2, GROUND.water.height - 0.05, size / 2);

  const planks = createPlanks(map, plankMaterial(textures));
  const detail = new GroundDetail(map, heightAt);
  const group = new THREE.Group();
  group.add(seaFloor, ground, water, planks, detail.group);
  const info = { seaSeconds: 0, details: 0 };
  return {
    group,
    ground: [ground, water, planks],
    heightAt,
    update(elapsed, focus) {
      seaSeconds.value += elapsed;
      detail.update(focus);
      Object.assign(info, { seaSeconds: seaSeconds.value, details: detail.count });
    },
    info,
  };
}

function cornerHeight(map: WorldMap, x: number, y: number): number {
  const around = [
    [x - 1, y - 1],
    [x, y - 1],
    [x - 1, y],
    [x, y],
  ]
    .filter(([cx, cy]) => map.contains(cx as number, cy as number))
    .map(([cx, cy]) => map.terrainAt(cx as number, cy as number));
  const average = (terrains: Terrain[]) =>
    terrains.reduce((sum, terrain) => sum + GROUND[terrain].height, 0) / terrains.length;
  // Slopes belong to the tiles nobody walks on, so characters never climb a cliff or wade into the sea.
  const flat = around.filter((terrain) => !['rock', 'water', 'plank', 'bog'].includes(terrain));
  if (flat.length > 0) return average(flat);
  const height = average(around);
  return around.includes('rock') ? height + (noise(x, y) - 0.4) * 1.8 : height;
}

function groundGeometry(map: WorldMap, cornerAt: (x: number, y: number) => number): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const shades: number[] = [];
  /** Of the slope at a corner, so that light rolls over the ground instead of showing its squares. */
  const slope = (cx: number, cy: number) => {
    const near = (x: number, y: number) =>
      cornerAt(Math.min(map.size, Math.max(0, x)), Math.min(map.size, Math.max(0, y)));
    return new THREE.Vector3(
      near(cx - 1, cy) - near(cx + 1, cy),
      2,
      near(cx, cy - 1) - near(cx, cy + 1),
    ).normalize();
  };
  for (let y = 0; y < map.size; y++) {
    for (let x = 0; x < map.size; x++) {
      const vertex = (cx: number, cy: number) => positions.push(cx - 0.5, cornerAt(cx, cy), cy - 0.5);
      // Alternating the diagonal keeps slopes from all leaning the same way.
      const quad =
        (x + y) % 2 === 0
          ? ([
              [0, 0],
              [0, 1],
              [1, 1],
              [0, 0],
              [1, 1],
              [1, 0],
            ] as const)
          : ([
              [0, 0],
              [0, 1],
              [1, 0],
              [1, 0],
              [0, 1],
              [1, 1],
            ] as const);
      for (const [dx, dy] of quad) {
        const [cx, cy] = [x + dx, y + dy];
        vertex(cx, cy);
        const { x: east, y: up, z: south } = slope(cx, cy);
        normals.push(east, up, south);
        // Broad patches, wider than the textures, hide that they repeat.
        shades.push(0.86 + (noise(cx, cy, 1) + noise(cx >> 2, cy >> 2, 2)) * 0.14);
      }
      for (const from of [0, 3]) uvs.push(...projection(positions, positions.length - 18 + from * 3));
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('shade', new THREE.Float32BufferAttribute(shades, 1));
  return geometry;
}

/** Where the texture lies on a triangle: seen from above, or from the side on a cliff, where it would stretch. */
function projection(positions: number[], from: number): number[] {
  const corners = [0, 3, 6].map((i) => new THREE.Vector3().fromArray(positions, from + i));
  const [a, b, c] = corners as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
  const facing = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
  const isCliff = facing.y < 0.6;
  const facesEast = Math.abs(facing.x) > Math.abs(facing.z);
  return corners.flatMap(({ x, y, z }) => (isCliff ? [facesEast ? z : x, -y] : [x, z]));
}

function createPlanks(map: WorldMap, material: THREE.Material): THREE.InstancedMesh {
  const boards: THREE.Matrix4[] = [];
  for (let y = 0; y < map.size; y++) {
    for (let x = 0; x < map.size; x++) {
      if (map.terrainAt(x, y) !== 'plank') continue;
      for (const offset of [-0.25, 0.25]) {
        boards.push(
          new THREE.Matrix4().makeTranslation(x + offset, PLANK_TOP - 0.06 - noise(x, y, offset) * 0.02, y),
        );
      }
    }
  }
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.46, 0.12, 1), material, boards.length);
  boards.forEach((matrix, index) => {
    mesh.setMatrixAt(index, matrix);
  });
  mesh.receiveShadow = true;
  return mesh;
}

/** Colour of each terrain as `#rrggbb`, for the minimap. */
export function terrainColor(terrain: Terrain): string {
  if (terrain === 'water') return '#3f86a3';
  return `#${GROUND[terrain].color.toString(16).padStart(6, '0')}`;
}
