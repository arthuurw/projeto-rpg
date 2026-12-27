import { skillSchema } from './skills.ts';
import { z } from './zod.ts';

/** The step someone is at once there is nothing left to do. */
export const QUEST_DONE = 'done';

const stepId = z
  .string()
  .regex(/^[a-z][a-z0-9_]*$/)
  .refine((id) => id !== QUEST_DONE);
/** What has to be carried to get through the step; it is not spent. */
const tools = z.array(z.string()).default([]);
/** Handed over when the step ends, by item. */
const gives = z.record(z.string(), z.int().positive());
const count = z.int().positive();

/** Ids of quests and steps are kept in the database: never reused nor made to mean something else (D5). */
export const questsSchema = z.record(
  z.string().regex(/^[a-z][a-z0-9_]*$/),
  z.strictObject({
    /** Station of whoever offers it, and to whom one returns. */
    giver: z.string(),
    /** In order. */
    steps: z
      .array(
        z.discriminatedUnion('kind', [
          /** The items are taken when the step ends. */
          z.strictObject({ id: stepId, kind: z.literal('deliver'), item: z.string(), count, tools, gives }),
          z.strictObject({ id: stepId, kind: z.literal('defeat'), monster: z.string(), count, tools, gives }),
        ]),
      )
      .min(1),
    /** Experience at the end, by skill. */
    xp: z.partialRecord(skillSchema, z.int().positive()),
  }),
);
export type Quest = z.infer<typeof questsSchema>[string];
export type QuestStep = Quest['steps'][number];
export type Quests = Readonly<Record<string, Quest>>;
