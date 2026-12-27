import itemsData from '../data/items.json' with { type: 'json' };
import mapData from '../data/map.json' with { type: 'json' };
import shopsData from '../data/shops.json' with { type: 'json' };
import en from '../data/texts.en.json' with { type: 'json' };
import pt from '../data/texts.pt.json' with { type: 'json' };
import { fingerprint } from './fingerprint.ts';
import { type Items, itemsSchema, type Shops, shopsSchema } from './items.ts';
import { buildMap, mapSchema, TERRAINS } from './map.ts';

export * from './items.ts';
export {
  buildMap,
  type MapData,
  type MapObject,
  type Region,
  type Station,
  type Terrain,
  type Tile,
  type WorldMap,
} from './map.ts';

export const items: Items = itemsSchema.parse(itemsData);
export const shops: Shops = shopsSchema.parse(shopsData);
export const worldMap = buildMap(mapSchema.parse(mapData));

/** Texts by key, in each language. */
export const contentTexts: Record<'pt' | 'en', Record<string, string>> = { pt, en };

/**
 * Identifies the content both sides run on. A page left open across a content change would show a
 * world the server no longer has, so the server compares this when the page connects.
 */
export const CONTENT_VERSION = contentVersion(TERRAINS, mapData, contentTexts, itemsData, shopsData);

/** Takes everything that decides what people see or where they can go. */
export function contentVersion(...parts: unknown[]): string {
  return fingerprint(JSON.stringify(parts));
}
