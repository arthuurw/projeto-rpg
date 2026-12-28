import { z } from './zod.ts';

const id = z.string().regex(/^[a-z][a-z0-9_]*$/);
const color = z.string().regex(/^#[0-9a-f]{6}$/);
const unique = (options: Array<{ id: string }>) =>
  new Set(options.map((one) => one.id)).size === options.length;

/**
 * What a person may choose for their character, once. Append only: characters keep the ids, and whoever never
 * chose is given one of the first ones, which `first` counts, so that a new option changes nobody (D12).
 */
export const appearanceSchema = z
  .strictObject({
    body: z.array(z.strictObject({ id, model: z.enum(['male', 'female']) })).refine(unique),
    /** Each hairstyle comes in each colour: `<style>_<colour>`. */
    hair: z.array(z.strictObject({ id, style: z.string(), color })).refine(unique),
    skin: z.array(z.strictObject({ id, color })).refine(unique),
    first: z.strictObject({
      body: z.int().positive(),
      hair: z.int().positive(),
      skin: z.int().positive(),
    }),
  })
  .refine(({ first, ...options }) => APPEARANCE_PARTS.every((part) => first[part] <= options[part].length));

export const APPEARANCE_PARTS = ['body', 'hair', 'skin'] as const;
export type AppearanceOptions = z.infer<typeof appearanceSchema>;

/** An id of an option for each part. */
export type Appearance = Record<(typeof APPEARANCE_PARTS)[number], string>;

/** Whether it is made of options that exist, and of nothing else. */
export function isAppearance(options: AppearanceOptions, value: unknown): value is Appearance {
  if (typeof value !== 'object' || value === null) return false;
  if (Object.keys(value).length !== APPEARANCE_PARTS.length) return false;
  const given = value as Record<string, unknown>;
  return APPEARANCE_PARTS.every((part) => options[part].some((option) => option.id === given[part]));
}
