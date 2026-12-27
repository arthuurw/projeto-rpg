import { expect, it } from 'vitest';
import { cleanText, createLimiter, isAcceptableName, maskWords } from '../src/speech.ts';

it('covers the words of the list however they are written, and nothing else', () => {
  expect(maskWords('que MERDA, seu otário! merdaaaa, m3rd4')).toBe('que *****, seu ******! ********, *****');
  expect(maskWords('what the fuck is this shiiit')).toBe('what the **** is this ******');
  for (const word of ['puuta', 'PUTAA', 'merrda', 'caralhoo', 'fuuck', 'shiit', 'pusssy'])
    expect(maskWords(word)).toBe('*'.repeat(word.length));
  const innocent =
    'O cuco pegou o disputado custo da putrefação as is, Scunthorpe, classic, cocktail, 1055, assado, carro, pessoa, passo, coop';
  expect(maskWords(innocent)).toBe(innocent);
});

it('leaves one line of plain text', () => {
  expect(cleanText('  oi \n\t tudo\u202e bem\u0007?\u200b ')).toBe('oi tudo bem?');
  expect(cleanText('\u0000\u200b\u2028 ')).toBe('');
  expect(cleanText('<b>olá</b> 🎣')).toBe('<b>olá</b> 🎣');
});

it('lets a few through in each stretch of time, for each person', () => {
  const allows = createLimiter(2, 1000);
  expect([allows('a', 0), allows('a', 10), allows('a', 20), allows('b', 20)]).toEqual([
    true,
    true,
    false,
    true,
  ]);
  expect([allows('a', 1005), allows('a', 1006)]).toEqual([true, false]);
});

it('refuses names nobody should have to read, and those of whoever runs the game', () => {
  for (const name of [
    'Caralho',
    'O Merda',
    'Me rda',
    'Puta123',
    'M3rda',
    'admin',
    'Moderador 1',
    'Suporte',
    'Moderadora',
    'Quitéria',
  ]) {
    expect(isAcceptableName(name), name).toBe(false);
  }
  for (const name of ['Ana', 'João 2', 'Assis', 'Computador', 'Piranha', 'Modesto', 'Visitante 10']) {
    expect(isAcceptableName(name), name).toBe(true);
  }
});
