import type { Terrain, WorldMap } from '@rpg/content';
import * as THREE from 'three';

const LOOK: Record<Terrain, { height: number; color: number }> = {
  water: { height: -1.3, color: 0x2f5d73 },
  sand: { height: -0.12, color: 0xd9c48c },
  grass: { height: 0, color: 0x6f9a4e },
  path: { height: 0, color: 0xb3a486 },
  dirt: { height: 0, color: 0x9a7b56 },
  rock: { height: 2.6, color: 0x7d7a78 },
  mud: { height: -0.1, color: 0x6b6242 },
  bog: { height: -0.6, color: 0x3f4a35 },
  seabed: { height: -0.19, color: 0xa59a7a },
  // Planks float over the sea floor and are drawn apart.
  plank: { height: -1.3, color: 0x2f5d73 },
};
export const WATER_LEVEL = -0.25;
const PLANK_TOP = 0.12;

/** Repeatable noise in [0, 1): the same tile always looks the same. */
export function noise(x: number, y: number, salt = 0): number {
  const value = Math.sin(x * 127.1 + y * 311.7 + salt * 74.7) * 43758.5453;
  return value - Math.floor(value);
}

export interface TerrainView {
  readonly group: THREE.Group;
  /** Meshes a click can land on. */
  readonly ground: THREE.Object3D[];
  /** Height of the ground, in world units; tile centres are at whole coordinates. */
  heightAt(x: number, y: number): number;
}

export function createTerrain(map: WorldMap): TerrainView {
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

  const ground = new THREE.Mesh(
    groundGeometry(map, cornerAt),
    new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }),
  );
  ground.receiveShadow = true;

  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(size * 3, size * 3).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: 0x3f86a3, transparent: true, opacity: 0.8 }),
  );
  water.position.set(size / 2, WATER_LEVEL, size / 2);

  // Under the edge of the map, so the open sea has the same depth of colour as the shore.
  const seaFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(size * 3, size * 3).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: LOOK.water.color }),
  );
  seaFloor.position.set(size / 2, LOOK.water.height - 0.05, size / 2);

  const planks = createPlanks(map);
  const group = new THREE.Group();
  group.add(seaFloor, ground, water, planks);
  return { group, ground: [ground, water, planks], heightAt };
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
    terrains.reduce((sum, terrain) => sum + LOOK[terrain].height, 0) / terrains.length;
  // Slopes belong to the tiles nobody walks on, so characters never climb a cliff or wade into the sea.
  const flat = around.filter((terrain) => !['rock', 'water', 'plank', 'bog'].includes(terrain));
  if (flat.length > 0) return average(flat);
  const height = average(around);
  return around.includes('rock') ? height + (noise(x, y) - 0.4) * 1.8 : height;
}

function groundGeometry(map: WorldMap, cornerAt: (x: number, y: number) => number): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const color = new THREE.Color();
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
      for (const [dx, dy] of quad) vertex(x + dx, y + dy);
      color.set(LOOK[map.terrainAt(x, y)].color).multiplyScalar(0.94 + noise(x, y, 1) * 0.12);
      for (let i = 0; i < 6; i++) colors.push(color.r, color.g, color.b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function createPlanks(map: WorldMap): THREE.InstancedMesh {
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
  const mesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.46, 0.12, 1),
    new THREE.MeshLambertMaterial({ color: 0x8a6844 }),
    boards.length,
  );
  boards.forEach((matrix, index) => {
    mesh.setMatrixAt(index, matrix);
  });
  mesh.receiveShadow = true;
  return mesh;
}

/** Colour of each terrain as `#rrggbb`, for the minimap. */
export function terrainColor(terrain: Terrain): string {
  if (terrain === 'plank') return '#8a6844';
  if (terrain === 'water') return '#3f86a3';
  return `#${LOOK[terrain].color.toString(16).padStart(6, '0')}`;
}
