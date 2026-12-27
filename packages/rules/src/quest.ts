import { QUEST_DONE, type Quest, type QuestStep, quests, type Station } from '@rpg/content';
import { add, copy, countAvailable, take } from './container.ts';
import type { LedgerLine, Player } from './player.ts';
import type { RejectionReason } from './world.ts';

/** How far someone is in a quest; one that is absent was never accepted. */
export interface QuestProgress {
  /** Id of the step they are at, or `done`. */
  step: string;
  /** How many of the step they have defeated. */
  count: number;
}

export function copyProgress(all: Readonly<Record<string, QuestProgress>>): Record<string, QuestProgress> {
  return Object.fromEntries(Object.entries(all).map(([id, progress]) => [id, { ...progress }]));
}

/** The step someone is at, unless it is over or this version does not know it. */
export function currentStep(id: string, progress: QuestProgress | undefined): QuestStep | null {
  return questOf(id)?.steps.find((step) => step.id === progress?.step) ?? null;
}

function questOf(id: string): Quest | undefined {
  return Object.hasOwn(quests, id) ? quests[id] : undefined;
}

/** Whether going back to whoever gave the quest would take it further. */
export function isReady(
  { inventory, quests: all }: Pick<Player, 'inventory' | 'quests'>,
  id: string,
): boolean {
  const progress = all[id];
  const step = currentStep(id, progress);
  if (!step) return false;
  if (step.kind === 'deliver') return countAvailable(inventory, step.item) >= step.count;
  return (progress?.count ?? 0) >= step.count;
}

/** In front of whoever gives it: accepts the quest, or ends the step under way. All of it happens, or none. */
export function advanceQuest(player: Player, id: string, window: Station | null): RejectionReason | null {
  const quest = questOf(id);
  if (!quest || window?.id !== quest.giver) return 'not_there';
  const progress = player.quests[id];
  if (!progress) {
    moveTo(player, id, quest.steps[0]?.id ?? QUEST_DONE);
    return null;
  }
  const step = currentStep(id, progress);
  if (!step || !isReady(player, id)) return 'not_yet';

  const after = copy(player.inventory);
  const ledger: LedgerLine[] = [];
  if (step.kind === 'deliver') {
    take(after, step.item, step.count);
    ledger.push(line(step.item, step.count, player, 'game'));
  }
  // What is handed over first may be what makes room for what comes.
  for (const [item, quantity] of Object.entries(step.gives)) {
    if (!add(after, { item, quantity })) return 'inventory_full';
    ledger.push(line(item, quantity, player, 'character'));
  }
  Object.assign(player.inventory.slots, after.slots);
  player.ledger.push(...ledger);
  player.news.add('inventory');

  const next = quest.steps[quest.steps.indexOf(step) + 1];
  moveTo(player, id, next?.id ?? QUEST_DONE);
  if (next) return null;
  for (const [skill, xp] of Object.entries(quest.xp) as Array<[keyof Quest['xp'], number]>) {
    player.xp[skill] = (player.xp[skill] ?? 0) + xp;
  }
  player.news.add('skills').add('health');
  return null;
}

function moveTo(player: Player, id: string, step: string): void {
  player.quests[id] = { step, count: 0 };
  player.news.add('quests');
}

/** Counts a monster for the quests that ask for it, up to what they ask. */
export function noteDefeat(player: Player, monster: string): void {
  for (const [id, progress] of Object.entries(player.quests)) {
    const step = currentStep(id, progress);
    if (step?.kind !== 'defeat' || step.monster !== monster || progress.count >= step.count) continue;
    progress.count += 1;
    player.news.add('quests');
  }
}

function line(item: string, quantity: number, { id }: Player, to: 'game' | 'character'): LedgerLine {
  const taken = to === 'game';
  return {
    reason: 'quest',
    item,
    quantity,
    from: taken ? 'character' : 'game',
    fromId: taken ? id : null,
    to,
    toId: taken ? null : id,
    origin: null,
  };
}
