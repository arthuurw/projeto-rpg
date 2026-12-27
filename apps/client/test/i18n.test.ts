import { expect, it } from 'vitest';
import { pickLanguage } from '../src/i18n.ts';

it.each([
  ['pt-BR', 'pt'],
  ['pt', 'pt'],
  ['PT-pt', 'pt'],
  ['en-US', 'en'],
  ['es', 'en'],
  ['ptx', 'en'],
  [undefined, 'en'],
])('%s reads in %s', (preferred, language) => {
  expect(pickLanguage(preferred)).toBe(language);
});
