import appearanceData from '../data/appearance.json' with { type: 'json' };
import itemsData from '../data/items.json' with { type: 'json' };
import mapData from '../data/map.json' with { type: 'json' };
import monstersData from '../data/monsters.json' with { type: 'json' };
import questsData from '../data/quests.json' with { type: 'json' };
import recipesData from '../data/recipes.json' with { type: 'json' };
import resourcesData from '../data/resources.json' with { type: 'json' };
import shopsData from '../data/shops.json' with { type: 'json' };
import en from '../data/texts.en.json' with { type: 'json' };
import pt from '../data/texts.pt.json' with { type: 'json' };
import {
  type Appearance,
  type AppearanceOptions,
  appearanceSchema,
  isAppearance as isAppearanceOf,
} from './appearance.ts';
import { fingerprint } from './fingerprint.ts';
import { type Items, itemsSchema, type Shops, shopsSchema } from './items.ts';
import { buildMap, mapSchema, TERRAINS } from './map.ts';
import { type MonsterKinds, monstersSchema } from './monsters.ts';
import { type Quests, questsSchema } from './quests.ts';
import { type Recipes, type Resources, recipesSchema, resourcesSchema } from './skills.ts';

export { APPEARANCE_PARTS, type Appearance, type AppearanceOptions } from './appearance.ts';
export * from './items.ts';
export {
  buildMap,
  type MapData,
  type MapObject,
  type Region,
  type ResourceNode,
  type Spawn,
  type Station,
  type Terrain,
  type Tile,
  type WorldMap,
} from './map.ts';
export type { MonsterKind, MonsterKinds } from './monsters.ts';
export { QUEST_DONE, type Quest, type QuestStep, type Quests } from './quests.ts';
export { type Recipe, type Resource, SKILLS, type Skill } from './skills.ts';

export const items: Items = itemsSchema.parse(itemsData);
export const shops: Shops = shopsSchema.parse(shopsData);
export const resources: Resources = resourcesSchema.parse(resourcesData);
export const recipes: Recipes = recipesSchema.parse(recipesData);
export const monsters: MonsterKinds = monstersSchema.parse(monstersData);
export const quests: Quests = questsSchema.parse(questsData);
export const appearances: AppearanceOptions = appearanceSchema.parse(appearanceData);
export const isAppearance = (value: unknown): value is Appearance => isAppearanceOf(appearances, value);
export const worldMap = buildMap(mapSchema.parse(mapData));

/** Texts by key, in each language. */
export const contentTexts: Record<'pt' | 'en', Record<string, string>> = { pt, en };

/**
 * Identifies the content both sides run on. A page left open across a content change would show a
 * world the server no longer has, so the server compares this when the page connects.
 */
export const CONTENT_VERSION = contentVersion(
  TERRAINS,
  mapData,
  contentTexts,
  itemsData,
  shopsData,
  resourcesData,
  recipesData,
  monstersData,
  questsData,
  appearanceData,
);

/** Takes everything that decides what people see or where they can go. */
export function contentVersion(...parts: unknown[]): string {
  return fingerprint(JSON.stringify(parts));
}
