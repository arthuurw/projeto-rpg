import { z } from './zod.ts';

/** In the order they are shown. The database keeps these names: append, never rename. */
export const SKILLS = [
  'mining',
  'smithing',
  'fishing',
  'cooking',
  'attack',
  'strength',
  'defence',
  'vitality',
] as const;
export type Skill = (typeof SKILLS)[number];

export const skillSchema = z.enum(SKILLS);
export const levelSchema = z.int().min(1).max(50);

/** What a vein or a shoal gives, and to whom. */
export const resourcesSchema = z.record(
  z.string(),
  z.strictObject({
    skill: skillSchema,
    level: levelSchema,
    /** Has to be carried; it is not spent. Absent for what bare hands can take. */
    tool: z.string().optional(),
    item: z.string(),
    xp: z.int().positive(),
    /** Ticks between one try and the next. */
    ticks: z.int().positive(),
    /** Chance of each try at level 1 and at level 50. */
    chance: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]),
    /** Ticks it takes to come back after giving something; absent for what never runs out. */
    respawnTicks: z.int().positive().optional(),
  }),
);
export type Resource = z.infer<typeof resourcesSchema>[string];
export type Resources = Readonly<Record<string, Resource>>;

export const recipesSchema = z.record(
  z.string(),
  z.strictObject({
    skill: skillSchema,
    level: levelSchema,
    /** Kind of station it is made at. */
    station: z.enum(['forge', 'stove']),
    tool: z.string().optional(),
    /** Quantity of each item spent on one unit. */
    materials: z.record(z.string(), z.int().positive()),
    product: z.string(),
    /** What it becomes when it goes wrong; absent for what never does. */
    burnt: z.string().optional(),
    xp: z.int().positive(),
    /** Ticks each unit takes. */
    ticks: z.int().positive(),
  }),
);
export type Recipe = z.infer<typeof recipesSchema>[string];
export type Recipes = Readonly<Record<string, Recipe>>;
