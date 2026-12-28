import { levelSchema, skillSchema } from './skills.ts';
import { z } from './zod.ts';

/** Places on the body, in the order they are stored. Append only: the database keeps the position. */
export const EQUIPMENT_SLOTS = ['weapon', 'shield', 'head', 'body'] as const;
export type EquipmentSlot = (typeof EQUIPMENT_SLOTS)[number];

/** The currency, an item like any other (it can be dropped and lost). */
export const COIN = 'coin';

const itemSchema = z.strictObject({
  /** Reference value, in coins; it never follows the market. */
  value: z.int().positive(),
  /** Any amount fits in one space. */
  stackable: z.boolean().default(false),
  /** Where on the body it goes; absent for what cannot be worn. */
  slot: z.enum(EQUIPMENT_SLOTS).optional(),
  /** Level it takes to wear it. */
  requires: z.strictObject({ skill: skillSchema, level: levelSchema }).optional(),
  /** Health it gives back when eaten; absent for what is not food. */
  heals: z.int().positive().optional(),
  /** Of a weapon: how much easier it is to hit, how much harder, and ticks between blows. */
  accuracy: z.int().nonnegative().optional(),
  power: z.int().nonnegative().optional(),
  speed: z.int().positive().optional(),
  /** Of anything worn: how much harder it is to be hit. */
  armour: z.int().nonnegative().optional(),
  /**
   * What others see: the shape in the hand or, on the head and the body, the clothes and which of their
   * colours, as in `ranger/2`. Without it one wears the common clothes, and what is in the hand is not seen.
   */
  model: z.string().optional(),
});

/**
 * By id. An id that has been published is never reused nor made to mean something else (D5): the
 * database keeps only the id and the quantity. Numbers may be rebalanced.
 */
export const itemsSchema = z.record(z.string().regex(/^[a-z][a-z0-9_]*$/), itemSchema);

export type Item = z.infer<typeof itemSchema>;
export type Items = Readonly<Record<string, Item>>;

export const shopsSchema = z.record(z.string(), z.strictObject({ sells: z.array(z.string()).min(1) }));
export type Shops = Readonly<Record<string, { sells: string[] }>>;
