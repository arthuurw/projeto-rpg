import { expect, it } from 'vitest';
import { type Answers, startingAnswers } from '../src/feedback-form.ts';

const answers = (some: Partial<Answers>): Answers => ({
  fun: null,
  willReturn: null,
  liked: null,
  disliked: null,
  ...some,
});
const today = { ...answers({ fun: 4, liked: 'o farol' }), revision: 'r1' };
const draft = (some: Partial<Answers>, basedOn: string | null = null, account = '1') => ({
  account,
  basedOn,
  answers: answers(some),
});

it('starts with what was sent today, or with the draft that was going to replace it', () => {
  expect(startingAnswers({ account: '1', today: null }, null)).toEqual(answers({}));
  expect(startingAnswers({ account: '1', today }, null)).toMatchObject({ fun: 4, liked: 'o farol' });
  expect(startingAnswers({ account: '1', today }, draft({ liked: 'o mar' }, 'r1'))).toEqual(
    answers({ liked: 'o mar' }),
  );
});

it('shows nobody the draft of someone else', () => {
  expect(startingAnswers({ account: '2', today: null }, draft({ liked: 'segredo' }))).toEqual(answers({}));
});

it('puts both together when an answer was sent from somewhere else meanwhile', () => {
  const mine = draft({ willReturn: 'no', liked: 'o mar', disliked: 'a fila' });
  expect(startingAnswers({ account: '1', today }, mine)).toEqual({
    fun: 4,
    willReturn: 'no',
    liked: 'o farol\n\no mar',
    disliked: 'a fila',
  });
  expect(startingAnswers({ account: '1', today }, draft({ fun: 2, liked: 'o farol e o mar' }))).toMatchObject(
    {
      fun: 2,
      liked: 'o farol e o mar',
    },
  );
});
