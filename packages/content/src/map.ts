import { z } from './zod.ts';

export const TERRAINS = {
  water: { walkable: false },
  sand: { walkable: true },
  grass: { walkable: true },
  path: { walkable: true },
  dirt: { walkable: true },
  rock: { walkable: false },
  mud: { walkable: true },
  bog: { walkable: false },
  seabed: { walkable: true },
  plank: { walkable: true },
} as const;

export type Terrain = keyof typeof TERRAINS;

const terrain = z.enum(Object.keys(TERRAINS) as [Terrain, ...Terrain[]]);
const corner = z.tuple([z.number(), z.number()]);
const polygon = z.array(corner).min(3);

export const mapSchema = z.strictObject({
  size: z.int().positive(),
  fill: terrain,
  spawn: z.strictObject({ x: z.int(), y: z.int() }),
  /** Named areas; a tile belongs to the first one that contains it. */
  regions: z.array(z.strictObject({ id: z.string(), danger: z.boolean(), polygon })),
  /** Painted in order, each over the ones before. */
  shapes: z.array(
    z.union([
      z.strictObject({ terrain, polygon }),
      z.strictObject({ terrain, line: z.array(corner).min(2), width: z.number().positive() }),
    ]),
  ),
  /** People behind a counter. The tile they stand on is blocked; one uses them from beside it. */
  stations: z
    .array(
      z.strictObject({
        id: z.string(),
        kind: z.enum(['bank', 'shop', 'forge', 'stove', 'giver', 'market']),
        x: z.int(),
        y: z.int(),
        /** Degrees; 0 faces south. */
        rotation: z.number(),
      }),
    )
    .default([]),
  /** Veins and shoals; the tile is blocked, and one works from beside it. */
  nodes: z
    .array(z.strictObject({ id: z.string(), resource: z.string(), x: z.int(), y: z.int() }))
    .default([]),
  /** Where each monster lives; one per entry. */
  spawns: z
    .array(z.strictObject({ id: z.string(), monster: z.string(), x: z.int(), y: z.int() }))
    .default([]),
  /** `size` is the area the object blocks, from its north-west tile; `[0, 0]` blocks nothing. */
  objects: z.array(
    z.strictObject({
      model: z.string(),
      x: z.int(),
      y: z.int(),
      size: z.tuple([z.int().nonnegative(), z.int().nonnegative()]),
      rotation: z.number(),
      scale: z.number().positive(),
    }),
  ),
});

export type MapData = z.input<typeof mapSchema>;
export type MapObject = MapData['objects'][number];
export type Region = MapData['regions'][number];
export type ResourceNode = z.infer<typeof mapSchema>['nodes'][number];
export type Spawn = z.infer<typeof mapSchema>['spawns'][number];
export type Station = z.infer<typeof mapSchema>['stations'][number];

export interface Tile {
  x: number;
  y: number;
}

/** The world as a square grid; `x` grows east and `y` grows south. */
export interface WorldMap {
  readonly size: number;
  readonly spawn: Tile;
  readonly objects: readonly MapObject[];
  readonly stations: readonly Station[];
  readonly nodes: readonly ResourceNode[];
  readonly spawns: readonly Spawn[];
  contains(x: number, y: number): boolean;
  /** False outside the map. */
  isWalkable(x: number, y: number): boolean;
  terrainAt(x: number, y: number): Terrain;
  regionAt(x: number, y: number): Region;
}

export function buildMap(data: MapData): WorldMap {
  const { size } = data;
  const terrains: Terrain[] = new Array(size * size).fill(data.fill);
  const regions: Region[] = [];
  const walkable = new Uint8Array(size * size);
  const contains = (x: number, y: number) => x >= 0 && y >= 0 && x < size && y < size;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const index = y * size + x;
      for (const shape of data.shapes) {
        const inside =
          'polygon' in shape
            ? isInside(shape.polygon, x + 0.5, y + 0.5)
            : distanceToLine(shape.line, x + 0.5, y + 0.5) <= shape.width / 2;
        if (inside) terrains[index] = shape.terrain;
      }
      const region = data.regions.find((candidate) => isInside(candidate.polygon, x + 0.5, y + 0.5));
      if (!region) throw new Error(`tile ${x},${y} is in no region`);
      regions[index] = region;
      walkable[index] = TERRAINS[terrains[index] ?? data.fill].walkable ? 1 : 0;
    }
  }

  for (const { model, x, y, size: area } of data.objects) {
    if (!contains(x, y) || !contains(x + Math.max(area[0], 1) - 1, y + Math.max(area[1], 1) - 1)) {
      throw new Error(`${model} at ${x},${y} leaves the map`);
    }
    for (let dy = 0; dy < area[1]; dy++) walkable.fill(0, (y + dy) * size + x, (y + dy) * size + x + area[0]);
  }

  const stations = data.stations ?? [];
  for (const { id, x, y } of stations) {
    if (!contains(x, y) || !walkable[y * size + x]) throw new Error(`station ${id} is on blocked ground`);
    walkable[y * size + x] = 0;
  }

  const nodes = data.nodes ?? [];
  for (const { id, x, y } of nodes) {
    if (!contains(x, y)) throw new Error(`node ${id} is outside the map`);
    walkable[y * size + x] = 0;
  }

  const spawns = data.spawns ?? [];
  for (const { id, x, y } of spawns) {
    if (!contains(x, y) || !walkable[y * size + x]) throw new Error(`spawn ${id} is on blocked ground`);
  }

  function indexOf(x: number, y: number): number {
    if (!contains(x, y)) throw new RangeError(`tile ${x},${y} is outside the map`);
    return y * size + x;
  }

  return {
    size,
    spawn: data.spawn,
    objects: data.objects,
    stations,
    nodes,
    spawns,
    contains,
    isWalkable: (x, y) => contains(x, y) && walkable[y * size + x] === 1,
    terrainAt: (x, y) => terrains[indexOf(x, y)] as Terrain,
    regionAt: (x, y) => regions[indexOf(x, y)] as Region,
  };
}

function isInside(corners: ReadonlyArray<readonly [number, number]>, x: number, y: number): boolean {
  let inside = false;
  let previous = corners[corners.length - 1];
  for (const current of corners) {
    if (previous && current[1] > y !== previous[1] > y) {
      const crossing =
        ((previous[0] - current[0]) * (y - current[1])) / (previous[1] - current[1]) + current[0];
      if (x < crossing) inside = !inside;
    }
    previous = current;
  }
  return inside;
}

function distanceToLine(line: ReadonlyArray<readonly [number, number]>, x: number, y: number): number {
  let nearest = Number.POSITIVE_INFINITY;
  let from = line[0];
  for (const to of line.slice(1)) {
    if (!from) break;
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const along = ((x - from[0]) * dx + (y - from[1]) * dy) / (dx * dx + dy * dy || 1);
    const t = Math.min(1, Math.max(0, along));
    nearest = Math.min(nearest, Math.hypot(x - from[0] - t * dx, y - from[1] - t * dy));
    from = to;
  }
  return nearest;
}
