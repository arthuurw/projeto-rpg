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

/** How deep the water is over ground of some height, from 0 at the margin, or on land, to 255 in deep sea. */
export function depthByte(height: number): number {
  return Math.round(Math.min(1, Math.max(0, (WATER_LEVEL - height) / DEEP)) * 255);
}
