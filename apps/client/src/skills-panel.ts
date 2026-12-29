import { items, recipes, resources, SKILLS, worldMap } from '@rpg/content';
import { levelAt, MAX_LEVEL, xpForLevel } from '@rpg/rules';
import type { TextKey } from './i18n.ts';
import type { Order } from './orders.ts';
import type { Activity, WorldState } from './world-state.ts';

type Text = (key: TextKey) => string;
type ContentText = (key: string) => string;

export interface SkillRow {
  skill: string;
  name: string;
  level: number;
  /** Share of the way to the next level, from 0 to 1. */
  progress: number;
  /** Experience and what is missing, in words. */
  hint: string;
}

export function skillRows(
  state: Pick<WorldState, 'skills'>,
  text: Text,
  contentText: ContentText,
): SkillRow[] {
  return SKILLS.map((skill) => {
    const xp = state.skills[skill] ?? 0;
    const level = levelAt(xp);
    const start = xpForLevel(level);
    const next = xpForLevel(level + 1);
    const last = level === MAX_LEVEL;
    return {
      skill,
      name: contentText(`skill.${skill}`),
      level,
      progress: last ? 1 : (xp - start) / (next - start),
      hint: last ? `${xp} xp` : `${xp} xp · ${text('skill.missing')} ${next - xp}`,
    };
  });
}

/** What the person is doing now, in words. */
export function describeActivity(
  activity: Activity,
  { inventory }: Pick<WorldState, 'inventory'>,
  text: Text,
  contentText: ContentText,
): string {
  if (activity.kind === 'gather') {
    const resource = worldMap.nodes.find(({ id }) => id === activity.node)?.resource ?? '';
    return `${contentText(`resource.${resource}`)}: ${text(activity.waiting ? 'doing.waiting' : 'doing.trying')}`;
  }
  const { recipe, done, total } = activity;
  const materials = Object.entries(recipes[recipe]?.materials ?? {});
  const possible = Math.min(...materials.map(([item, each]) => Math.floor(countOf(inventory, item) / each)));
  // "All of it" is a number nobody has; what the material allows is what will be made.
  const goal = Math.min(total, done + possible);
  return `${contentText(`item.${recipe}`)}: ${done} ${text('of')} ${goal}`;
}

export function countOf(inventory: WorldState['inventory'], item: string): number {
  return inventory
    .filter((held) => held.item === item && !held.locked)
    .reduce((sum, { quantity }) => sum + quantity, 0);
}

/** Says why an order was refused; when it was for a level or a tool, says which. */
export function explain(
  reason: string,
  order: Order | undefined,
  { inventory }: Pick<WorldState, 'inventory'>,
  text: Text,
  contentText: ContentText,
): string {
  const isMarket = order?.action === 'create_offer' || order?.action === 'browse';
  // Turned off for trades and for the market are not the same news.
  const key = reason === 'switched_off' && isMarket ? 'market_off' : reason;
  const refusal = text(`refused.${key}` as TextKey);
  const needs = order && requirementOf(order, inventory);
  if (reason === 'level_too_low' && needs?.skill) {
    return `${refusal} ${contentText(`skill.${needs.skill}`)} ${needs.level}.`;
  }
  if (reason === 'no_tool' && needs?.tool) return `${refusal} ${contentText(`item.${needs.tool}`)}.`;
  return refusal;
}

function requirementOf(
  order: Order,
  inventory: WorldState['inventory'],
): { skill?: string; level?: number; tool?: string | undefined } | undefined {
  if (order.action === 'gather') {
    const node = worldMap.nodes.find(({ id }) => id === order.target);
    return node && resources[node.resource];
  }
  if (order.action === 'produce') return recipes[order.recipe];
  if (order.action !== 'equip') return undefined;
  const item = inventory.find(({ slot }) => slot === order.slot)?.item ?? '';
  return items[item]?.requires;
}
