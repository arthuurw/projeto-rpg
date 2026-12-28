import { levelSchema } from './skills.ts';
import { z } from './zod.ts';

const color = z.string().regex(/^#[0-9a-f]{6}$/);

/** By id, published once and never reused (D5). */
export const monstersSchema = z.record(
  z.string().regex(/^[a-z][a-z0-9_]*$/),
  z.strictObject({
    /** What it looks like: a body in clothes, like those of people, that the sea has been at. */
    model: z.strictObject({
      body: z.enum(['male', 'female']),
      hair: z.string(),
      hairColor: color,
      skin: color,
      /** The clothes and which of their colours, as in the items: `ranger/2`. */
      clothes: z.string(),
      hood: z.string().optional(),
      /** What is left of the colours: they are multiplied by this one. */
      wear: color,
      /** How tall, next to a person. */
      size: z.number().min(0.8).max(1.3),
    }),
    health: z.int().positive(),
    attack: levelSchema,
    strength: levelSchema,
    defence: levelSchema,
    /** Ticks between one blow and the next. */
    speed: z.int().positive(),
    /** Attacks whoever comes close, unless they are far stronger. */
    aggressive: z.boolean(),
    /** Ticks it takes to come back after dying. */
    respawnTicks: z.int().positive(),
    /** Each entry is drawn on its own. */
    loot: z.array(
      z.strictObject({
        item: z.string(),
        quantity: z.tuple([z.int().positive(), z.int().positive()]),
        chance: z.number().positive().max(1),
      }),
    ),
  }),
);
export type MonsterKind = z.infer<typeof monstersSchema>[string];
export type MonsterKinds = Readonly<Record<string, MonsterKind>>;
