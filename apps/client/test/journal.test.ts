import { expect, it } from 'vitest';
import { journal, markFor } from '../src/journal.ts';

const state = (step: string | null, held: string[] = [], count = 0) => ({
  quests: step ? [{ quest: 'last_lamp', step, count }] : [],
  inventory: held.map((thing, slot) => {
    const [quantity, item = ''] = thing.split(' ');
    return { slot, item, quantity: Number(quantity) };
  }),
  equipment: [],
});
const read = (...args: Parameters<typeof state>) =>
  journal(
    state(...args),
    (key) => key,
    (key) => key,
  );

it('marks who has something to offer or to receive', () => {
  expect(markFor('quiteria', state(null))).toBe('!');
  expect(markFor('quiteria', state('lantern'))).toBeNull();
  expect(markFor('quiteria', state('lantern', ['1 lantern']))).toBe('?');
  expect(markFor('quiteria', state('courage', [], 2))).toBeNull();
  expect(markFor('quiteria', state('courage', [], 3))).toBe('?');
  expect(markFor('quiteria', state('done'))).toBeNull();
  expect(markFor('bank', state(null))).toBeNull();
});

it('says what is missing, and how to go on without money', () => {
  expect(read(null)).toEqual([]);
  expect(read('lantern', ['25 coin'])).toMatchObject([
    {
      needs: [
        { label: 'item.pickaxe', met: false },
        { label: 'item.hammer', met: false },
        { label: 'item.lantern: 0/1', met: false },
      ],
      hint: null,
    },
  ]);
  expect(read('lantern', ['13 coin'])[0]?.hint).toBe('journal.broke');
  expect(read('lantern', ['1 pickaxe', '9 coin'])[0]?.hint).toBeNull();
  expect(read('lantern', ['1 lantern'])[0]).toMatchObject({ needs: [{ met: true }], hint: null });
  expect(read('courage', [], 2)[0]?.needs).toEqual([{ label: 'monster.drowned_deckhand: 2/3', met: false }]);
  expect(read('done')).toMatchObject([{ done: true, needs: [] }]);
  // Shown as something that is there, and not as no quest at all.
  expect(read('a_step_from_tomorrow')).toEqual([
    {
      id: 'last_lamp',
      title: 'quest.last_lamp',
      instruction: 'journal.unknown_step',
      needs: [],
      hint: null,
      done: false,
    },
  ]);
  expect(markFor('quiteria', state('a_step_from_tomorrow'))).toBeNull();
});
