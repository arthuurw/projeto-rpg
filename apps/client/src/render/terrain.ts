import type { Terrain, WorldMap } from '@rpg/content';
import * as THREE from 'three';
import { GroundDetail } from './detail.ts';
import { drawnHeights, GROUND, isWet, noise, WATER_LEVEL } from './ground.ts';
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

  // Never drawn: what is seen has the sea dug into it, and a click has to land where it always did.
  const ground = new THREE.Mesh(clickGeometry(map, cornerAt));
  ground.visible = false;
  const heights = drawnHeights(map, cornerAt);
  const surface = new THREE.Mesh(groundGeometry(map, heights), groundMaterial(map, textures));
  surface.receiveShadow = true;

  const seaSeconds = { value: 0 };
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(size * 3, size * 3).rotateX(-Math.PI / 2),
    waterMaterial(size, heights, seaSeconds),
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
  group.add(seaFloor, ground, surface, water, planks, detail.group);
  // After what stands on it: the ground is dear to colour, and what hides it is not coloured twice.
  for (const under of [surface, seaFloor, planks]) under.renderOrder = 1;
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

type Point = readonly [x: number, y: number];

/** Corners of the two triangles of a tile; alternating the diagonal keeps slopes from all leaning the same way. */
function halvesOf(x: number, y: number): readonly Point[] {
  return (x + y) % 2 === 0
    ? [
        [0, 0],
        [0, 1],
        [1, 1],
        [0, 0],
        [1, 1],
        [1, 0],
      ]
    : [
        [0, 0],
        [0, 1],
        [1, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ];
}

function clickGeometry(map: WorldMap, cornerAt: (x: number, y: number) => number): THREE.BufferGeometry {
  const positions: number[] = [];
  for (let y = 0; y < map.size; y++) {
    for (let x = 0; x < map.size; x++) {
      for (const [dx, dy] of halvesOf(x, y))
        positions.push(x + dx - 0.5, cornerAt(x + dx, y + dy), y + dy - 0.5);
    }
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
}

/** Once around a tile, in halves of its side. */
const AROUND: readonly Point[] = [
  [0, 0],
  [0, 1],
  [0, 2],
  [1, 2],
  [2, 2],
  [2, 1],
  [2, 0],
  [1, 0],
];
/** A tile in eight, around its centre: enough for the sea to go down in the middle of it. */
const EIGHTHS = AROUND.flatMap((point, i): Point[] => [[1, 1], point, AROUND[(i + 1) % 8] ?? point]);

/** `heights` are those of `drawnHeights`; points here are counted in its grid, two for each tile. */
function groundGeometry(map: WorldMap, heights: Float32Array): THREE.BufferGeometry {
  const last = map.size * 2;
  const heightAt = (x: number, y: number) =>
    heights[Math.min(last, Math.max(0, y)) * (last + 1) + Math.min(last, Math.max(0, x))] ?? 0;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const shades: number[] = [];
  /** Of the slope at a point, so that light rolls over the ground instead of showing its squares. */
  const slope = (x: number, y: number) =>
    new THREE.Vector3(
      heightAt(x - 2, y) - heightAt(x + 2, y),
      2,
      heightAt(x, y - 2) - heightAt(x, y + 2),
    ).normalize();
  for (let y = 0; y < map.size; y++) {
    for (let x = 0; x < map.size; x++) {
      const isMargin =
        isWet(map, x, y) &&
        AROUND.some(([dx, dy]) => heightAt(x * 2 + dx, y * 2 + dy) > GROUND.water.height + 0.01);
      const points = isMargin ? EIGHTHS : halvesOf(x, y).map(([dx, dy]): Point => [dx * 2, dy * 2]);
      for (const [dx, dy] of points) {
        const [px, py] = [x * 2 + dx, y * 2 + dy];
        positions.push(px / 2 - 0.5, heightAt(px, py), py / 2 - 0.5);
        normals.push(...slope(px, py));
        // Broad patches, wider than the textures, hide that they repeat.
        shades.push(0.86 + (noise(px >> 1, py >> 1, 1) + noise(px >> 3, py >> 3, 2)) * 0.14);
      }
      for (let from = points.length; from > 0; from -= 3)
        uvs.push(...projection(positions, positions.length - from * 3));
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
