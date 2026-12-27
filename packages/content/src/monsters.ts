import { levelSchema } from './skills.ts';
import { z } from './zod.ts';

/** By id, published once and never reused (D5). */
export const monstersSchema = z.record(
  z.string().regex(/^[a-z][a-z0-9_]*$/),
  z.strictObject({
    model: z.string(),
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
