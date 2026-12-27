import { describe, expect, it } from 'vitest';
import { nameKey, parseName } from '../src/index.ts';

describe('character names', () => {
  it.each(['Ana', 'João 2', 'Zé da Silva', 'a'.repeat(16)])('accepts %s', (name) => {
    expect(parseName(name)).toBe(name);
  });

  it.each([
    'Jo',
    'a'.repeat(17),
    ' Ana',
    'Ana ',
    'Ana  B',
    '2Ana',
    'Ana_B',
    'Аna', // Cyrillic А
    'Anɑ',
    'Ａna',
    'Bjørn',
    'ıan',
    'Jogador#7',
    '<b>x</b>',
  ])('refuses %s', (name) => {
    expect(parseName(name)).toBeNull();
  });

  it('composes accents typed as separate code points', () => {
    expect(parseName('Joa\u0303o')).toBe('João');
  });

  it('gives names that differ only in case or accents the same key', () => {
    expect(nameKey('Ána')).toBe(nameKey('ana'));
    expect(nameKey('JOÃO')).toBe(nameKey('joao'));
    expect(nameKey('Ana')).not.toBe(nameKey('Anna'));
  });
});
