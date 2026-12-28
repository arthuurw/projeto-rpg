import type { Terrain, WorldMap } from '@rpg/content';

/** Height of the ground, and the colour its texture has on average; the minimap uses it too. */
export const GROUND: Record<Terrain, { height: number; color: number }> = {
  // The floor of the sea, and dry where it climbs to the margin; the blue is in the water over it.
  water: { height: -1.3, color: 0x7f775a },
  sand: { height: -0.12, color: 0xd9c48c },
  grass: { height: 0, color: 0x6f9a4e },
  path: { height: 0, color: 0xb3a486 },
  dirt: { height: 0, color: 0x9a7b56 },
  rock: { height: 2.6, color: 0x7d7a78 },
  mud: { height: -0.1, color: 0x6b6242 },
  bog: { height: -0.6, color: 0x3f4a35 },
  seabed: { height: -0.19, color: 0xa59a7a },
  // Planks float over the sea floor and are drawn apart.
  plank: { height: -1.3, color: 0x8a6844 },
};

/** Side of each texture, in pixels. */
export const TEXTURE_SIZE = 512;
/** The textures in `ground.webp`, from top to bottom. */
export const TEXTURES = Object.keys(GROUND) as Terrain[];

export const WATER_LEVEL = -0.25;
/** Depth from which the sea is as dark as it gets. */
export const DEEP = WATER_LEVEL - GROUND.water.height;

/** Repeatable noise in [0, 1): the same tile always looks the same. */
export function noise(x: number, y: number, salt = 0): number {
  const value = Math.sin(x * 127.1 + y * 311.7 + salt * 74.7) * 43758.5453;
  return value - Math.floor(value);
}

/** Which texture the ground of each tile has, row by row. */
export function texturesByTile(map: WorldMap): Uint8Array {
  const textures = new Uint8Array(map.size * map.size);
  for (let y = 0; y < map.size; y++) {
    for (let x = 0; x < map.size; x++) {
      const terrain = map.terrainAt(x, y);
      textures[y * map.size + x] = TEXTURES.indexOf(terrain === 'plank' ? 'water' : terrain);
    }
  }
  return textures;
}

/** Ground this much over the water is told apart from the margin, to know where the margin is. */
const DRY = 0.5;

/**
 * Height of what is drawn, at the corners of the tiles, the middles of their sides and their centres: a grid of
 * `2 * size + 1` points a side. It is where people walk, except inside the wet tiles: the margin wanders in
 * them, or it would show the squares of the map, and there is always water, even in those between two beaches.
 */
export function drawnHeights(map: WorldMap, cornerAt: (x: number, y: number) => number): Float32Array {
  const points = map.size * 2 + 1;
  const heights = new Float32Array(points * points);
  for (let y = 0; y < points; y++) {
    for (let x = 0; x < points; x++) {
      const [west, east, north, south] = [x >> 1, (x + 1) >> 1, y >> 1, (y + 1) >> 1];
      // One, two or four corners, each as many times as it takes.
      const corners = [
        cornerAt(west, north),
        cornerAt(east, north),
        cornerAt(west, south),
        cornerAt(east, south),
      ];
      const dry = corners.filter((height) => height > WATER_LEVEL).length / 4;
      const isCorner = west === east && north === south;
      // The tiles on both sides of the point; twice the same one for a centre.
      const isSea = isWet(map, east - 1, south - 1) && isWet(map, west, north);
      heights[y * points + x] =
        isSea && !isCorner && dry > 0
          ? WATER_LEVEL - 0.25 - (1 - dry) * 0.3 - noise(x, y, 5) * 0.4
          : corners.reduce((sum, height) => sum + height, 0) / 4;
    }
  }
  return heights;
}

export function isWet(map: WorldMap, x: number, y: number): boolean {
  return map.contains(x, y) && ['water', 'plank', 'bog'].includes(map.terrainAt(x, y));
}

/** How far under the water some ground is, or over it, as the picture of the depths holds it. */
export function depthByte(height: number): number {
  return Math.round(Math.min(1, Math.max(0, (WATER_LEVEL - height + DRY) / (DEEP + DRY))) * 255);
}

/** In the shader: from what is in the picture to 0 at the margin, 1 in deep sea and less than 0 on land. */
export const DEPTH_FROM_BYTE = `(texel * ${(DEEP + DRY).toFixed(3)} - ${DRY.toFixed(3)}) / ${DEEP.toFixed(3)}`;
