import type { Skill } from '@rpg/content';

export const MAX_LEVEL = 50;

/** Experience in each skill; one that is absent has none. Levels are always worked out from it. */
export type Experience = Partial<Record<Skill, number>>;

/** Total experience at which a level begins. */
export function xpForLevel(level: number): number {
  return Math.round(45 * (Math.min(level, MAX_LEVEL) - 1) ** 2.2);
}

export function levelAt(xp: number): number {
  let level = 1;
  while (level < MAX_LEVEL && xp >= xpForLevel(level + 1)) level += 1;
  return level;
}

export function levelOf(experience: Experience, skill: Skill): number {
  return levelAt(experience[skill] ?? 0);
}
