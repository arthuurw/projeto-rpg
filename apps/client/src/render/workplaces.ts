import { type ResourceNode, resources, type Skill, type Station, type WorldMap } from '@rpg/content';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WATER_LEVEL } from './terrain.ts';

/** Just over the water, to be seen. */
const SEA_LEVEL = WATER_LEVEL + 0.03;
const STONE = 0x77716c;
/** What shines in each kind of place, or swims in it. */
const COLORS: Record<string, number> = {
  copper_vein: 0xd98345,
  iron_vein: 0xc9d2d6,
  tide_vein: 0x35b5b8,
  sardine_shoal: 0x9fc3dd,
  seabass_shoal: 0x7f9c78,
  grouper_shoal: 0xb06a52,
  seaweed_bed: 0x5d8c45,
};
const GONE = new THREE.Matrix4().makeScale(0, 0, 0);

type HeightAt = (x: number, y: number) => number;

/** Veins, shoals and what lies on the beach, plus the anvil and the oven. All of it is drawn from simple solids. */
export class Workplaces {
  readonly group = new THREE.Group();
  /** Meshes for a click to land on, larger than what is seen. */
  readonly targets: THREE.Object3D[] = [];
  private readonly nodes: readonly ResourceNode[];
  /** For each node, the mesh with what can be taken from it, and its place in it. */
  private readonly yields = new Map<
    string,
    { mesh: THREE.InstancedMesh; index: number; at: THREE.Matrix4 }
  >();
  private readonly shoals: THREE.InstancedMesh[] = [];
  private spent = new Set<string>();
  private time = 0;

  constructor(map: WorldMap, heightAt: HeightAt) {
    this.nodes = map.nodes;
    const kinds = Map.groupBy(map.nodes, ({ resource }) => resource.split('_').at(-1) ?? '');
    const veins = kinds.get('vein') ?? [];
    const rocks = this.instances(
      rockGeometry(),
      veins,
      (node) => place(node, heightAt(node.x, node.y)),
      () => STONE,
    );
    rocks.castShadow = true;
    this.addYields(crystalGeometry(), veins, (node) => heightAt(node.x, node.y));
    this.addYields(weedGeometry(), kinds.get('bed') ?? [], (node) => heightAt(node.x, node.y));
    this.shoals.push(this.addYields(fishGeometry(), kinds.get('shoal') ?? [], () => SEA_LEVEL));
    for (const { id, x, y, resource } of map.nodes) {
      const height = resource.endsWith('_shoal') ? SEA_LEVEL : heightAt(x, y);
      this.addTarget(id, 'node', x, height + 0.4, y, 0.8);
    }
    for (const station of map.stations) this.addStation(station, heightAt(station.x, station.y));
  }

  /** `spent` are the ids of the nodes with nothing to give for now. */
  update(elapsed: number, spent: ReadonlySet<string>): void {
    this.time += elapsed;
    for (const mesh of this.shoals) mesh.position.y = Math.sin(this.time * 1.6) * 0.04;
    if (spent.size === this.spent.size && [...spent].every((id) => this.spent.has(id))) return;
    for (const id of new Set([...spent, ...this.spent])) {
      const found = this.yields.get(id);
      if (!found) continue;
      found.mesh.setMatrixAt(found.index, spent.has(id) ? GONE : found.at);
      found.mesh.instanceMatrix.needsUpdate = true;
    }
    this.spent = new Set(spent);
  }

  /** The closest place where someone could be working at `skill`, to turn them to it. */
  nearest(
    skill: string,
    x: number,
    y: number,
    stations: readonly Station[],
  ): { x: number; y: number } | null {
    const beside = (at: { x: number; y: number }) => Math.max(Math.abs(at.x - x), Math.abs(at.y - y)) < 1.5;
    const kind = ({ smithing: 'forge', cooking: 'stove' } as Partial<Record<Skill, string>>)[skill as Skill];
    if (kind) return stations.find((station) => station.kind === kind && beside(station)) ?? null;
    return this.nodes.find((node) => resources[node.resource]?.skill === skill && beside(node)) ?? null;
  }

  private addYields(
    geometry: THREE.BufferGeometry,
    nodes: ResourceNode[],
    heightOf: (node: ResourceNode) => number,
  ) {
    const matrixOf = (node: ResourceNode) => place(node, heightOf(node));
    const mesh = this.instances(geometry, nodes, matrixOf, ({ resource }) => COLORS[resource] ?? 0xffffff);
    nodes.forEach((node, index) => {
      this.yields.set(node.id, { mesh, index, at: matrixOf(node) });
    });
    return mesh;
  }

  private instances(
    geometry: THREE.BufferGeometry,
    nodes: ResourceNode[],
    matrixOf: (node: ResourceNode) => THREE.Matrix4,
    colorOf: (node: ResourceNode) => number,
  ): THREE.InstancedMesh {
    const material = new THREE.MeshLambertMaterial({ flatShading: true, side: THREE.DoubleSide });
    const mesh = new THREE.InstancedMesh(geometry, material, nodes.length);
    nodes.forEach((node, index) => {
      mesh.setMatrixAt(index, matrixOf(node));
      mesh.setColorAt(index, new THREE.Color(colorOf(node)));
    });
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return mesh;
  }

  private addStation({ id, kind, x, y, rotation }: Station, height: number): void {
    if (kind !== 'forge' && kind !== 'stove') return;
    const mesh = new THREE.Mesh(
      kind === 'forge' ? anvilGeometry() : ovenGeometry(),
      new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }),
    );
    mesh.position.set(x, height, y);
    mesh.rotation.y = THREE.MathUtils.degToRad(rotation);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this.addTarget(id, 'station', x, height + 0.6, y, 1.2);
  }

  private addTarget(
    id: string,
    kind: 'node' | 'station',
    x: number,
    y: number,
    z: number,
    height: number,
  ): void {
    const target = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, height));
    target.visible = false;
    target.name = id;
    target.userData[kind] = true;
    target.position.set(x, y, z);
    target.updateMatrixWorld();
    this.targets.push(target);
  }
}

/** Turned by its position, so that no two look the same. */
function place({ x, y }: ResourceNode, height: number): THREE.Matrix4 {
  return new THREE.Matrix4().makeRotationY(x * 2.1 + y * 1.3).setPosition(x, height, y);
}

function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const geometry = mergeGeometries(parts.map((part) => (part.index ? part.toNonIndexed() : part)));
  geometry.computeBoundingSphere();
  return geometry;
}

function rockGeometry(): THREE.BufferGeometry {
  return merged([
    new THREE.DodecahedronGeometry(0.42).scale(1.1, 1, 0.9).translate(0, 0.25, 0),
    new THREE.DodecahedronGeometry(0.26).translate(0.32, 0.12, 0.2),
    new THREE.DodecahedronGeometry(0.22).translate(-0.33, 0.1, -0.18),
  ]);
}

function crystalGeometry(): THREE.BufferGeometry {
  const spots = [
    [0.1, 0.66, 0.05, 0.17],
    [-0.28, 0.42, 0.24, 0.14],
    [0.36, 0.38, -0.2, 0.15],
    [0.02, 0.38, 0.4, 0.13],
    [-0.1, 0.4, -0.38, 0.14],
    [0.42, 0.26, 0.3, 0.11],
  ];
  return merged(
    spots.map(([x = 0, y = 0, z = 0, size = 0]) => new THREE.OctahedronGeometry(size).translate(x, y, z)),
  );
}

function fishGeometry(): THREE.BufferGeometry {
  const fish = (x: number, z: number, turn: number) => [
    new THREE.OctahedronGeometry(0.17).scale(1.7, 0.7, 0.5).rotateY(turn).translate(x, 0.08, z),
    new THREE.TetrahedronGeometry(0.11).translate(-0.32, 0, 0).rotateY(turn).translate(x, 0.08, z),
  ];
  const ring = new THREE.TorusGeometry(0.46, 0.018, 4, 18).rotateX(Math.PI / 2);
  return merged([ring, ...fish(0.12, 0.2, 0.4), ...fish(-0.2, -0.05, 2.4), ...fish(0.22, -0.24, 4.3)]);
}

function weedGeometry(): THREE.BufferGeometry {
  return merged(
    Array.from({ length: 9 }, (_, index) => {
      const turn = index * 2.4;
      const reach = 0.08 + index * 0.035;
      return new THREE.ConeGeometry(0.07, 0.5, 4)
        .rotateZ(1.1)
        .rotateY(turn)
        .translate(Math.cos(turn) * reach, 0.1, Math.sin(turn) * reach);
    }),
  );
}

function colored(geometry: THREE.BufferGeometry, color: number): THREE.BufferGeometry {
  const { r, g, b } = new THREE.Color(color);
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  const { count } = flat.getAttribute('position');
  const values = Float32Array.from({ length: count * 3 }, (_, index) => [r, g, b][index % 3] ?? 0);
  flat.setAttribute('color', new THREE.BufferAttribute(values, 3));
  return flat;
}

function anvilGeometry(): THREE.BufferGeometry {
  return merged([
    colored(new THREE.CylinderGeometry(0.3, 0.34, 0.42, 8).translate(0, 0.21, 0), 0x7a5636),
    colored(new THREE.BoxGeometry(0.36, 0.1, 0.26).translate(0, 0.47, 0), 0x454c52),
    colored(new THREE.BoxGeometry(0.2, 0.14, 0.18).translate(0, 0.58, 0), 0x454c52),
    colored(new THREE.BoxGeometry(0.56, 0.15, 0.28).translate(0.03, 0.72, 0), 0x5b646b),
    colored(new THREE.ConeGeometry(0.1, 0.3, 6).rotateZ(Math.PI / 2).translate(-0.4, 0.73, 0), 0x5b646b),
  ]);
}

function ovenGeometry(): THREE.BufferGeometry {
  return merged([
    colored(new THREE.BoxGeometry(0.95, 0.45, 0.95).translate(0, 0.22, 0), 0x8f8478),
    colored(
      new THREE.SphereGeometry(0.46, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.45, 0),
      0xb5694a,
    ),
    colored(new THREE.CylinderGeometry(0.09, 0.11, 0.45, 6).translate(0, 1.02, -0.16), 0x8f8478),
    colored(new THREE.BoxGeometry(0.36, 0.26, 0.1).translate(0, 0.58, 0.43), 0x2a1d16),
    colored(new THREE.BoxGeometry(0.24, 0.1, 0.11).translate(0, 0.52, 0.44), 0xf08a35),
  ]);
}

/** A cross of driftwood over a mound. */
export function createGravestone(): THREE.Mesh {
  const geometry = merged([
    colored(
      new THREE.SphereGeometry(0.45, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.4, 0.7),
      0x7a6248,
    ),
    colored(new THREE.BoxGeometry(0.12, 0.95, 0.1).translate(0, 0.5, -0.12), 0xb8a487),
    colored(new THREE.BoxGeometry(0.55, 0.12, 0.1).rotateZ(0.08).translate(0, 0.68, -0.1), 0xb8a487),
  ]);
  return new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
}

/** What the hand holds while working; the handle runs along the hand's grip. */
export function toolFor(skill: string | null): THREE.Object3D | null {
  if (skill === 'mining')
    return tool([[0.95, 0x8d6e4a]], new THREE.TorusGeometry(0.42, 0.05, 4, 8, 1.9), 0x9aa5ab);
  if (skill === 'smithing') return tool([[0.6, 0x8d6e4a]], new THREE.BoxGeometry(0.42, 0.2, 0.2), 0x8a949b);
  if (skill === 'fishing') return tool([[1.9, 0x9c7a4a]], new THREE.SphereGeometry(0.05), 0xd9534a);
  return null;
}

function tool(
  [[length = 0, wood = 0] = []]: number[][],
  head: THREE.BufferGeometry,
  metal: number,
): THREE.Object3D {
  if (head instanceof THREE.TorusGeometry) head.rotateZ(Math.PI / 2 - 0.95).translate(0, -0.42, 0);
  const geometry = merged([
    colored(new THREE.CylinderGeometry(0.035, 0.045, length, 6).translate(0, length / 2 - 0.15, 0), wood),
    colored(head.translate(0, length - 0.17, 0), metal),
  ]);
  return new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
}
