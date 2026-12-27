import { COIN, items, QUEST_DONE, type QuestStep, quests } from '@rpg/content';
import type { TextKey } from './i18n.ts';
import { countOf } from './skills-panel.ts';
import type { WorldState } from './world-state.ts';

type Known = Pick<WorldState, 'quests' | 'inventory' | 'equipment'>;

export interface JournalEntry {
  id: string;
  title: string;
  instruction: string;
  /** What the step takes, and whether it is there. */
  needs: Array<{ label: string; met: boolean }>;
  /** How to get going again without a tool or the money for it. */
  hint: string | null;
  done: boolean;
}

export function stepOf(id: string, { quests: accepted }: Pick<Known, 'quests'>): QuestStep | null {
  const progress = accepted.find(({ quest }) => quest === id);
  return quests[id]?.steps.find((step) => step.id === progress?.step) ?? null;
}

/** Whether going back to whoever gave it would take the quest further. */
export function isStepDone(id: string, state: Known): boolean {
  const step = stepOf(id, state);
  return step !== null && amountDone(id, step, state) >= step.count;
}

/** Whether this version can tell what the quest is waiting for. */
export function isKnownStep(id: string, state: Pick<Known, 'quests'>): boolean {
  const progress = state.quests.find(({ quest }) => quest === id);
  return !progress || progress.step === QUEST_DONE || stepOf(id, state) !== null;
}

function amountDone(id: string, step: QuestStep, { quests: accepted, inventory }: Known): number {
  if (step.kind === 'deliver') return countOf(inventory, step.item);
  return accepted.find(({ quest }) => quest === id)?.count ?? 0;
}

/** Something to accept (`!`) or to hand over (`?`) at this counter. */
export function markFor(station: string, state: Known): '!' | '?' | null {
  for (const [id, { giver }] of Object.entries(quests)) {
    if (giver !== station) continue;
    if (!state.quests.some(({ quest }) => quest === id)) return '!';
    if (isStepDone(id, state)) return '?';
  }
  return null;
}

/**
 * The quests this version knows; the others stay out of sight. A step it does not know, left by a later
 * version, is told as it is: hiding it would look like the quest was lost.
 */
export function journal(
  state: Known,
  text: (key: TextKey) => string,
  contentText: (key: string) => string,
): JournalEntry[] {
  return state.quests.flatMap(({ quest: id, step: stepId }) => {
    if (!quests[id]) return [];
    const step = stepOf(id, state);
    const done = stepId === QUEST_DONE;
    if (!step && !done) {
      const instruction = text('journal.unknown_step');
      return { id, title: contentText(`quest.${id}`), instruction, needs: [], hint: null, done };
    }
    return {
      id,
      title: contentText(`quest.${id}`),
      instruction: contentText(`quest.${id}.${stepId}.journal`),
      needs: step ? needsOf(id, step, state, contentText) : [],
      hint: step && isBroke(step, state) ? text('journal.broke') : null,
      done,
    };
  });
}

function needsOf(
  id: string,
  step: QuestStep,
  state: Known,
  contentText: (key: string) => string,
): JournalEntry['needs'] {
  const goal = step.kind === 'deliver' ? `item.${step.item}` : `monster.${step.monster}`;
  const amount = Math.min(step.count, amountDone(id, step, state));
  const over = amount >= step.count;
  return [
    // Once there is something to hand over the tools no longer matter.
    ...(over ? [] : step.tools).map((tool) => ({
      label: contentText(`item.${tool}`),
      met: countOf(state.inventory, tool) > 0,
    })),
    { label: `${contentText(goal)}: ${amount}/${step.count}`, met: over },
  ];
}

function isBroke(step: QuestStep, { inventory }: Known): boolean {
  if (step.kind === 'deliver' && countOf(inventory, step.item) >= step.count) return false;
  const missing = step.tools.filter((tool) => countOf(inventory, tool) === 0);
  const cost = missing.reduce((sum, tool) => sum + (items[tool]?.value ?? 0), 0);
  return cost > countOf(inventory, COIN);
}
